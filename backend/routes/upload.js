const express = require('express');
const multer = require('multer');
const { randomUUID } = require('node:crypto');
const { authMiddleware } = require('../middleware/auth');
const { getPublicBaseUrl } = require('../utils/publicUrl');
const { mediaOrigin } = require('../config/media');
const UploadedFile = require('../models/UploadedFile');
const { sanitizeImage, ImageError, MAX_BYTES, tryAcquireImageSlot } = require('../services/imageUpload');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES + 1, files: 1, fields: 0, parts: 2 },
}).single('image');

function fail(res, status, message) {
  return res.status(status).json({ error: message, message });
}

router.post('/', authMiddleware, (req, res) => {
  let origin;
  try {
    origin = mediaOrigin() || getPublicBaseUrl(req);
  } catch {
    return fail(res, 503, 'Media service is not configured');
  }
  const release = tryAcquireImageSlot();
  if (!release) return fail(res, 503, 'Image service is busy. Try again.');

  const deadline = setTimeout(() => req.destroy(), 30000);
  upload(req, res, async (err) => {
    clearTimeout(deadline);
    try {
      if (req.destroyed && !req.complete) return;
      if (err?.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'Image must be 4MB or smaller');
      if (err) return fail(res, 400, 'Upload exactly one image');
      if (!req.file) return fail(res, 400, 'No file uploaded');

      const image = await sanitizeImage(req.file.buffer);
      const filename = `img_${randomUUID()}.${image.extension}`;
      await UploadedFile.create({
        filename,
        mimetype: image.mime,
        data: image.data,
        size: image.data.length,
        sanitized: true,
      });

      const path = `/uploads/${filename}`;
      return res.status(201).json({ url: `${origin}${path}`, path, filename });
    } catch (error) {
      if (error instanceof ImageError) return fail(res, error.status, error.message);
      console.error('Upload persist failed:', error.name);
      return fail(res, 500, 'Failed to save image. Try again.');
    } finally {
      release();
    }
  });
});

module.exports = router;
