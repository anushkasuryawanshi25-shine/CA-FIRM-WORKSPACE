import fsp from 'node:fs/promises';
import path from 'node:path';
import { ALLOWED_DOCUMENT_FORMATS } from '../modules/checklists/checklists.validation.js';
import { AppError } from '../utils/AppError.js';
import { computeFileSha256AndSize } from './storage.service.js';

export const CANONICAL_MIME_BY_EXTENSION = Object.freeze({
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain',
});

const COMPATIBLE_CLIENT_MIME_ALIASES = Object.freeze({
  pdf: new Set(['application/pdf', 'application/octet-stream']),
  jpg: new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream']),
  jpeg: new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'application/octet-stream']),
  png: new Set(['image/png', 'application/octet-stream']),
  xlsx: new Set([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream',
    'application/zip',
  ]),
  xls: new Set(['application/vnd.ms-excel', 'application/msexcel', 'application/octet-stream']),
  csv: new Set([
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/octet-stream',
  ]),
  docx: new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream',
    'application/zip',
  ]),
  doc: new Set(['application/msword', 'application/octet-stream']),
  txt: new Set(['text/plain', 'application/octet-stream']),
});

const DISALLOWED_EXECUTABLE_EXTENSIONS = new Set([
  'exe',
  'dll',
  'bat',
  'cmd',
  'ps1',
  'sh',
  'bash',
  'js',
  'mjs',
  'cjs',
  'vbs',
  'scr',
  'msi',
  'jar',
  'apk',
  'php',
  'html',
  'htm',
  'svg',
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'xlsm',
  'docm',
]);

const MALICIOUS_CLIENT_MIME_SUBSTRINGS = [
  'x-msdownload',
  'x-dosexec',
  'x-executable',
  'x-sh',
  'javascript',
  'ecmascript',
  'text/html',
  'image/svg+xml',
  'x-httpd-php',
];

const OOXML_LIMITS = Object.freeze({
  MAX_ENTRIES: 500,
  MAX_UNCOMPRESSED_BYTES: 100 * 1024 * 1024,
  MAX_COMPRESSION_RATIO: 100,
  RATIO_CHECK_FLOOR_BYTES: 16 * 1024,
  MAX_EOCD_SCAN_BYTES: 65535 + 22,
});

const ACTIVE_OOXML_ENTRY_EXTENSIONS = new Set(['exe', 'dll', 'bat', 'cmd', 'ps1', 'sh', 'js', 'vbs', 'scr']);

/**
 * Sanitizes client display filename safely while preserving legible basename.
 */
export function sanitizeOriginalFileName(rawName) {
  const rawStr = String(rawName || '').trim();
  if (!rawStr || rawStr.includes('\0')) {
    throw new AppError(400, 'INVALID_FILE_NAME', 'Uploaded filename is invalid or contains prohibited characters');
  }

  const normalizedSlashes = rawStr.replace(/\\/g, '/');
  const baseName = path.posix.basename(normalizedSlashes).trim();
  if (!baseName || baseName === '.' || baseName === '..') {
    throw new AppError(400, 'INVALID_FILE_NAME', 'Uploaded filename is missing');
  }

  // Strip control chars, quotes, semicolons
  const cleaned = baseName
    .replace(/[\u0000-\u001f\u007f"';<>|*?]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length > 255) {
    const ext = path.posix.extname(cleaned);
    const stem = cleaned.slice(0, Math.max(1, 255 - ext.length));
    return `${stem}${ext}`.slice(0, 255);
  }

  return cleaned;
}

export function buildSafeContentDispositionHeader(originalFileName) {
  const sanitized = sanitizeOriginalFileName(originalFileName);
  const asciiFallback =
    sanitized
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_')
      .trim() || 'document';
  const utf8Encoded = encodeURIComponent(sanitized).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

export function extractAndValidateExtension(fileName, allowedFormatList = ALLOWED_DOCUMENT_FORMATS) {
  const sanitized = sanitizeOriginalFileName(fileName);
  const segments = sanitized.toLowerCase().split('.').filter(Boolean);
  if (segments.length < 2) {
    throw new AppError(400, 'UNSUPPORTED_FILE_FORMAT', 'Uploaded file must have a valid file extension');
  }

  const ext = segments[segments.length - 1];
  for (const seg of segments) {
    if (DISALLOWED_EXECUTABLE_EXTENSIONS.has(seg)) {
      throw new AppError(400, 'UNSUPPORTED_FILE_FORMAT', `Unsupported or unsafe file extension ".${seg}"`);
    }
  }

  const normalizedAllowed = new Set(
    (allowedFormatList || ALLOWED_DOCUMENT_FORMATS).map((f) => String(f).trim().toLowerCase().replace(/^\./, ''))
  );

  if (!ALLOWED_DOCUMENT_FORMATS.includes(ext) || !normalizedAllowed.has(ext)) {
    throw new AppError(
      400,
      'UNSUPPORTED_FILE_FORMAT',
      `File format ".${ext}" is not permitted. Accepted formats: ${[...normalizedAllowed].join(', ')}`
    );
  }

  return { sanitizedName: sanitized, ext };
}

function assertMimeConsistency(ext, rawClientMime) {
  const clientMime = String(rawClientMime || '').split(';')[0].trim().toLowerCase();
  if (!clientMime) return;

  for (const bad of MALICIOUS_CLIENT_MIME_SUBSTRINGS) {
    if (clientMime.includes(bad)) {
      throw new AppError(400, 'UNSAFE_FILE_CONTENT', `Rejected unsafe Content-Type "${clientMime}"`);
    }
  }

  const allowedMimes = COMPATIBLE_CLIENT_MIME_ALIASES[ext];
  if (allowedMimes && !allowedMimes.has(clientMime)) {
    throw new AppError(
      400,
      'MIME_TYPE_MISMATCH',
      `Declared MIME type "${clientMime}" does not match ".${ext}" file extension`
    );
  }
}

function containsBinaryOrExecutableHeader(buffer) {
  if (buffer.includes(0x00)) return true;
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true; // MZ PE
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return true; // ELF
  }
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    return true; // PKZIP
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return true;
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return true;
  }

  const headText = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('#!') ||
    headText.startsWith('<?php') ||
    headText.startsWith('<script') ||
    headText.startsWith('<html') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<svg')
  ) {
    return true;
  }

  return false;
}

