/**
 * Shared JWT configuration — fail closed when secret is missing/weak in production.
 */
const { isProductionRuntime } = require('./payments');

const INSECURE_DEFAULTS = new Set([
  '',
  'your-secret-key',
  'your_super_secret_jwt_key_change_this',
  'secret',
  'changeme',
  'jwt_secret',
]);

function getJwtSecret() {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret || INSECURE_DEFAULTS.has(secret)) {
    if (isProductionRuntime()) {
      const err = new Error(
        'JWT_SECRET is missing or uses an insecure default. Set a strong JWT_SECRET before starting in production.'
      );
      err.code = 'JWT_SECRET_REQUIRED';
      throw err;
    }
    // Non-production only: keep a clearly-dev fallback so local tests can boot.
    return process.env.JWT_SECRET_DEV_FALLBACK || 'sk-win-dev-only-jwt-secret';
  }
  return secret;
}

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';

module.exports = {
  getJwtSecret,
  JWT_EXPIRES_IN,
  INSECURE_DEFAULTS,
};
