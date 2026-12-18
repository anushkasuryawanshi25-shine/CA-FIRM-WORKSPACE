import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildSafeContentDispositionHeader,
  sanitizeOriginalFileName,
  validateUploadedTempFile,
} from '../../src/services/fileValidation.service.js';
import {
  assertNotSymlinkOrReparsePoint,
  resolveSafeStoragePath,
  STORAGE_FOLDERS,
} from '../../src/config/storage.js';
import {
  cleanupTempFileSafe,
  createTempFilePath,
  generateStoredFileName,
  promoteTempFileToPrivateStorage,
  reconcileStorageOrphans,
  verifyAndOpenDownloadStream,
  verifyCommittedStorageFileBeforeRollbackCleanup,
} from '../../src/services/storage.service.js';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildMinimalZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '', 'utf8');
    const uncompSize = entry.overrideUncompressedSize ?? dataBuf.length;
    const compSize = entry.overrideCompressedSize ?? dataBuf.length;
    const flags = entry.flags ?? 0;
    const hash = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(hash, 14);
    local.writeUInt32LE(compSize, 18);
    local.writeUInt32LE(uncompSize, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(hash, 16);
    cd.writeUInt32LE(compSize, 20);
    cd.writeUInt32LE(uncompSize, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, dataBuf);
    cdParts.push(cd);
    offset += local.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildValidPdf() {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 1\ntrailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n',
    'latin1'
  );
}

function buildValidJpeg() {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, 0x42), Buffer.from([0xff, 0xd9])]);
}

function buildValidPng() {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.from([0x00, 0x00, 0x00, 0x0d]);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrData = Buffer.alloc(13, 0);
  ihdrData.writeUInt32BE(120, 0);
  ihdrData.writeUInt32BE(80, 4);
  ihdrData[8] = 8;
  ihdrData[9] = 2;
  const crc = Buffer.alloc(4, 0);
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, crc, iend]);
}

function buildValidOle2(markerName) {
  const buf = Buffer.alloc(1024, 0);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(buf, 0);
  buf.writeUInt16LE(9, 30); // valid sector shift 512 bytes
  Buffer.from(markerName, 'utf16le').copy(buf, 512);
  return buf;
}

