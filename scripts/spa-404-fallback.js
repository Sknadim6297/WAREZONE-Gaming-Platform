/**
 * SPA fallbacks for Render static hosting:
 * - dist/404.html (Render serves this for missing paths)
 * - dist/<route>/index.html for key deep links (works even when status is 404)
 */
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'website', 'dist');
const index = path.join(dist, 'index.html');
const notFound = path.join(dist, '404.html');

const SPA_ROUTES = [
  'download',
  'about',
  'contact',
  'faq',
  'tournaments',
  'results',
  'leaderboard',
  'how-it-works',
  'tutorials',
  'news',
  'terms',
  'privacy',
];

if (!fs.existsSync(index)) {
  console.warn('[spa-404] skip — website/dist/index.html missing');
  process.exit(0);
}

fs.copyFileSync(index, notFound);
let routeCopies = 0;
for (const route of SPA_ROUTES) {
  const dir = path.join(dist, route);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(index, path.join(dir, 'index.html'));
  routeCopies += 1;
}

console.log(`[spa-404] wrote website/dist/404.html + ${routeCopies} route index.html files`);
