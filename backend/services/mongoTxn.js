const mongoose = require('mongoose');
const { isPaymentEnabled } = require('../config/payments');

let cachedSupport = null;

const TRANSACTIONS_REQUIRED_CODE = 'TRANSACTIONS_REQUIRED';
const TRANSACTIONS_REQUIRED_MESSAGE =
  'Financial operations require MongoDB replica-set transactions. This deployment cannot process real-money wallet changes safely.';

/**
 * Probe whether this MongoDB topology supports multi-document transactions.
 * Standalone nodes do NOT. Replica sets / mongos do.
 * Never converts the deployment — detection only.
 */
async function supportsMultiDocTransactions({ force = false } = {}) {
  if (!force && cachedSupport !== null) return cachedSupport;

  if (mongoose.connection.readyState !== 1) {
    cachedSupport = false;
    return cachedSupport;
  }

  const probe = mongoose.connection.collection('_txn_capability_probe');
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await probe.insertOne({ t: Date.now() }, { session });
    await session.abortTransaction();
    cachedSupport = true;
  } catch (err) {
    try {
      await session.abortTransaction();
    } catch (_) {
      /* ignore */
    }
    cachedSupport = false;
  } finally {
    session.endSession();
    try {
      await probe.deleteMany({});
    } catch (_) {
      /* ignore */
    }
  }
  return cachedSupport;
}

function resetTxnSupportCache() {
  cachedSupport = null;
}

/** Real-money mode (PAYMENT_ENABLED) must not use compensating non-txn paths. */
function realMoneyRequiresTransactions() {
  return isPaymentEnabled();
}

/**
 * Fail closed for real-money financial ops when multi-doc transactions are unavailable.
 * Demo/testing (PAYMENT_ENABLED=false) is allowed to continue with compensating flows.
 */
async function assertTransactionsForRealMoney() {
  const required = realMoneyRequiresTransactions();
  const available = await supportsMultiDocTransactions();
  if (required && !available) {
    const err = new Error(TRANSACTIONS_REQUIRED_MESSAGE);
    err.code = TRANSACTIONS_REQUIRED_CODE;
    err.status = 503;
    throw err;
  }
  return { required, available };
}

/**
 * Run fn(session) inside a transaction when supported.
 * Returns { usedTransaction, result }.
 * If unsupported:
 *  - requireTransaction=true → throws TRANSACTIONS_REQUIRED
 *  - otherwise runs fn(null) without a session (demo/compensating path)
 */
async function runInTransactionIfSupported(fn, { requireTransaction = false } = {}) {
  const supported = await supportsMultiDocTransactions();
  if (!supported) {
    if (requireTransaction) {
      const err = new Error(TRANSACTIONS_REQUIRED_MESSAGE);
      err.code = TRANSACTIONS_REQUIRED_CODE;
      err.status = 503;
      throw err;
    }
    const result = await fn(null);
    return { usedTransaction: false, result };
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return { usedTransaction: true, result };
  } finally {
    session.endSession();
  }
}

module.exports = {
  supportsMultiDocTransactions,
  resetTxnSupportCache,
  realMoneyRequiresTransactions,
  assertTransactionsForRealMoney,
  runInTransactionIfSupported,
  TRANSACTIONS_REQUIRED_CODE,
  TRANSACTIONS_REQUIRED_MESSAGE,
};
