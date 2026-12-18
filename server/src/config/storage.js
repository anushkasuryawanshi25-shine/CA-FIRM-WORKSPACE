import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { AppError } from '../utils/AppError.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '../..');

export const STORAGE_FOLDERS = Object.freeze({
  DOCUMENTS: 'documents',
  ACKNOWLEDGEMENTS: 'acknowledgements',
  TMP: 'tmp',
});

export const PERSISTENT_STORAGE_FOLDERS = new Set([
  STORAGE_FOLDERS.DOCUMENTS,
  STORAGE_FOLDERS.ACKNOWLEDGEMENTS,
]);

export const ALL_STORAGE_FOLDERS = new Set([
  STORAGE_FOLDERS.DOCUMENTS,
  STORAGE_FOLDERS.ACKNOWLEDGEMENTS,
  STORAGE_FOLDERS.TMP,
]);

// Server-generated UUID filename plus lowercase validated extension
export const STORED_FILE_NAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$/;

// Transient staging filenames in tmp/
export const TEMP_FILE_NAME_REGEX =
  /^(?:multer|stage|promote)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,5}$/;

export function getMaxUploadSizeMb() {
  const configured = Number(process.env.MAX_UPLOAD_SIZE_MB ?? env.MAX_UPLOAD_SIZE_MB ?? 15);
  return Number.isFinite(configured) && configured > 0 ? configured : 15;
}

export function getMaxUploadSizeBytes() {
  return getMaxUploadSizeMb() * 1024 * 1024;
}

export function getStorageRoot(rootOverride = null) {
  const rawDir = rootOverride || process.env.STORAGE_DIR || env.STORAGE_DIR || './storage';
  return path.isAbsolute(rawDir) ? path.resolve(rawDir) : path.resolve(SERVER_ROOT, rawDir);
}

/**
 * Rejects symbolic links and Windows junctions/reparse points at storage boundaries.
 */
export function assertNotSymlinkOrReparsePoint(targetPath, label = 'storage path') {
  try {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink()) {
      throw new AppError(500, 'STORAGE_SECURITY_ERROR', `Unsafe symlink detected at ${label}`);
    }
    return stat;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Ensures storage root, documents/, acknowledgements/, and tmp/ directories exist without symlinks.
 */
export function ensureStorageDirectories(rootOverride = null) {
  const storageRoot = getStorageRoot(rootOverride);
  fs.mkdirSync(storageRoot, { recursive: true, mode: 0o750 });
  assertNotSymlinkOrReparsePoint(storageRoot, 'storage root');

  const documentsDir = path.join(storageRoot, STORAGE_FOLDERS.DOCUMENTS);
  const acknowledgementsDir = path.join(storageRoot, STORAGE_FOLDERS.ACKNOWLEDGEMENTS);
  const tmpDir = path.join(storageRoot, STORAGE_FOLDERS.TMP);

  for (const [label, dir] of [
    ['documents', documentsDir],
    ['acknowledgements', acknowledgementsDir],
    ['tmp', tmpDir],
  ]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
    assertNotSymlinkOrReparsePoint(dir, `${label} directory`);

    const realRoot = fs.realpathSync(storageRoot);
    const realDir = fs.realpathSync(dir);
    if (!realDir.startsWith(realRoot + path.sep)) {
      throw new AppError(500, 'STORAGE_SECURITY_ERROR', `Storage folder "${label}" escapes storage root`);
    }
  }

  return {
    storageRoot,
    documentsDir,
    acknowledgementsDir,
    tmpDir,
  };
}

/**
 * Resolves a validated, strictly contained path within an allowed private storage folder.
 */
export function resolveSafeStoragePath(
  folder,
  fileName,
  { allowTmp = false, rootOverride = null } = {}
) {
  const allowedFolders = allowTmp ? ALL_STORAGE_FOLDERS : PERSISTENT_STORAGE_FOLDERS;
  if (!folder || typeof folder !== 'string' || !allowedFolders.has(folder)) {
    throw new AppError(400, 'INVALID_STORAGE_FOLDER', 'Unsupported storage folder requested');
  }

  if (!fileName || typeof fileName !== 'string' || fileName.includes('\0')) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid stored filename');
  }

  const baseName = path.basename(fileName);
  if (baseName !== fileName) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Path traversal is not permitted in storage identifiers');
  }

  const expectedRegex = folder === STORAGE_FOLDERS.TMP ? TEMP_FILE_NAME_REGEX : STORED_FILE_NAME_REGEX;
  if (!expectedRegex.test(fileName)) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Malformed storage filename');
  }

  const dirs = ensureStorageDirectories(rootOverride);
  const folderPath = path.resolve(dirs.storageRoot, folder);
  const resolved = path.resolve(folderPath, fileName);

  if (!resolved.startsWith(folderPath + path.sep)) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Resolved storage path escapes folder containment');
  }

  assertNotSymlinkOrReparsePoint(folderPath, `${folder} folder`);
  const fileStat = assertNotSymlinkOrReparsePoint(resolved, `${folder} file`);

  if (fileStat) {
    const realFolder = fs.realpathSync(folderPath);
    const realFile = fs.realpathSync(resolved);
    if (!realFile.startsWith(realFolder + path.sep)) {
      throw new AppError(500, 'STORAGE_SECURITY_ERROR', 'Resolved real path escapes storage containment');
    }
  }

  return resolved;
}