function validatePdfBuffer(buf) {
  if (buf.length < 64) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PDF file is too small to be a valid PDF document');
  }
  const head = buf.subarray(0, 8).toString('ascii');
  if (!/^%PDF-[12]\.\d/.test(head)) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'File content does not match a valid PDF header');
  }
  const tail = buf.subarray(Math.max(0, buf.length - 4096)).toString('latin1');
  if (!tail.includes('%%EOF')) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PDF file appears truncated or missing %%EOF trailer');
  }
  const bodySample = buf.subarray(0, Math.min(buf.length, 65536)).toString('latin1');
  if (!/\bobj\b/.test(bodySample) && !tail.includes('startxref')) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PDF document is missing required structural objects');
  }
}

function validateJpegBuffer(buf) {
  if (buf.length < 64) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'JPEG image is too small or corrupted');
  }
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'File content does not match JPEG SOI signature');
  }
  const tail = buf.subarray(Math.max(0, buf.length - 16));
  let hasEoi = false;
  for (let i = 0; i < tail.length - 1; i += 1) {
    if (tail[i] === 0xff && tail[i + 1] === 0xd9) {
      hasEoi = true;
      break;
    }
  }
  if (!hasEoi) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'JPEG image appears truncated or missing EOI marker');
  }
}

function validatePngBuffer(buf) {
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 45 || !buf.subarray(0, 8).equals(pngSig)) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'File content does not match PNG signature');
  }
  const ihdrLen = buf.readUInt32BE(8);
  const ihdrType = buf.subarray(12, 16).toString('ascii');
  if (ihdrType !== 'IHDR' || ihdrLen !== 13) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PNG image is missing a valid IHDR chunk');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width === 0 || height === 0 || width > 25000 || height > 25000) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PNG dimensions are invalid or exceed safe bounds');
  }
  const tail = buf.subarray(Math.max(0, buf.length - 128));
  if (!tail.includes(Buffer.from('IEND', 'ascii'))) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'PNG image appears truncated or missing IEND chunk');
  }
}

