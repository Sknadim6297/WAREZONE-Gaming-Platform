const { isProductionRuntime } = require('./payments');

const truthy = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'on';
};

/** Normalize INR amount for comparison / storage (2 decimal places max). */
function normalizeInrAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100) / 100;
}

function isHttpsOrigin(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function getZapUpiConfig() {
  // Prefer ZAPUPI_KEY; accept aliases so dashboard docs naming still works.
  const zapKey = String(
    process.env.ZAPUPI_KEY || process.env.ZAPUPI_ZAP_KEY || process.env.ZAP_KEY || ''
  ).trim();
  const env = String(process.env.ZAPUPI_ENV || 'test').trim().toLowerCase();
  const enabled = truthy(process.env.ZAPUPI_ENABLED);
  const configured = Boolean(zapKey);
  const mode = ['production', 'cashier', 'zappay'].includes(env) ? env : 'test';
  const webhookReady = mode === 'test' || Boolean(process.env.ZAPUPI_WEBHOOK_SECRET?.trim());
  const productionModeReady = !isProductionRuntime() || mode !== 'test';
  const publicBaseUrlReady = isHttpsOrigin(process.env.PUBLIC_BASE_URL);
  const webhookIngressReady = mode === 'test' ||
    truthy(process.env.ZAPUPI_WEBHOOK_INGRESS_VERIFIED);
  const liveCashierReady = mode === 'test' ||
    truthy(process.env.ZAPUPI_LIVE_CASHIER_VERIFIED);

  const minAmount = Math.max(1, parseInt(process.env.ZAPUPI_MIN_AMOUNT || '1', 10) || 1);
  const maxAmount = Math.max(minAmount, parseInt(process.env.ZAPUPI_MAX_AMOUNT || '10000', 10) || 10000);

  // Active ZapUPI cashier (panel ID). Sent as cashier_id on create-order.
  const cashierId = String(
    process.env.ZAPUPI_CASHIER_ID || process.env.CASHIER_ID || ''
  ).trim();

  // Optional comma list. Empty = any amount within min/max is allowed.
  const allowedRaw = String(process.env.ZAPUPI_ALLOWED_TOPUP_AMOUNTS || '').trim();
  const allowedTopupAmounts = allowedRaw
    ? allowedRaw
      .split(',')
      .map((x) => normalizeInrAmount(x))
      .filter((n) => Number.isFinite(n) && n > 0)
    : [];

  const apiBase = 'https://pay.zapupi.com/api';

  return {
    enabled,
    configured,
    ready: enabled && configured && webhookReady && productionModeReady &&
      publicBaseUrlReady && webhookIngressReady && liveCashierReady,
    zapKey,
    cashierId,
    env: mode,
    publicBaseUrlReady,
    webhookIngressReady,
    liveCashierReady,
    webhookReady,
    productionModeReady,
    acceptTestWebhooks: env !== 'production' && env !== 'cashier' && env !== 'zappay',
    baseUrl: apiBase,
    createOrderUrl: `${apiBase}/create-order`,
    orderStatusUrl: `${apiBase}/order-status`,
    successUrl: 'https://zapupi.com/payment?s=s',
    failedUrl: 'https://zapupi.com/payment?s=f',
    timeoutUrl: 'https://zapupi.com/payment?s=t',
    minAmount,
    maxAmount,
    allowedTopupAmounts,
    currency: 'INR',
    orderExpiryMinutes: Math.min(Math.max(parseInt(process.env.ZAPUPI_ORDER_EXPIRY_MINUTES || '20', 10) || 20, 5), 60),
  };
}

function assertValidTopupAmount(amount) {
  const cfg = getZapUpiConfig();
  const raw = typeof amount === 'string' || typeof amount === 'number' ? String(amount) : '';
  const amountNum = /^\d+(?:\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    const err = new Error('Please enter a valid amount.');
    err.code = 'INVALID_AMOUNT';
    err.status = 400;
    throw err;
  }
  if (amountNum < cfg.minAmount || amountNum > cfg.maxAmount) {
    const err = new Error(`Enter an amount between ₹${cfg.minAmount} and ₹${cfg.maxAmount}.`);
    err.code = 'INVALID_AMOUNT';
    err.status = 400;
    throw err;
  }
  if (cfg.allowedTopupAmounts.length && !cfg.allowedTopupAmounts.includes(amountNum)) {
    const err = new Error(
      `Allowed top-up amounts: ₹${cfg.allowedTopupAmounts.join(', ₹')}`
    );
    err.code = 'INVALID_AMOUNT';
    err.status = 400;
    throw err;
  }
  return amountNum;
}

function assertZapUpiReady() {
  const cfg = getZapUpiConfig();
  if (!cfg.enabled) {
    const err = new Error('ZapUPI payments are not enabled. Set ZAPUPI_ENABLED=true in backend/.env');
    err.code = 'ZAPUPI_DISABLED';
    err.status = 503;
    throw err;
  }
  if (!cfg.ready) {
    const err = new Error('ZapUPI configuration is incomplete.');
    err.code = 'ZAPUPI_NOT_CONFIGURED';
    err.status = 503;
    throw err;
  }
  return cfg;
}

module.exports = {
  getZapUpiConfig,
  assertZapUpiReady,
  assertValidTopupAmount,
  normalizeInrAmount,
};
