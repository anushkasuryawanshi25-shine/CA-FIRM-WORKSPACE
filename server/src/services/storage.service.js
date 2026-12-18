import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../config/prisma.js';
import {
  assertNotSymlinkOrReparsePoint,
  ensureStorageDirectories,
  PERSISTENT_STORAGE_FOLDERS,
  resolveSafeStoragePath,
  STORAGE_FOLDERS,
} from '../config/storage.js';
import { AppError } from '../utils/AppError.js';

export function generateStoredFileName(ext) {
  const cleanExt = String(ext || '').trim().toLowerCase().replace(/^\./, '');
  return `${crypto.randomUUID()}.${cleanExt}`;
}

export function createTempFilePath(ext = 'tmp', rootOverride = null) {
  ensureStorageDirectories(rootOverride);
  const cleanExt = String(ext || 'tmp')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 5) || 'tmp';
  const tempFileName = `stage-${crypto.randomUUID()}.${cleanExt}`;
  const tempPath = resolveSafeStoragePath(STORAGE_FOLDERS.TMP, tempFileName, {
    allowTmp: true,
    rootOverride,
  });
  return { tempFileName, tempPath };
}

export async function cleanupTempFileSafe(filePath) {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      // Best-effort cleanup; ignore locked/missing errors during teardown
    }
  }
}

export async function computeFileSha256AndSize(filePath) {
  assertNotSymlinkOrReparsePoint(filePath, 'uploaded temporary file');
  const stat = await fsp.stat(filePath);
  const hash = crypto.createHash('sha256');

  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });

  return {
    sha256Hash: hash.digest('hex'),
    sizeBytes: stat.size,
  };
}

/**
 * Promotes a validated temporary file into private non-public storage without leaving partial target files.
 */
export async function promoteTempFileToPrivateStorage({
  tempPath,
  storedFileName,
  storageFolder = STORAGE_FOLDERS.DOCUMENTS,
  rootOverride = null,
}) {
  if (!PERSISTENT_STORAGE_FOLDERS.has(storageFolder)) {
    throw new AppError(400, 'INVALID_STORAGE_FOLDER', 'Target folder is not persistent storage');
  }

  assertNotSymlinkOrReparsePoint(tempPath, 'staged temporary file');
  const destPath = resolveSafeStoragePath(storageFolder, storedFileName, {
    allowTmp: false,
    rootOverride,
  });

  const existingStat = assertNotSymlinkOrReparsePoint(destPath, 'target storage file');
  if (existingStat) {
    throw new AppError(500, 'STORAGE_COLLISION', 'Target storage identifier already exists');
  }

  const destDir = path.dirname(destPath);
  const stagingTarget = path.join(destDir, `.promoting-${crypto.randomUUID()}.part`);

  try {
    await fsp.rename(tempPath, destPath);
    try {
      await fsp.chmod(destPath, 0o640);
    } catch {
      // Windows NTFS ignores POSIX chmod bits cleanly
    }
    return destPath;
  } catch (err) {
    if (err?.code !== 'EXDEV') {
      throw err;
    }

    // Cross-volume safe staged copy followed by atomic same-directory rename
    try {
      await fsp.copyFile(tempPath, stagingTarget, fs.constants.COPYFILE_EXCL);
      try {
        await fsp.chmod(stagingTarget, 0o640);
      } catch {
        // Ignore on platforms without POSIX mode support
      }
      await fsp.rename(stagingTarget, destPath);
      await cleanupTempFileSafe(tempPath);
      return destPath;
    } finally {
      await cleanupTempFileSafe(stagingTarget);
    }
  }
}

/**
 * Verifies committed metadata before performing compensating deletion after a failed DB commit.
 * If DB verification itself cannot prove non-existence, preserves the file for reconciliation.
 */
export async function verifyCommittedStorageFileBeforeRollbackCleanup({
  storageFolder = STORAGE_FOLDERS.DOCUMENTS,
  storedFileName,
  expectedVersionId = null,
  prismaClient = prisma,
  rootOverride = null,
}) {
  if (!storedFileName) {
    return { action: 'NO_FILE', deleted: false, preservedForReconciliation: false };
  }

  let destPath;
  try {
    destPath = resolveSafeStoragePath(storageFolder, storedFileName, {
      allowTmp: false,
      rootOverride,
    });
  } catch {
    return { action: 'INVALID_PATH', deleted: false, preservedForReconciliation: false };
  }

  try {
    const orClauses = [{ storedFileName }];
    if (expectedVersionId) {
      orClauses.unshift({ id: expectedVersionId });
    }
    const existingRow = await prismaClient.documentVersion.findFirst({
      where: { OR: orClauses },
      select: { id: true, storedFileName: true },
    });

    if (existingRow) {
      return {
        action: 'COMMITTED_METADATA_FOUND',
        deleted: false,
        preservedForReconciliation: false,
      };
    }

    await fsp.unlink(destPath);
    return {
      action: 'COMPENSATING_DELETE',
      deleted: true,
      preservedForReconciliation: false,
    };
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { action: 'ALREADY_ABSENT', deleted: false, preservedForReconciliation: false };
    }
    // Ambiguous DB or I/O outcome: preserve file so committed evidence is never destroyed blindly
    return {
      action: 'AMBIGUOUS_PRESERVED_FOR_RECONCILIATION',
      deleted: false,
      preservedForReconciliation: true,
      error: err?.message || 'Verification failed',
    };
  }
}

