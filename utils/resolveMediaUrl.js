import { getApiOrigin, isPrivateOrLocalHost } from './apiConfig';

/** Retired Render API / media hosts — rewrite /uploads to the live API origin. */
const STALE_MEDIA_HOST =
  /^(sk-win-api\.onrender\.com|sk-win-media\.onrender\.com)$/i;

function shouldRewriteHost(hostname, pathname) {
  if (!hostname) return false;
  if (isPrivateOrLocalHost(hostname)) return true;
  if (STALE_MEDIA_HOST.test(hostname)) return true;
  // Any old onrender upload URL should follow the current API host.
  if (hostname.endsWith('.onrender.com') && /^\/uploads\//i.test(pathname || '')) return true;
  return false;
}

/**
 * Turn relative /uploads paths into absolute URLs using the configured API origin.
 * Rewrites localhost, private LAN, and stale Render hosts from stored DB URLs.
 */
export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';

  const trimmed = url.trim();
  const apiOrigin = getApiOrigin();

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);

      if (shouldRewriteHost(parsed.hostname, parsed.pathname)) {
        const apiParsed = new URL(apiOrigin.startsWith('http') ? apiOrigin : `https://${apiOrigin}`);
        parsed.protocol = apiParsed.protocol;
        parsed.hostname = apiParsed.hostname;
        parsed.port = apiParsed.port;
        return parsed.toString();
      }

      return trimmed;
    }

    if (trimmed.startsWith('/')) {
      return `${apiOrigin}${trimmed}`;
    }

    return `${apiOrigin}/${trimmed}`;
  } catch {
    return trimmed.startsWith('http') ? trimmed : `${apiOrigin}/${trimmed.replace(/^\//, '')}`;
  }
}
