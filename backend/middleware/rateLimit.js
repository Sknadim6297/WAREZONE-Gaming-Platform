/**
 * Lightweight in-memory rate limiter (per-process).
 * Keys combine IP + optional user/identifier so limits are not IP-only.
 * Suitable for single-instance deploys; use Redis/shared store for multi-instance.
 */

const stores = new Map(); // name -> Map(key -> { count, windowStart })

function clientIp(req) {
  return (
    req.ip ||
    req.connection?.remoteAddress ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

function getStore(name) {
  if (!stores.has(name)) stores.set(name, new Map());
  return stores.get(name);
}

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * @param {object} options
 * @param {string} options.name - bucket name
 * @param {number} [options.windowMs]
 * @param {number} [options.max]
 * @param {(req) => string} [options.keyFn] - extra identity (userId, email, …)
 * @param {boolean} [options.skipSuccessful] - unused; reserved
 * @param {(req) => boolean} [options.skip]
 */
function createRateLimiter(options = {}) {
  const name = options.name || 'default';
  const windowMs = options.windowMs ?? 60_000;
  const max = options.max ?? 60;
  const keyFn = options.keyFn || (() => '');
  const skip = options.skip || (() => false);

  const middleware = function rateLimitMiddleware(req, res, next) {
    try {
      if (skip(req)) return next();

      const ip = clientIp(req);
      const extra = String(keyFn(req) || '')
        .trim()
        .toLowerCase()
        .slice(0, 256);
      const key = extra ? `${ip}|${extra}` : `ip:${ip}`;

      const store = getStore(name);
      const now = Date.now();
      if (store.size >= 10000 && !store.has(key)) {
        for (const [storedKey, value] of store) {
          if (now - value.windowStart >= windowMs) store.delete(storedKey);
        }
        if (store.size >= 10000) return res.status(429).json({ code: 'RATE_LIMITED' });
      }
      let entry = store.get(key);

      if (!entry || now - entry.windowStart >= windowMs) {
        entry = { count: 0, windowStart: now };
      }

      entry.count += 1;
      store.set(key, entry);

      const remaining = Math.max(0, max - entry.count);
      const resetSec = Math.ceil((entry.windowStart + windowMs - now) / 1000);

      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.max(0, resetSec)));

      if (entry.count > max) {
        res.setHeader('Retry-After', String(Math.max(1, resetSec)));
        return res.status(429).json({
          error: 'Too many requests. Please wait and try again.',
          code: 'RATE_LIMITED',
          retryAfterSec: Math.max(1, resetSec),
        });
      }

      return next();
    } catch (err) {
      // Fail open — never block legitimate traffic on limiter bugs
      console.warn('[rateLimit] error, allowing request:', err.message);
      return next();
    }
  };

  middleware.reset = () => {
    stores.delete(name);
  };

  middleware._meta = { name, windowMs, max };
  return middleware;
}

function resetAllRateLimiters() {
  stores.clear();
}

/** Preset limiters for sensitive endpoints */
const authLoginLimiter = createRateLimiter({
  name: 'auth-login',
  windowMs: envInt('RATE_AUTH_LOGIN_WINDOW_MS', 15 * 60 * 1000),
  max: envInt('RATE_AUTH_LOGIN_MAX', 20),
  keyFn: (req) => String(req.body?.email || req.body?.username || req.body?.identifier || ''),
});

const authRegisterLimiter = createRateLimiter({
  name: 'auth-register',
  windowMs: envInt('RATE_AUTH_REGISTER_WINDOW_MS', 60 * 60 * 1000),
  max: envInt('RATE_AUTH_REGISTER_MAX', 10),
  keyFn: (req) => String(req.body?.email || ''),
});

const authOtpLimiter = createRateLimiter({
  name: 'auth-otp',
  windowMs: envInt('RATE_AUTH_OTP_WINDOW_MS', 15 * 60 * 1000),
  max: envInt('RATE_AUTH_OTP_MAX', 8),
  keyFn: (req) =>
    String(req.body?.identifier || req.body?.email || req.body?.phone || req.body?.otp || ''),
});

/** Per-user join traffic — high enough for retries, not for floods */
const tournamentJoinLimiter = createRateLimiter({
  name: 'tournament-join',
  windowMs: envInt('RATE_JOIN_WINDOW_MS', 60 * 1000),
  max: envInt('RATE_JOIN_MAX', 30),
  keyFn: (req) => String(req.userId || ''),
});

const tournamentSlotLimiter = createRateLimiter({
  name: 'tournament-slot',
  windowMs: envInt('RATE_SLOT_WINDOW_MS', 60 * 1000),
  max: envInt('RATE_SLOT_MAX', 40),
  keyFn: (req) => String(req.userId || ''),
});

const tournamentTeamLimiter = createRateLimiter({
  name: 'tournament-team',
  windowMs: envInt('RATE_TEAM_WINDOW_MS', 60 * 1000),
  max: envInt('RATE_TEAM_MAX', 20),
  keyFn: (req) => String(req.userId || ''),
});

const paymentCreateLimiter = createRateLimiter({
  name: 'payment-create',
  windowMs: envInt('RATE_PAYMENT_CREATE_WINDOW_MS', 60 * 1000),
  max: envInt('RATE_PAYMENT_CREATE_MAX', 15),
  keyFn: (req) => String(req.userId || ''),
});

/**
 * Webhook: generous IP limit so provider retries succeed.
 * Idempotency is enforced in payment services — do not tighten this aggressively.
 */
const paymentWebhookLimiter = createRateLimiter({
  name: 'payment-webhook',
  windowMs: envInt('RATE_WEBHOOK_WINDOW_MS', 60 * 1000),
  max: envInt('RATE_WEBHOOK_MAX', 300),
  keyFn: (req) => String(req.body?.order_id || req.body?.orderId || ''),
});

module.exports = {
  createRateLimiter,
  resetAllRateLimiters,
  clientIp,
  authLoginLimiter,
  authRegisterLimiter,
  authOtpLimiter,
  tournamentJoinLimiter,
  tournamentSlotLimiter,
  tournamentTeamLimiter,
  paymentCreateLimiter,
  paymentWebhookLimiter,
};
