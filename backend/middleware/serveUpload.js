const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const UploadedFile = require('../models/UploadedFile');
const { uploadsDir } = require('../utils/uploadsDir');
const { mediaOrigin } = require('../config/media');
const { sanitizeImage, ImageError, MAX_BYTES, waitForImageSlot } = require('../services/imageUpload');

const IMAGE_NAME = /^img_(?:[0-9]{1,16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(?:jpe?g|png|webp|gif)$/i;
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function mediaHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
  });
  next();
}

async function readLegacyFile(filename) {
  const file = path.join(uploadsDir, filename);
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_BYTES) return null;
    return await fs.readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function serveUpload(req, res, next) {
  const { filename } = req.params;
  const release = await waitForImageSlot();
  if (!release) return res.status(503).end();
  try {
    if (res.destroyed) return;
    const record = await UploadedFile.findOne({ filename });
    if (record?.sanitized && IMAGE_MIME.has(record.mimetype) && record.data?.length <= MAX_BYTES) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
      return res.type(record.mimetype).send(record.data);
    }

    const data = record?.data || await readLegacyFile(filename);
    if (!data) return res.status(404).end();
    const image = await sanitizeImage(data, { legacy: true });
    res.set('Cache-Control', 'public, max-age=300');
    return res.type(image.mime).send(image.data);
  } catch (error) {
    if (error instanceof ImageError) return res.status(404).end();
    return next(error);
  } finally {
    release();
  }
}

function createMediaRouter({ redirectToMedia = false } = {}) {
  const router = express.Router();
  router.use(mediaHeaders);
  router.get('/:filename', (req, res, next) => {
    if (!IMAGE_NAME.test(req.params.filename)) return res.status(404).end();
    if (redirectToMedia) {
      let origin;
      try {
        origin = mediaOrigin();
      } catch {
        return res.status(503).end();
      }
      if (origin) return res.status(302).location(`${origin}/uploads/${req.params.filename}`).end();
    }
    return serveUpload(req, res, next);
  });
  router.use((req, res) => res.status(404).end());
  router.use((error, req, res, next) => {
    if (error instanceof URIError) return res.status(404).end();
    console.error('Media read failed:', error.name);
    res.status(503).end();
  });
  return router;
}

module.exports = { createMediaRouter, mediaHeaders };