describe('File Validation, OOXML Security & Isolated Private Storage Tests', () => {
  let tempRoot;

  beforeAll(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ca-firm-storage-test-'));
  });

  afterAll(async () => {
    if (tempRoot) {
      await fsp.rm(tempRoot, { recursive: true, force: true });
    }
  });

  async function stageFile(ext, buf) {
    const { tempPath } = createTempFilePath(ext, tempRoot);
    await fsp.writeFile(tempPath, buf);
    return tempPath;
  }

  it('validates all 10 supported document formats cleanly', async () => {
    const xlsxBuf = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types></Types>' },
      { name: 'xl/workbook.xml', data: '<workbook/>' },
    ]);
    const docxBuf = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types></Types>' },
      { name: 'word/document.xml', data: '<document/>' },
    ]);

    const cases = [
      { ext: 'pdf', buf: buildValidPdf(), mime: 'application/pdf' },
      { ext: 'jpg', buf: buildValidJpeg(), mime: 'image/jpeg' },
      { ext: 'jpeg', buf: buildValidJpeg(), mime: 'image/jpeg' },
      { ext: 'png', buf: buildValidPng(), mime: 'image/png' },
      {
        ext: 'xlsx',
        buf: xlsxBuf,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      { ext: 'xls', buf: buildValidOle2('Workbook'), mime: 'application/vnd.ms-excel' },
      { ext: 'csv', buf: Buffer.from('InvoiceNo,Amount\nINV-01,1000\n', 'utf8'), mime: 'text/csv' },
      {
        ext: 'docx',
        buf: docxBuf,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      { ext: 'doc', buf: buildValidOle2('WordDocument'), mime: 'application/msword' },
      { ext: 'txt', buf: Buffer.from('Reconciliation note for FY2026-27\n', 'utf8'), mime: 'text/plain' },
    ];

    for (const c of cases) {
      const tp = await stageFile(c.ext, c.buf);
      try {
        const res = await validateUploadedTempFile({
          tempPath: tp,
          originalFileName: `sample.${c.ext}`,
          declaredMimeType: c.mime,
          fileSizeBytes: c.buf.length,
          allowedFormats: ['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'xls', 'csv', 'docx', 'doc', 'txt'],
          maxFileSizeMb: 15,
        });
        expect(res.extension).toBe(c.ext);
        expect(res.mimeType).toBe(c.mime);
        expect(res.sha256Hash).toHaveLength(64);
        expect(res.scanMetadata.scannerActive).toBe(false);
        expect(res.scanMetadata.scanStatus).toBe('NOT_SCANNED_AV_NOT_CONFIGURED');
      } finally {
        await cleanupTempFileSafe(tp);
      }
    }
  });

  it('rejects EXE disguised as PDF, SVG/HTML as CSV, empty files, and oversized files', async () => {
    const mzExe = Buffer.from('MZ' + 'A'.repeat(128), 'latin1');
    const p1 = await stageFile('pdf', mzExe);
    await expect(
      validateUploadedTempFile({
        tempPath: p1,
        originalFileName: 'fake.pdf',
        declaredMimeType: 'application/pdf',
        fileSizeBytes: mzExe.length,
      })
    ).rejects.toMatchObject({ code: 'INVALID_FILE_STRUCTURE' });
    await cleanupTempFileSafe(p1);

    const svgText = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const p2 = await stageFile('csv', svgText);
    await expect(
      validateUploadedTempFile({
        tempPath: p2,
        originalFileName: 'xss.csv',
        declaredMimeType: 'text/csv',
        fileSizeBytes: svgText.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_FILE_CONTENT' });
    await cleanupTempFileSafe(p2);

    const p3 = await stageFile('txt', Buffer.alloc(0));
    await expect(
      validateUploadedTempFile({
        tempPath: p3,
        originalFileName: 'empty.txt',
        declaredMimeType: 'text/plain',
        fileSizeBytes: 0,
      })
    ).rejects.toMatchObject({ code: 'EMPTY_FILE_NOT_ALLOWED' });
    await cleanupTempFileSafe(p3);

    const p4 = await stageFile('pdf', buildValidPdf());
    await expect(
      validateUploadedTempFile({
        tempPath: p4,
        originalFileName: 'huge.pdf',
        declaredMimeType: 'application/pdf',
        fileSizeBytes: 6 * 1024 * 1024,
        maxFileSizeMb: 5,
      })
    ).rejects.toMatchObject({ statusCode: 413, code: 'FILE_TOO_LARGE' });
    await cleanupTempFileSafe(p4);
  });

  it('rejects OOXML zip bombs, unsafe entry paths, macros (vbaProject.bin), and DOCX disguised as XLSX', async () => {
    const zipBombXlsx = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types/>' },
      {
        name: 'xl/workbook.xml',
        data: '<workbook/>',
        overrideUncompressedSize: 90 * 1024 * 1024,
        overrideCompressedSize: 500,
      },
    ]);
    const p1 = await stageFile('xlsx', zipBombXlsx);
    await expect(
      validateUploadedTempFile({
        tempPath: p1,
        originalFileName: 'bomb.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSizeBytes: zipBombXlsx.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE_STRUCTURE' });
    await cleanupTempFileSafe(p1);

    const macroXlsx = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'xl/workbook.xml', data: '<workbook/>' },
      { name: 'xl/vbaProject.bin', data: 'macro-payload' },
    ]);
    const p2 = await stageFile('xlsx', macroXlsx);
    await expect(
      validateUploadedTempFile({
        tempPath: p2,
        originalFileName: 'macro.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSizeBytes: macroXlsx.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE_STRUCTURE' });
    await cleanupTempFileSafe(p2);

    const docxAsXlsx = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'word/document.xml', data: '<document/>' },
    ]);
    const p3 = await stageFile('xlsx', docxAsXlsx);
    await expect(
      validateUploadedTempFile({
        tempPath: p3,
        originalFileName: 'swapped.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSizeBytes: docxAsXlsx.length,
      })
    ).rejects.toMatchObject({ code: 'INVALID_FILE_STRUCTURE' });
    await cleanupTempFileSafe(p3);
  });

  it('flags CSV formula-injection risk safely without modifying uploaded bytes', async () => {
    const csvBuf = Buffer.from('Item,Formula\nSales,"=CMD()"\n', 'utf8');
    const tp = await stageFile('csv', csvBuf);
    try {
      const res = await validateUploadedTempFile({
        tempPath: tp,
        originalFileName: 'ledger.csv',
        declaredMimeType: 'text/csv',
        fileSizeBytes: csvBuf.length,
      });
      expect(res.hasFormulaCells).toBe(true);
      const savedBytes = await fsp.readFile(tp);
      expect(savedBytes.equals(csvBuf)).toBe(true);
    } finally {
      await cleanupTempFileSafe(tp);
    }
  });

  it('enforces safe filename sanitization, Content-Disposition headers, and path containment', () => {
    expect(sanitizeOriginalFileName('../../etc/passwd')).toBe('passwd');
    expect(() => sanitizeOriginalFileName('bad\0name.pdf')).toThrow();

    const cd = buildSafeContentDispositionHeader('PAN Card "ABC" (2027).pdf');
    expect(cd).toContain('attachment; filename=');
    expect(cd).toContain("filename*=UTF-8''");

    expect(() =>
      resolveSafeStoragePath('documents', '../escape.pdf', { rootOverride: tempRoot })
    ).toThrow();
    expect(() =>
      resolveSafeStoragePath('badfolder', `${crypto.randomUUID()}.pdf`, { rootOverride: tempRoot })
    ).toThrow();
  });

  it('verifies file promotion, SHA-256 download corruption detection, rollback vs ambiguous recovery, and orphan reconciliation', async () => {
    const pdf = buildValidPdf();
    const sha = crypto.createHash('sha256').update(pdf).digest('hex');
    const tempFile = await stageFile('pdf', pdf);
    const storedName = generateStoredFileName('pdf');

    const destPath = await promoteTempFileToPrivateStorage({
      tempPath: tempFile,
      storedFileName: storedName,
      storageFolder: STORAGE_FOLDERS.DOCUMENTS,
      rootOverride: tempRoot,
    });

    // Download verification succeeds cleanly
    const dl = await verifyAndOpenDownloadStream({
      storageFolder: STORAGE_FOLDERS.DOCUMENTS,
      storedFileName: storedName,
      expectedSizeBytes: pdf.length,
      expectedSha256Hash: sha,
      rootOverride: tempRoot,
    });
    dl.stream.destroy();
    expect(dl.sizeBytes).toBe(pdf.length);

    // Same-size corruption detected before download stream opens
    const tampered = Buffer.from(pdf);
    tampered[15] = tampered[15] ^ 0x01;
    await fsp.writeFile(destPath, tampered);
    await expect(
      verifyAndOpenDownloadStream({
        storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        storedFileName: storedName,
        expectedSizeBytes: pdf.length,
        expectedSha256Hash: sha,
        rootOverride: tempRoot,
      })
    ).rejects.toMatchObject({ statusCode: 500, code: 'STORAGE_FILE_CORRUPTED' });

    // Restore clean bytes then run read-only orphan reconciler
    await fsp.writeFile(destPath, pdf);
    const { tempPath: staleTmp } = createTempFilePath('pdf', tempRoot);
    await fsp.writeFile(staleTmp, pdf);

    const mockPrisma = {
      documentVersion: {
        findMany: async () => [],
        findFirst: async () => {
          throw new Error('DB connection lost');
        },
      },
    };
    const recon = await reconcileStorageOrphans({
      prismaClient: mockPrisma,
      staleTempMs: 0,
      rootOverride: tempRoot,
    });
    expect(recon.unreferencedFinalFiles.some((f) => f.fileName === storedName)).toBe(true);
    expect(recon.staleTempFiles.length).toBeGreaterThanOrEqual(1);

    // Ambiguous DB commit outcome MUST preserve file rather than deleting blindly
    const ambigCleanup = await verifyCommittedStorageFileBeforeRollbackCleanup({
      storageFolder: STORAGE_FOLDERS.DOCUMENTS,
      storedFileName: storedName,
      prismaClient: mockPrisma,
      rootOverride: tempRoot,
    });
    expect(ambigCleanup.action).toBe('AMBIGUOUS_PRESERVED_FOR_RECONCILIATION');
    expect(ambigCleanup.deleted).toBe(false);
    expect(fs.existsSync(destPath)).toBe(true);

    // Confirmed non-existence deletes promoted file cleanly
    const confirmedAbsentCleanup = await verifyCommittedStorageFileBeforeRollbackCleanup({
      storageFolder: STORAGE_FOLDERS.DOCUMENTS,
      storedFileName: storedName,
      prismaClient: { documentVersion: { findFirst: async () => null } },
      rootOverride: tempRoot,
    });
    expect(confirmedAbsentCleanup.action).toBe('COMPENSATING_DELETE');
    expect(confirmedAbsentCleanup.deleted).toBe(true);
    expect(fs.existsSync(destPath)).toBe(false);

    await cleanupTempFileSafe(staleTmp);
  });

  it('rejects malicious MIME spoofing, OOXML traversal & entry overflow, missing files, symlinks, and protects active temp uploads', async () => {
    // Malicious & incompatible MIME spoofing on valid PDF bytes
    const pdf = buildValidPdf();
    const mimeTmp = await stageFile('pdf', pdf);
    await expect(
      validateUploadedTempFile({
        tempPath: mimeTmp,
        originalFileName: 'legit.pdf',
        declaredMimeType: 'application/x-msdownload',
        fileSizeBytes: pdf.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_FILE_CONTENT' });
    await expect(
      validateUploadedTempFile({
        tempPath: mimeTmp,
        originalFileName: 'legit.pdf',
        declaredMimeType: 'image/png',
        fileSizeBytes: pdf.length,
      })
    ).rejects.toMatchObject({ code: 'MIME_TYPE_MISMATCH' });
    await cleanupTempFileSafe(mimeTmp);

    // OOXML unsafe entry traversal path (../evil.xml)
    const traversalXlsx = buildMinimalZipBuffer([
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'xl/workbook.xml', data: '<workbook/>' },
      { name: '../evil.xml', data: '<bad/>' },
    ]);
    const travTmp = await stageFile('xlsx', traversalXlsx);
    await expect(
      validateUploadedTempFile({
        tempPath: travTmp,
        originalFileName: 'trav.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSizeBytes: traversalXlsx.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE_STRUCTURE' });
    await cleanupTempFileSafe(travTmp);

    // OOXML container exceeding max entry limit (>500)
    const manyEntries = [
      { name: '[Content_Types].xml', data: '<Types/>' },
      { name: 'xl/workbook.xml', data: '<workbook/>' },
    ];
    for (let i = 0; i < 505; i += 1) {
      manyEntries.push({ name: `xl/worksheets/sheet${i}.xml`, data: '<s/>' });
    }
    const overflowXlsx = buildMinimalZipBuffer(manyEntries);
    const overTmp = await stageFile('xlsx', overflowXlsx);
    await expect(
      validateUploadedTempFile({
        tempPath: overTmp,
        originalFileName: 'many.xlsx',
        declaredMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSizeBytes: overflowXlsx.length,
      })
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE_STRUCTURE' });
    await cleanupTempFileSafe(overTmp);

    // Missing file handling raises clean STORAGE_FILE_MISSING
    await expect(
      verifyAndOpenDownloadStream({
        storageFolder: STORAGE_FOLDERS.DOCUMENTS,
        storedFileName: generateStoredFileName('pdf'),
        expectedSizeBytes: pdf.length,
        expectedSha256Hash: crypto.createHash('sha256').update(pdf).digest('hex'),
        rootOverride: tempRoot,
      })
    ).rejects.toMatchObject({ statusCode: 500, code: 'STORAGE_FILE_MISSING' });

    // Symlink / Windows junction protection via fs.lstatSync check
    const lstatSpy = vi.spyOn(fs, 'lstatSync').mockReturnValueOnce({ isSymbolicLink: () => true });
    expect(() => assertNotSymlinkOrReparsePoint('C:\\fake\\symlink.pdf', 'test target')).toThrow(
      /Unsafe symlink detected/i
    );
    lstatSpy.mockRestore();

    // Active upload protection: fresh staging file within staleTempMs must NOT be flagged stale
    const { tempPath: activeTmp } = createTempFilePath('pdf', tempRoot);
    await fsp.writeFile(activeTmp, pdf);
    const reconActive = await reconcileStorageOrphans({
      prismaClient: { documentVersion: { findMany: async () => [] } },
      staleTempMs: 60 * 60 * 1000,
      rootOverride: tempRoot,
    });
    expect(reconActive.staleTempFiles).toHaveLength(0);
    await cleanupTempFileSafe(activeTmp);
  });
});