function validateOoxmlBuffer(buf, ext) {
  if (buf.length < 64 || !(buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04)) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `File content does not match a valid .${ext} archive`);
  }

  // Locate ZIP End of Central Directory (0x06054b50) without extracting archive contents
  const scanStart = Math.max(0, buf.length - OOXML_LIMITS.MAX_EOCD_SCAN_BYTES);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= scanStart; i -= 1) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen <= buf.length) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset < 0) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Malformed .${ext} ZIP central directory trailer`);
  }

  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (entryCount === 0 || entryCount > OOXML_LIMITS.MAX_ENTRIES) {
    throw new AppError(
      400,
      'UNSAFE_ARCHIVE_STRUCTURE',
      `.${ext} archive entry count exceeds safe bounds (${entryCount})`
    );
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Corrupted .${ext} archive directory boundaries`);
  }

  let cursor = centralDirOffset;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  const entries = [];

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (cursor + 46 > centralDirOffset + centralDirSize) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Truncated .${ext} archive central directory`);
    }
    if (
      buf[cursor] !== 0x50 ||
      buf[cursor + 1] !== 0x4b ||
      buf[cursor + 2] !== 0x01 ||
      buf[cursor + 3] !== 0x02
    ) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Invalid ZIP central directory signature inside .${ext}`);
    }

    const flags = buf.readUInt16LE(cursor + 8);
    if ((flags & 0x0001) !== 0) {
      throw new AppError(400, 'UNSAFE_ARCHIVE_STRUCTURE', `Encrypted .${ext} documents are not supported`);
    }

    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);

    if (cursor + 46 + nameLen + extraLen + commentLen > centralDirOffset + centralDirSize) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Out-of-bounds entry header inside .${ext}`);
    }

    const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    if (
      !entryName ||
      entryName.includes('\0') ||
      entryName.startsWith('/') ||
      entryName.startsWith('\\') ||
      /^[A-Za-z]:/.test(entryName) ||
      entryName.split(/[\\/]/).includes('..')
    ) {
      throw new AppError(400, 'UNSAFE_ARCHIVE_STRUCTURE', `Prohibited archive path "${entryName}" detected inside .${ext}`);
    }

    const lowerEntry = entryName.toLowerCase();
    const entryExt = path.posix.extname(lowerEntry).replace(/^\./, '');
    if (
      ACTIVE_OOXML_ENTRY_EXTENSIONS.has(entryExt) ||
      lowerEntry.endsWith('vbaproject.bin') ||
      lowerEntry.includes('activex/')
    ) {
      throw new AppError(
        400,
        'UNSAFE_ARCHIVE_STRUCTURE',
        `Prohibited active content or macro component detected inside .${ext}`
      );
    }

    totalUncompressed += uncompSize;
    totalCompressed += compSize;
    if (totalUncompressed > OOXML_LIMITS.MAX_UNCOMPRESSED_BYTES) {
      throw new AppError(
        400,
        'UNSAFE_ARCHIVE_STRUCTURE',
        `.${ext} decompressed size exceeds maximum safe limit (${OOXML_LIMITS.MAX_UNCOMPRESSED_BYTES / (1024 * 1024)} MB)`
      );
    }

    entries.push(lowerEntry);
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  const effectiveCompressed = Math.max(totalCompressed, buf.length, 1);
  if (
    totalUncompressed > OOXML_LIMITS.RATIO_CHECK_FLOOR_BYTES &&
    totalUncompressed / effectiveCompressed > OOXML_LIMITS.MAX_COMPRESSION_RATIO
  ) {
    throw new AppError(400, 'UNSAFE_ARCHIVE_STRUCTURE', `Suspicious compression ratio detected inside .${ext}`);
  }

  const hasContentTypes = entries.includes('[content_types].xml');
  if (!hasContentTypes) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Archive is not a valid OOXML .${ext} package`);
  }

  if (ext === 'xlsx') {
    const hasWorkbook = entries.some((e) => e === 'xl/workbook.xml' || e.startsWith('xl/worksheets/'));
    if (!hasWorkbook) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'Uploaded file is not a valid Excel (.xlsx) workbook');
    }
  } else if (ext === 'docx') {
    const hasDocumentXml = entries.includes('word/document.xml');
    if (!hasDocumentXml) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'Uploaded file is not a valid Word (.docx) document');
    }
  }
}

