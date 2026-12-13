/**
 * Import legacy disk files under backend/uploads into Mongo UploadedFile.
 * Does NOT delete disk files. Optionally rewrites stale absolute upload URLs
 * in content collections to relative /uploads/... paths.
 *
 * Usage (from repo root or backend):
 *   node backend/scripts/migrate-uploads-to-mongo.js
 *   node backend/scripts/migrate-uploads-to-mongo.js --rewrite-urls
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const UploadedFile = require('../models/UploadedFile');
const { uploadsDir } = require('../utils/uploadsDir');
const { sanitizeImage, ImageError } = require('../services/imageUpload');

const IMAGE_NAME = /^img_(?:[0-9]{1,16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(?:jpe?g|png|webp|gif)$/i;
const rewriteUrls = process.argv.includes('--rewrite-urls');

const STALE =
  /https?:\/\/(sk-win-api\.onrender\.com|sk-win-media\.onrender\.com|[^/\s]+\.onrender\.com)(\/uploads\/[^?\s#]+)/gi;

async function rewriteCollection(Model, fields) {
  const filter = {
    $or: fields.map((f) => ({ [f]: { $regex: /onrender\.com\/uploads\//i } })),
  };
  const docs = await Model.find(filter).select(fields.join(' '));
  let changed = 0;
  for (const doc of docs) {
    let dirty = false;
    for (const f of fields) {
      const v = doc[f];
      if (typeof v !== 'string' || !v) continue;
      const next = v.replace(STALE, (_, _host, p) => p);
      if (next !== v) {
        doc[f] = next.startsWith('/') ? next : `/${next}`;
        dirty = true;
      }
    }
    if (dirty) {
      await doc.save();
      changed += 1;
    }
  }
  return { model: Model.modelName, scanned: docs.length, changed };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI required');
    process.exit(1);
  }
  await mongoose.connect(uri);
  console.log('[migrate-uploads] connected');

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  if (fs.existsSync(uploadsDir)) {
    const files = fs.readdirSync(uploadsDir).filter((n) => IMAGE_NAME.test(n));
    console.log(`[migrate-uploads] disk candidates: ${files.length} in ${uploadsDir}`);
    for (const filename of files) {
      const existing = await UploadedFile.findOne({ filename }).select('_id');
      if (existing) {
        skipped += 1;
        continue;
      }
      try {
        const raw = fs.readFileSync(path.join(uploadsDir, filename));
        const image = await sanitizeImage(raw, { legacy: true });
        await UploadedFile.create({
          filename,
          mimetype: image.mime,
          data: image.data,
          size: image.data.length,
          sanitized: true,
        });
        imported += 1;
        console.log('[migrate-uploads] imported', filename);
      } catch (e) {
        failed += 1;
        console.warn('[migrate-uploads] skip', filename, e instanceof ImageError ? e.message : e.name);
      }
    }
  } else {
    console.log('[migrate-uploads] no uploads dir at', uploadsDir);
  }

  const urlReport = [];
  if (rewriteUrls) {
    const HomeSlider = require('../models/HomeSlider');
    const Game = require('../models/Game');
    const GameMode = require('../models/GameMode');
    const Tournament = require('../models/Tournament');
    const TutorialVideo = require('../models/TutorialVideo');
    urlReport.push(await rewriteCollection(HomeSlider, ['image']));
    urlReport.push(await rewriteCollection(Game, ['image']));
    urlReport.push(await rewriteCollection(GameMode, ['image']));
    urlReport.push(await rewriteCollection(Tournament, ['bannerImage']));
    urlReport.push(await rewriteCollection(TutorialVideo, ['thumbnail']));
  }

  console.log(
    JSON.stringify(
      { imported, skipped, failed, rewriteUrls, urlReport, note: 'disk files preserved' },
      null,
      2
    )
  );
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
