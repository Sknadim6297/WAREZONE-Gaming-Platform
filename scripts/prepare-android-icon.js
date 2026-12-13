/**
 * Build padded Android adaptive + store icons from the original WAREZONE logo.
 * Adaptive icons only show the center ~66% — full-bleed logos get cropped.
 *
 * Run: node scripts/prepare-android-icon.js
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'assets', 'logo', 'WAREZONE_LOGO.png');
const ADAPTIVE = path.join(ROOT, 'assets', 'logo', 'WAREZONE_ADAPTIVE_FOREGROUND.png');
const APP_ICON = path.join(ROOT, 'assets', 'logo', 'WAREZONE_APP_ICON.png');
const CANVAS = 1024;
/** Logo tile as fraction of canvas (inside adaptive safe zone). */
const LOGO_SCALE = 0.52;
const BG = { r: 10, g: 14, b: 26, alpha: 1 }; // #0a0e1a
const BORDER = { r: 30, g: 58, b: 95, alpha: 1 }; // muted blue-black ring
const BORDER_WIDTH = 28;

async function getSharp() {
  try {
    return require('sharp');
  } catch {
    console.log('[android-icon] installing sharp…');
    execFileSync('npm', ['install', '--no-save', 'sharp'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: true,
    });
    return require('sharp');
  }
}

async function buildPaddedIcon(sharp, dest, { withBorder }) {
  const meta = await sharp(SRC).metadata();
  const logoSize = Math.round(CANVAS * LOGO_SCALE);

  // Flatten near-black plate onto brand bg so padding is continuous navy, not a nested black square.
  const logo = await sharp(SRC)
    .flatten({ background: BG })
    .resize(logoSize, logoSize, {
      fit: 'contain',
      background: { r: BG.r, g: BG.g, b: BG.b, alpha: 1 },
    })
    .png()
    .toBuffer();

  const left = Math.round((CANVAS - logoSize) / 2);
  const top = Math.round((CANVAS - logoSize) / 2);

  const layers = [];
  if (withBorder) {
    const ring = await sharp({
      create: {
        width: CANVAS,
        height: CANVAS,
        channels: 4,
        background: BORDER,
      },
    })
      .png()
      .toBuffer();
    const inner = await sharp({
      create: {
        width: CANVAS - BORDER_WIDTH * 2,
        height: CANVAS - BORDER_WIDTH * 2,
        channels: 4,
        background: BG,
      },
    })
      .png()
      .toBuffer();
    layers.push({ input: ring, left: 0, top: 0 });
    layers.push({ input: inner, left: BORDER_WIDTH, top: BORDER_WIDTH });
  }

  layers.push({ input: logo, left, top });

  await sharp({
    create: {
      width: CANVAS,
      height: CANVAS,
      channels: 4,
      background: BG,
    },
  })
    .composite(layers)
    .png({ compressionLevel: 9 })
    .toFile(dest);

  const out = fs.statSync(dest);
  console.log(
    `[android-icon] wrote ${path.relative(ROOT, dest)} (${CANVAS}x${CANVAS}, logo ${logoSize}px from ${meta.width}x${meta.height}, border=${withBorder}, ${(out.size / 1024).toFixed(1)} KB)`
  );
}

async function main() {
  if (!fs.existsSync(SRC)) {
    console.warn('[android-icon] source logo missing:', SRC);
    process.exit(0);
  }

  const sharp = await getSharp();
  // Adaptive foreground: solid brand pad (mask crops outer ring on launcher).
  await buildPaddedIcon(sharp, ADAPTIVE, { withBorder: false });
  // Store / legacy icon: subtle blue-black border for premium frame.
  await buildPaddedIcon(sharp, APP_ICON, { withBorder: true });
}

main().catch((err) => {
  console.error('[android-icon]', err);
  process.exit(1);
});