function validateOle2Buffer(buf, ext) {
  const oleSig = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  if (buf.length < 512 || !buf.subarray(0, 8).equals(oleSig)) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `File content does not match legacy Office OLE2 .${ext} structure`);
  }

  const sectorShift = buf.readUInt16LE(30);
  if (sectorShift < 7 || sectorShift > 12) {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Legacy Office .${ext} header has invalid sector geometry`);
  }

  // Distinguish DOC vs XLS directory stream markers (UTF-16LE encoded in OLE2 directory sectors)
  const utf16Markers = {
    doc: ['WordDocument', '1Table', '0Table'],
    xls: ['Workbook', 'Book'],
  };

  const hasOwnMarker = utf16Markers[ext].some((marker) =>
    buf.includes(Buffer.from(marker, 'utf16le'))
  );
  const oppositeExt = ext === 'doc' ? 'xls' : 'doc';
  const hasOppositeMarker = utf16Markers[oppositeExt].some((marker) =>
    buf.includes(Buffer.from(marker, 'utf16le'))
  );

  if (hasOppositeMarker && !hasOwnMarker) {
    throw new AppError(400, 'MIME_TYPE_MISMATCH', `Legacy Office content matches .${oppositeExt}, not .${ext}`);
  }
  if (!hasOwnMarker) {
    throw new AppError(
      400,
      'INVALID_FILE_STRUCTURE',
      `Legacy .${ext} compound document does not contain expected ${ext.toUpperCase()} stream markers`
    );
  }
}

function validateCsvOrTxtBuffer(buf, ext) {
  if (containsBinaryOrExecutableHeader(buf)) {
    throw new AppError(400, 'UNSAFE_FILE_CONTENT', `Text/CSV upload contains binary or unsafe executable content`);
  }

  let decoded;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    throw new AppError(400, 'INVALID_FILE_STRUCTURE', `Uploaded .${ext} file is not valid UTF-8 text`);
  }

  if (decoded.trim().length === 0) {
    throw new AppError(400, 'EMPTY_FILE_NOT_ALLOWED', `Uploaded .${ext} file contains no readable content`);
  }

  let hasFormulaCells = false;
  if (ext === 'csv') {
    const lines = decoded
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      throw new AppError(400, 'EMPTY_FILE_NOT_ALLOWED', 'Uploaded CSV file contains no rows');
    }
    const maxCols = lines.reduce((max, line) => Math.max(max, line.split(',').length), 0);
    if (lines.length === 1 && maxCols === 1 && lines[0].length > 1000) {
      throw new AppError(400, 'INVALID_FILE_STRUCTURE', 'Uploaded CSV file lacks recognizable delimited structure');
    }
    for (const line of lines.slice(0, 500)) {
      const cells = line.split(',');
      for (const cell of cells) {
        const cleaned = cell.replace(/^["'\s]+/, '');
        if (/^[=+\-@]/.test(cleaned)) {
          hasFormulaCells = true;
          break;
        }
      }
      if (hasFormulaCells) break;
    }
  }

  return { hasFormulaCells };
}

/**
 * Extensible hook for future external AV integration (no fake AV pass status).
 */
export async function scanStagedFileHook() {
  return {
    scannerActive: false,
    scanStatus: 'NOT_SCANNED_AV_NOT_CONFIGURED',
    disclaimer:
      'Validated extension, file size, signatures, and structure. Dedicated antivirus scanning is not active in this runtime.',
  };
}

/**
 * Performs comprehensive non-DB validation and SHA-256 hashing on a staged temporary upload.
 */
export async function validateUploadedTempFile({
  tempPath,
  originalFileName,
  declaredMimeType,
  fileSizeBytes,
  allowedFormats = ALLOWED_DOCUMENT_FORMATS,
  maxFileSizeMb = 15,
}) {
  const { sanitizedName, ext } = extractAndValidateExtension(originalFileName, allowedFormats);

  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    throw new AppError(400, 'EMPTY_FILE_NOT_ALLOWED', 'Uploaded file cannot be empty (0 bytes)');
  }

  const maxBytes = maxFileSizeMb * 1024 * 1024;
  if (fileSizeBytes > maxBytes) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `Uploaded file exceeds the allowed ${maxFileSizeMb} MB limit for this requirement`
    );
  }

  assertMimeConsistency(ext, declaredMimeType);

  const fileBuf = await fsp.readFile(tempPath);
  if (fileBuf.length === 0) {
    throw new AppError(400, 'EMPTY_FILE_NOT_ALLOWED', 'Uploaded file is empty on disk');
  }
  if (fileBuf.length > maxBytes) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `Uploaded file exceeds the allowed ${maxFileSizeMb} MB limit for this requirement`
    );
  }

  let hasFormulaCells = false;
  switch (ext) {
    case 'pdf':
      validatePdfBuffer(fileBuf);
      break;
    case 'jpg':
    case 'jpeg':
      validateJpegBuffer(fileBuf);
      break;
    case 'png':
      validatePngBuffer(fileBuf);
      break;
    case 'xlsx':
    case 'docx':
      validateOoxmlBuffer(fileBuf, ext);
      break;
    case 'xls':
    case 'doc':
      validateOle2Buffer(fileBuf, ext);
      break;
    case 'csv':
    case 'txt': {
      const csvRes = validateCsvOrTxtBuffer(fileBuf, ext);
      hasFormulaCells = csvRes.hasFormulaCells;
      break;
    }
    default:
      throw new AppError(400, 'UNSUPPORTED_FILE_FORMAT', `Unsupported file extension ".${ext}"`);
  }

  const [{ sha256Hash, sizeBytes }, scanMetadata] = await Promise.all([
    computeFileSha256AndSize(tempPath),
    scanStagedFileHook({ tempPath, ext, mimeType: CANONICAL_MIME_BY_EXTENSION[ext] }),
  ]);

  return {
    originalFileName: sanitizedName,
    extension: ext,
    mimeType: CANONICAL_MIME_BY_EXTENSION[ext],
    fileSizeBytes: sizeBytes,
    sha256Hash,
    hasFormulaCells,
    scanMetadata,
  };
}