/**
 * Verifies existence, file size, and SHA-256 integrity (detecting same-size corruption)
 * before opening a read stream for authorized downloads.
 */
export async function verifyAndOpenDownloadStream({
  storageFolder,
  storedFileName,
  expectedSizeBytes,
  expectedSha256Hash,
  rootOverride = null,
}) {
  const safePath = resolveSafeStoragePath(storageFolder, storedFileName, {
    allowTmp: false,
    rootOverride,
  });

  let stat;
  try {
    stat = await fsp.lstat(safePath);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new AppError(500, 'STORAGE_FILE_MISSING', 'Requested document file is missing from secure storage');
    }
    throw err;
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new AppError(500, 'STORAGE_SECURITY_ERROR', 'Stored document path failed integrity checks');
  }

  if (Number(expectedSizeBytes) !== stat.size) {
    throw new AppError(500, 'STORAGE_FILE_CORRUPTED', 'Stored document size verification failed');
  }

  const { sha256Hash } = await computeFileSha256AndSize(safePath);
  if (String(expectedSha256Hash || '').toLowerCase() !== sha256Hash.toLowerCase()) {
    throw new AppError(500, 'STORAGE_FILE_CORRUPTED', 'Stored document checksum verification failed');
  }

  return {
    safePath,
    sizeBytes: stat.size,
    stream: fs.createReadStream(safePath),
  };
}

/**
 * Read-only reconciliation diagnostic identifying missing/corrupted DB references,
 * unreferenced final files, and stale temporary staging files without deleting committed evidence.
 */
export async function reconcileStorageOrphans({
  prismaClient = prisma,
  staleTempMs = 60 * 60 * 1000,
  rootOverride = null,
} = {}) {
  const dirs = ensureStorageDirectories(rootOverride);
  const versions = await prismaClient.documentVersion.findMany({
    select: {
      id: true,
      documentId: true,
      versionNumber: true,
      storedFileName: true,
      storageFolder: true,
      fileSizeBytes: true,
      sha256Hash: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const referencedKeys = new Set();
  const missingFiles = [];
  const corruptedFiles = [];

  for (const version of versions) {
    referencedKeys.add(`${version.storageFolder}/${version.storedFileName}`);
    let safePath;
    try {
      safePath = resolveSafeStoragePath(version.storageFolder, version.storedFileName, {
        allowTmp: false,
        rootOverride,
      });
    } catch {
      corruptedFiles.push({
        versionId: version.id,
        documentId: version.documentId,
        versionNumber: version.versionNumber,
        reason: 'INVALID_STORAGE_KEY',
      });
      continue;
    }

    let stat;
    try {
      stat = await fsp.lstat(safePath);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        missingFiles.push({
          versionId: version.id,
          documentId: version.documentId,
          versionNumber: version.versionNumber,
          storageFolder: version.storageFolder,
          storedFileName: version.storedFileName,
        });
        continue;
      }
      throw err;
    }

    if (stat.isSymbolicLink() || !stat.isFile() || stat.size !== version.fileSizeBytes) {
      corruptedFiles.push({
        versionId: version.id,
        documentId: version.documentId,
        versionNumber: version.versionNumber,
        reason: stat.isSymbolicLink() ? 'UNSAFE_SYMLINK' : 'SIZE_MISMATCH',
        expectedSizeBytes: version.fileSizeBytes,
        actualSizeBytes: stat.size,
      });
      continue;
    }

    const { sha256Hash } = await computeFileSha256AndSize(safePath);
    if (sha256Hash.toLowerCase() !== String(version.sha256Hash || '').toLowerCase()) {
      corruptedFiles.push({
        versionId: version.id,
        documentId: version.documentId,
        versionNumber: version.versionNumber,
        reason: 'SHA256_MISMATCH',
      });
    }
  }

  const unreferencedFinalFiles = [];
  for (const [folder, dirPath] of [
    [STORAGE_FOLDERS.DOCUMENTS, dirs.documentsDir],
    [STORAGE_FOLDERS.ACKNOWLEDGEMENTS, dirs.acknowledgementsDir],
  ]) {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.gitkeep') continue;
      const key = `${folder}/${entry.name}`;
      if (!referencedKeys.has(key)) {
        const entryPath = path.join(dirPath, entry.name);
        const stat = await fsp.lstat(entryPath);
        unreferencedFinalFiles.push({
          storageFolder: folder,
          fileName: entry.name,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
        });
      }
    }
  }

  const now = Date.now();
  const staleTempFiles = [];
  const tmpEntries = await fsp.readdir(dirs.tmpDir, { withFileTypes: true });
  for (const entry of tmpEntries) {
    if (entry.name === '.gitkeep') continue;
    const tmpEntryPath = path.join(dirs.tmpDir, entry.name);
    const stat = await fsp.lstat(tmpEntryPath);
    const ageMs = now - stat.mtimeMs;
    if (ageMs >= staleTempMs) {
      staleTempFiles.push({
        fileName: entry.name,
        sizeBytes: stat.size,
        ageMs: Math.round(ageMs),
        modifiedAt: stat.mtime.toISOString(),
      });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    summary: {
      totalVersionsChecked: versions.length,
      missingCount: missingFiles.length,
      corruptedCount: corruptedFiles.length,
      unreferencedFinalCount: unreferencedFinalFiles.length,
      staleTempCount: staleTempFiles.length,
    },
    missingFiles,
    corruptedFiles,
    unreferencedFinalFiles,
    staleTempFiles,
  };
}
