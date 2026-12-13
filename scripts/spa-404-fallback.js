/**
 * Copy dist/index.html → dist/404.html so Render static deep links
 * (e.g. /download) load the SPA when dashboard rewrites are missing.
 */
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'website', 'dist');
const index = path.join(dist, 'index.html');
const notFound = path.join(dist, '404.html');

if (!fs.existsSync(index)) {
  console.warn('[spa-404] skip — website/dist/index.html missing');
  process.exit(0);
}

fs.copyFileSync(index, notFound);
console.log('[spa-404] wrote website/dist/404.html');
