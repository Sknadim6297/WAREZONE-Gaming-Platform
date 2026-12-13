/**
 * Keep release.config.cjs + website/src/release.js in sync with app.json.
 * Run automatically before apk:sync / website:build.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP_JSON = path.join(ROOT, 'app.json');
const RELEASE_CONFIG = path.join(ROOT, 'release.config.cjs');
const WEBSITE_RELEASE = path.join(ROOT, 'website', 'src', 'release.js');

function readAppVersion() {
  const app = JSON.parse(fs.readFileSync(APP_JSON, 'utf8'));
  const expo = app.expo || {};
  const version = String(expo.version || '1.0.0').trim();
  const versionCode = Number(expo.android?.versionCode) || 1;
  return { version, versionCode };
}

function readExistingRelease() {
  if (!fs.existsSync(RELEASE_CONFIG)) return {};
  delete require.cache[require.resolve(RELEASE_CONFIG)];
  return require(RELEASE_CONFIG);
}

function writeReleaseConfig({ version, versionCode, prev }) {
  const fileName = `WAREZONE-v${version}.apk`;
  const versionChanged = String(prev.version || '') !== version;
  const external = String(prev.externalDownloadUrl || '').trim();
  const body = `/** Shared APK release metadata — auto-synced from app.json by scripts/sync-release-metadata.js */
module.exports = {
  version: '${version}',
  versionCode: ${versionCode},
  fileName: '${fileName}',
  title: ${JSON.stringify(prev.title || 'WAREZONE Tournament')},
  androidMin: ${JSON.stringify(prev.androidMin || 'Android 8.0 (API 26)+')},
  releaseNotes: ${JSON.stringify(
    versionChanged
      ? `WAREZONE v${version} — official Android APK. Install or update over your existing app.`
      : prev.releaseNotes ||
          `WAREZONE v${version} — official Android APK. Install or update over your existing app.`
  )},
  /** Absolute APK URL preferred by the download API (GitHub raw / CDN). */
  externalDownloadUrl: ${JSON.stringify(external)},
};
`;
  fs.writeFileSync(RELEASE_CONFIG, body, 'utf8');
}

function writeWebsiteRelease({ version, prev }) {
  const fileName = `WAREZONE-v${version}.apk`;
  const direct = `/downloads/${fileName}`;
  const notes =
    prev.releaseNotes ||
    `WAREZONE v${version} — official Android APK. Install or update over your existing app.`;
  const body = `/**
 * Single public website release source.
 * Prefer editing release.config.cjs, then run: node scripts/sync-release-metadata.js
 * Do not point website downloads at an unpublished mobile version.
 */
export const APP_RELEASE = {
  version: '${version}',
  fileName: '${fileName}',
  title: ${JSON.stringify(prev.title || 'WAREZONE Tournament')},
  androidMin: ${JSON.stringify(prev.androidMin || 'Android 8.0 (API 26)+')},
  releaseNotes: ${JSON.stringify(notes)},
  directDownloadUrl: ${JSON.stringify(direct)},
};

const DEFAULT_PWA_URL = 'https://sk-win-pwa.onrender.com';

function resolvePwaUrl() {
  const raw = String(import.meta.env.VITE_PWA_URL || DEFAULT_PWA_URL)
    .trim()
    .replace(/\\/$/, '');
  if (!raw) return DEFAULT_PWA_URL;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host === 'api.nazora.tech' || host.startsWith('api.') || host.includes('sk-win-api')) {
      return DEFAULT_PWA_URL;
    }
  } catch {
    return DEFAULT_PWA_URL;
  }
  return raw;
}

/** Expo Web PWA (verified login: https://sk-win-pwa.onrender.com/login). */
export const PWA_URL = resolvePwaUrl();

export const IOS_TESTFLIGHT_URL = String(import.meta.env.VITE_IOS_TESTFLIGHT_URL || '').trim();
export const IOS_APP_STORE_URL = String(import.meta.env.VITE_IOS_APP_URL || '').trim();
export const IOS_INSTALL_URL = IOS_APP_STORE_URL || IOS_TESTFLIGHT_URL;
`;
  fs.writeFileSync(WEBSITE_RELEASE, body, 'utf8');
}

function main() {
  const { version, versionCode } = readAppVersion();
  const prev = readExistingRelease();
  if (version !== prev.version || versionCode !== prev.versionCode) {
    console.log(`[release] retaining published APK v${prev.version} while app v${version} is pending release`);
    return;
  }
  writeReleaseConfig({ version, versionCode, prev });
  writeWebsiteRelease({ version, prev });
  console.log(`[release] synced metadata → v${version} (versionCode ${versionCode})`);
}

main();
