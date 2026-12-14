/**
 * Build padded Android adaptive + store icons from the original WAREZONE logo.
 * Adaptive icons only show the center ~66% — full-bleed logos get cropped.
 *
 * Run: node scripts/prepare-android-icon.js
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'warzoneicon.png');
const ADAPTIVE = path.join(ROOT, 'assets', 'logo', 'WAREZONE_ADAPTIVE_FOREGROUND.png');
const APP_ICON = path.join(ROOT, 'assets', 'logo', 'WAREZONE_APP_ICON.png');
const PREVIEW = path.join(ROOT, 'assets', 'logo', 'WAREZONE_ICON_PREVIEW.png');
const CANVAS = 1024;
const LOGO_WIDTH_FRACTION = 0.58;
const BACKGROUND = { r: 0, g: 0, b: 0, alpha: 1 };
const BLACK_THRESHOLD = 4;

async function getLogoCrop() {
  const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = info.width;
  let top = info.height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const offset = (y * info.width + x) * info.channels;
      if (Math.max(data[offset], data[offset + 1], data[offset + 2]) <= BLACK_THRESHOLD) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }

  if (right < left || bottom < top) throw new Error('Source logo has no visible pixels');
  const width = right - left + 1;
  const height = bottom - top + 1;
  const input = await sharp(SRC).extract({ left, top, width, height }).png().toBuffer();
  return { input, width, height };
}

async function makeTransparentLogo(input, width, height) {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4);

  for (let i = 0, j = 0; i < data.length; i += info.channels, j += 4) {
    const alpha = Math.max(data[i], data[i + 1], data[i + 2]);
    rgba[j] = alpha ? Math.round((data[i] * 255) / alpha) : 0;
    rgba[j + 1] = alpha ? Math.round((data[i + 1] * 255) / alpha) : 0;
    rgba[j + 2] = alpha ? Math.round((data[i + 2] * 255) / alpha) : 0;
    rgba[j + 3] = alpha;
  }

  return sharp(rgba, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .resize(width, height)
    .png()
    .toBuffer();
}

async function buildIcons() {
  const crop = await getLogoCrop();
  const logoWidth = Math.round(CANVAS * LOGO_WIDTH_FRACTION);
  const logoHeight = Math.round(logoWidth * crop.height / crop.width);
  const left = Math.round((CANVAS - logoWidth) / 2);
  const top = Math.round((CANVAS - logoHeight) / 2);

  const opaqueLogo = await sharp(crop.input)
    .resize(logoWidth, logoHeight)
    .png()
    .toBuffer();
  const transparentLogo = await makeTransparentLogo(crop.input, logoWidth, logoHeight);

  await sharp({
    create: { width: CANVAS, height: CANVAS, channels: 4, background: BACKGROUND },
  })
    .composite([{ input: opaqueLogo, left, top }])
    .png({ compressionLevel: 9 })
    .toFile(APP_ICON);

  await sharp({
    create: {
      width: CANVAS,
      height: CANVAS,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: transparentLogo, left, top }])
    .png({ compressionLevel: 9 })
    .toFile(ADAPTIVE);

  const tileSize = 300;
  const iconForTile = await sharp(APP_ICON)
    .resize(tileSize, tileSize)
    .png()
    .toBuffer();
  const roundedMask = await sharp({
    create: { width: tileSize, height: tileSize, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite([{
    input: Buffer.from(`<svg width="${tileSize}" height="${tileSize}">
      <rect x="0" y="0" width="${tileSize}" height="${tileSize}" rx="60" ry="60" fill="white"/>
    </svg>`),
  }]).png().toBuffer();
  const circleMask = await sharp({
    create: { width: tileSize, height: tileSize, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite([{
    input: Buffer.from(`<svg width="${tileSize}" height="${tileSize}">
      <circle cx="${tileSize / 2}" cy="${tileSize / 2}" r="${tileSize / 2}" fill="white"/>
    </svg>`),
  }]).png().toBuffer();
  const roundedTile = await sharp(iconForTile)
    .composite([{ input: roundedMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  const circleTile = await sharp(iconForTile)
    .composite([{ input: circleMask, blend: 'dest-in' }])
    .png()
    .toBuffer();
  await sharp({
    create: { width: 1024, height: 360, channels: 4, background: { r: 24, g: 24, b: 24, alpha: 1 } },
  })
    .composite([
      { input: iconForTile, left: 30, top: 30 },
      { input: roundedTile, left: 362, top: 30 },
      { input: circleTile, left: 694, top: 30 },
    ])
    .png({ compressionLevel: 9 })
    .toFile(PREVIEW);

  for (const dest of [APP_ICON, ADAPTIVE]) {
    const out = fs.statSync(dest);
    console.log(`[android-icon] wrote ${path.relative(ROOT, dest)} (${CANVAS}x${CANVAS}, ${(out.size / 1024).toFixed(1)} KB)`);
  }
  console.log(`[android-icon] visible logo ${logoWidth}x${logoHeight} (${Math.round(LOGO_WIDTH_FRACTION * 100)}% width; centered within adaptive safe zone)`);
}

async function main() {
  if (!fs.existsSync(SRC)) {
    console.warn('[android-icon] source logo missing:', SRC);
    process.exit(0);
  }

  await buildIcons();
}

main().catch((err) => {
  console.error('[android-icon]', err);
  process.exit(1);
});
