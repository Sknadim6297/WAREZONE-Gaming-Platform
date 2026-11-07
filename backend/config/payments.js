/**
 * Master payment switch for testing phase.
 * When PAYMENT_ENABLED=false, no real-money payment / top-up / gateway calls run.
 * Set PAYMENT_ENABLED=true in backend/.env to enable ZapUPI (still requires ZAPUPI_KEY).
 * Currently off so Add Coins credits the wallet directly for testing.
 */

const truthy = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'on';
};

const PAYMENT_DISABLED_MESSAGE =
  'Payment is currently disabled for testing. Real-money deposits and gateway payments are turned off.';

const WITHDRAW_DISABLED_MESSAGE =
  'Withdrawals are currently disabled for testing. Payment features will return when testing is complete.';

/**
 * Master switch. Defaults to false when unset (safe for testing).
 */
function isPaymentEnabled() {
  const raw = process.env.PAYMENT_ENABLED;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return false;
  }
  return truthy(raw);
}

/**
 * Free/demo wallet credits (POST /wallet/topup without ZapUPI).
 * Allowed only when payments are OFF and either:
 *  - NODE_ENV is not production, OR
 *  - ALLOW_DEMO_WALLET_CREDIT=true is explicitly set (isolated staging).
 */
function allowDemoWalletCredit() {
  if (isPaymentEnabled()) return false;
  if (truthy(process.env.ALLOW_DEMO_WALLET_CREDIT)) return true;
  const env = String(process.env.NODE_ENV || '').trim().toLowerCase();
  return env !== 'production';
}

function assertPaymentsEnabled() {
  if (!isPaymentEnabled()) {
    const err = new Error(PAYMENT_DISABLED_MESSAGE);
    err.code = 'PAYMENT_DISABLED';
    err.status = 503;
    throw err;
  }
}

/** Express middleware — blocks payment-related routes while testing. */
function requirePaymentsEnabled(req, res, next) {
  if (!isPaymentEnabled()) {
    return res.status(503).json({
      success: false,
      code: 'PAYMENT_DISABLED',
      enabled: false,
      message: PAYMENT_DISABLED_MESSAGE,
    });
  }
  return next();
}

module.exports = {
  isPaymentEnabled,
  allowDemoWalletCredit,
  assertPaymentsEnabled,
  requirePaymentsEnabled,
  PAYMENT_DISABLED_MESSAGE,
  WITHDRAW_DISABLED_MESSAGE,
};
