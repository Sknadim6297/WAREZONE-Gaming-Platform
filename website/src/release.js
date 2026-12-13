/**
 * Single public website release source.
 * Website builds must NOT overwrite this from app.json (mobile may already be 1.0.7+).
 */
export const APP_RELEASE = {
  version: '1.0.6',
  fileName: 'WAREZONE-v1.0.6.apk',
  title: 'WAREZONE Tournament',
  androidMin: 'Android 8.0 (API 26)+',
  releaseNotes: 'WAREZONE v1.0.6 — official Android APK. Install or update over your existing app.',
  directDownloadUrl: '/downloads/WAREZONE-v1.0.6.apk',
};

const DEFAULT_PWA_URL = 'https://sk-win-pwa.onrender.com';

function resolvePwaUrl() {
  const raw = String(import.meta.env.VITE_PWA_URL || DEFAULT_PWA_URL)
    .trim()
    .replace(/\/$/, '');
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
