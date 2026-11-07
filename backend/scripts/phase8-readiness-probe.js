/**
 * Phase 8 — local readiness probe (no deploy, no real payments, no Mongo migration).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { getZapUpiConfig } = require('../config/zapupi');
const { supportsMultiDocTransactions } = require('../services/mongoTxn');

function allowDemoWalletCredit() {
  try {
    // Prefer the same helper the app uses when present
    // eslint-disable-next-line global-require
    const mod = require('../services/walletCreditService');
    if (typeof mod.allowDemoWalletCredit === 'function') {
      return { via: 'walletCreditService', value: mod.allowDemoWalletCredit() };
    }
  } catch (_) {
    /* ignore */
  }
  const raw =
    process.env.ALLOW_DEMO_WALLET_CREDIT ||
    process.env.ALLOW_DEMO_WALLET ||
    process.env.DEMO_WALLET_CREDIT;
  return {
    via: 'env',
    value: String(raw || '').toLowerCase() === 'true' || String(raw || '') === '1',
    nodeEnv: process.env.NODE_ENV || null,
  };
}

(async () => {
  const cfg = getZapUpiConfig();
  console.log(
    'ZAPUPI',
    JSON.stringify({
      enabled: cfg.enabled,
      configured: cfg.configured,
      ready: cfg.ready,
      env: cfg.env,
      acceptTestWebhooks: cfg.acceptTestWebhooks,
      keyPresent: Boolean(cfg.zapKey),
      minAmount: cfg.minAmount,
      maxAmount: cfg.maxAmount,
    })
  );
  console.log(
    'PAYMENTS',
    JSON.stringify({
      PAYMENTS_ENABLED: process.env.PAYMENTS_ENABLED || null,
      demo: allowDemoWalletCredit(),
    })
  );

  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');
  let hello = {};
  try {
    hello = await mongoose.connection.db.admin().command({ hello: 1 });
  } catch (_) {
    try {
      hello = await mongoose.connection.db.admin().command({ isMaster: 1 });
    } catch (e) {
      hello = { err: String(e.message) };
    }
  }
  console.log(
    'MONGO_TOPOLOGY',
    JSON.stringify({
      setName: hello.setName || null,
      isReplicaSet: Boolean(hello.setName),
      msg: hello.msg || null,
      me: hello.me || null,
    })
  );
  console.log('MULTI_DOC_TXN', await supportsMultiDocTransactions({ force: true }));

  const cols = [
    'users',
    'tournaments',
    'wallettransactions',
    'participants',
    'winnerpayouts',
    'paymentorders',
  ];
  for (const c of cols) {
    try {
      const idx = await mongoose.connection.collection(c).indexes();
      console.log(
        'IDX',
        c,
        idx.map((i) => `${Object.keys(i.key).join('+')}${i.unique ? '(u)' : ''}`).join(' | ')
      );
    } catch (e) {
      console.log('IDX', c, 'missing');
    }
  }

  await mongoose.disconnect();
  console.log('PHASE8_PROBE_OK');
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
