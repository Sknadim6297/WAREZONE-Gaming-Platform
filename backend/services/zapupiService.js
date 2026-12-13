const { assertZapUpiReady, getZapUpiConfig } = require('../config/zapupi');

function createdLogSafe(orderId) {
  return String(orderId || '').slice(0, 24);
}

async function zapupiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(6500),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error('ZapUPI request failed');
    err.status = res.status >= 400 && res.status < 500 ? res.status : 502;
    err.code = classifyZapUpiError(data.message || data.error);
    throw err;
  }
  return data;
}

function sanitizeZapPayload(data) {
  if (!data || typeof data !== 'object') return data;
  const { zap_key, zapKey, ZAPUPI_KEY, ...rest } = data;
  return rest;
}

function amountString(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return String(amount || '');
  return n.toFixed(n % 1 === 0 ? 0 : 2);
}

/** Map known ZapUPI gateway messages to stable error codes. */
function classifyZapUpiError(message) {
  const m = String(message || '').toLowerCase();
  if (/no active cashier|cashier with upi|upi.*(not|missing)|activate.*cashier/i.test(m)) {
    return 'ZAPUPI_NO_CASHIER';
  }
  if (/invalid.*(key|token|secret)|unauthorized|authentication/i.test(m)) {
    return 'ZAPUPI_AUTH_FAILED';
  }
  if (/kyc|not verified|under review|account.*(pending|inactive|blocked)/i.test(m)) {
    return 'ZAPUPI_ACCOUNT_PENDING';
  }
  return 'ZAPUPI_API_ERROR';
}

/**
 * POST https://pay.zapupi.com/api/create-order
 * zap_key stays on the server.
 */
async function createOrder({
  orderId,
  amount,
  customerMobile,
  remark,
  webhookUrl,
}) {
  const cfg = assertZapUpiReady();
  const payload = {
    zap_key: cfg.zapKey,
    order_id: orderId,
    amount: amountString(amount),
    success_url: cfg.successUrl,
    failed_url: cfg.failedUrl,
    timeout_url: cfg.timeoutUrl,
  };
  // Assign active UPI cashier from ZapUPI panel (required when account has multiple/none default).
  if (cfg.cashierId) payload.cashier_id = cfg.cashierId;
  if (customerMobile) payload.customer_mobile = String(customerMobile).replace(/\D/g, '').slice(-10);
  if (remark) payload.remark = String(remark);
  if (webhookUrl) payload.webhook_url = webhookUrl;

  const data = await zapupiPost(cfg.createOrderUrl, payload);
  const status = String(data.status || data.result || '').toLowerCase();
  const paymentUrl =
    data.payment_url ||
    data.paymentUrl ||
    data.data?.payment_url ||
    data.data?.paymentUrl ||
    data.url;
  const failed =
    status &&
    !['success', 'ok', 'true', '1', 'pending', 'created'].includes(status) &&
    status !== 'pay';
  if (failed) {
    const msg = data.message || data.error || 'ZapUPI create-order failed';
    const err = new Error(msg);
    err.status = 502;
    err.code = classifyZapUpiError(msg);
    throw err;
  }
  if (!paymentUrl) {
    const msg = data.message || 'ZapUPI did not return a payment_url';
    const err = new Error(msg);
    err.status = 502;
    err.code = classifyZapUpiError(msg);
    throw err;
  }
  const returnedId = data.data?.order_id ?? data.order_id;
  let url;
  try { url = new URL(paymentUrl); } catch (_) { /* invalid provider response */ }
  if ((returnedId != null && String(returnedId) !== orderId) ||
      url?.origin !== 'https://pay.zapupi.com' || url.username || url.password) {
    throw Object.assign(new Error('Unexpected ZapUPI order response'), { code: 'ZAPUPI_API_ERROR', status: 502 });
  }
  return {
    paymentUrl,
    orderId,
    raw: { status: data.status, order_id: orderId },
  };
}

/**
 * POST https://pay.zapupi.com/api/order-status
 *
 * Note: ZapUPI test/sandbox often fires a Success webhook but later returns
 * { status: "error", message: "Order not found" } from this endpoint.
 * Callers must treat that as "status unavailable", not as a payment failure.
 */
async function getOrderStatus(orderId) {
  const cfg = assertZapUpiReady();
  const data = await zapupiPost(cfg.orderStatusUrl, {
    zap_key: cfg.zapKey,
    order_id: orderId,
  });

  const topStatus = String(data.status || '').toLowerCase();
  if (topStatus === 'error' || topStatus === 'failed') {
    const msg = String(data.message || data.error || '');
    const notFound = /not\s*found/i.test(msg);
    console.warn('[ZapUPI] order-status unavailable', {
      orderId: createdLogSafe(orderId),
      notFound,
    });
    return {
      ok: false,
      notFound,
      unavailable: true,
      orderId,
      status: '',
      amount: undefined,
      payAmount: undefined,
      txnId: '',
      utr: '',
      environment: '',
      raw: sanitizeZapPayload(data),
      message: msg,
    };
  }

  const inner = data.data && typeof data.data === 'object' ? data.data : data;
  const paymentStatus = inner.status || data.order_status || '';
  return {
    ok: topStatus === 'success' || Boolean(paymentStatus),
    notFound: false,
    unavailable: false,
    orderId: inner.order_id,
    currency: inner.currency,
    status: paymentStatus,
    amount: inner.amount,
    payAmount: inner.pay_amount ?? inner.payAmount,
    txnId: inner.txn_id || inner.txnId || '',
    utr: inner.utr || '',
    environment: inner.environment || '',
    raw: { status: paymentStatus, order_id: inner.order_id, environment: inner.environment },
  };
}

/** Build a remote-status object from a stored ZapUPI webhook body. */
function remoteFromWebhookPayload(payload, orderId) {
  if (!payload || typeof payload !== 'object') return null;
  const status = payload.status || payload.order_status || '';
  if (!status) return null;
  return {
    ok: true,
    notFound: false,
    unavailable: false,
    fromWebhookFallback: true,
    orderId: payload.order_id || payload.orderId || orderId,
    status,
    amount: payload.amount,
    payAmount: payload.pay_amount ?? payload.payAmount ?? payload.amount,
    txnId: payload.txn_id || payload.txnId || '',
    utr: payload.utr || '',
    environment: payload.environment || '',
    raw: sanitizeZapPayload(payload),
  };
}

function mapZapStatusToLocal(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'success' || s === 'paid' || s === 'completed') return 'SUCCESS';
  if (s === 'failed' || s === 'failure' || s === 'fail') return 'FAILED';
  if (s === 'timeout' || s === 'expired') return 'EXPIRED';
  if (s === 'cancelled' || s === 'canceled') return 'CANCELLED';
  if (s === 'pending' || s === 'created' || s === 'initiated') return 'PENDING';
  return 'PENDING';
}

function isSuccessStatus(status) {
  return mapZapStatusToLocal(status) === 'SUCCESS';
}

function isTestEnvironment(environment, txnId) {
  const e = String(environment || '').toLowerCase();
  const t = String(txnId || '');
  return e === 'test' || t.startsWith('DUMMY');
}

module.exports = {
  createOrder,
  getOrderStatus,
  remoteFromWebhookPayload,
  mapZapStatusToLocal,
  isSuccessStatus,
  isTestEnvironment,
  getZapUpiConfig,
};
