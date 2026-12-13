/**
 * Optional dedicated media origin (sk-win-media / media.nazora.tech).
 * When unset, the API serves /uploads from MongoDB on the same origin
 * (Hostinger api.nazora.tech). That keeps images alive across redeploys.
 */
function mediaOrigin() {
  const production = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
  const configured = process.env.MEDIA_PUBLIC_ORIGIN?.trim();
  if (!configured) return null;

  const media = new URL(configured);
  if (
    !['http:', 'https:'].includes(media.protocol) ||
    (production && media.protocol !== 'https:') ||
    media.username ||
    media.password ||
    media.pathname !== '/' ||
    media.search ||
    media.hash
  ) {
    throw new Error('MEDIA_PUBLIC_ORIGIN must be an origin (HTTPS in production)');
  }

  const api = new URL(
    process.env.PUBLIC_BASE_URL ||
      process.env.API_PUBLIC_URL ||
      (production ? 'https://api.nazora.tech' : 'http://localhost:5000')
  );
  if (media.origin === api.origin || (production && media.hostname === api.hostname)) {
    throw new Error('MEDIA_PUBLIC_ORIGIN must be separate from the API and admin origin');
  }
  return media.origin;
}

module.exports = { mediaOrigin };
