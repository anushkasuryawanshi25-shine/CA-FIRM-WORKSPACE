import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { ensureStorageDirectories, getMaxUploadSizeBytes } from '../config/storage.js';
import { cleanupTempFileSafe } from '../services/storage.service.js';
import { AppError } from '../utils/AppError.js';

function createUploadInstance({ fieldName = 'file', maxFileSizeBytes = null } = {}) {
  const effectiveMaxBytes = maxFileSizeBytes || getMaxUploadSizeBytes();

  const storage = multer.diskStorage({
    destination(_req, _file, cb) {
      try {
        const dirs = ensureStorageDirectories();
        cb(null, dirs.tmpDir);
      } catch (err) {
        cb(err);
      }
    },
    filename(_req, file, cb) {
      const rawExt = path.extname(String(file?.originalname || '')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      cb(null, `multer-${crypto.randomUUID()}.${rawExt}`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: effectiveMaxBytes,
      files: 1,
      fields: 15,
      fieldNameSize: 100,
      fieldSize: 32 * 1024,
      parts: 20,
      headerPairs: 100,
    },
  });

  return upload.single(fieldName);
}

/**
 * Middleware running optional pre-upload authorization checks BEFORE Multer writes temp files,
 * guaranteeing disconnected/aborted or failed requests clean up temporary files.
 */
export function singleDocumentUpload(fieldName = 'file', { maxFileSizeBytes = null } = {}) {
  const multerMiddleware = createUploadInstance({ fieldName, maxFileSizeBytes });

  return (req, res, next) => {
    let finished = false;
    res.on('close', () => {
      if (!finished && req.file?.path) {
        void cleanupTempFileSafe(req.file.path);
      }
    });
    res.on('finish', () => {
      finished = true;
    });

    multerMiddleware(req, res, async (err) => {
      if (err) {
        if (req.file?.path) {
          await cleanupTempFileSafe(req.file.path);
        }
        return next(err);
      }

      if (!req.file) {
        return next(new AppError(400, 'FILE_REQUIRED', `A "${fieldName}" multipart file upload is required`));
      }

      return next();
    });
  };
}
