/**
 * Phase 9 — ZapUPI webhooks are untrusted; settlement needs authenticated order-status.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
} = require('./helpers');
const PaymentOrder = require('../models/PaymentOrder');
const User = require('../models/User');
const zapupi = require('../services/zapupiService');
const { creditWalletForPaymentOrder } = require('../services/walletCreditService');
const { TRANSACTIONS_REQUIRED_CODE } = require('../services/mongoTxn');
const { resetTxnSupportCache } = require('../services/mongoTxn');

describe('Phase 9 — ZapUPI webhook is not authority for credit', () => {
  before(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDb();
    resetTxnSupportCache();
    process.env.PAYMENT_ENABLED = 'true';
  });

  after(async () => {
    process.env.PAYMENT_ENABLED = 'false';
    await disconnectTestDb();
  });

  it('remoteFromWebhookPayload marks fromWebhookFallback (untrusted)', () => {
    const remote = zapupi.remoteFromWebhookPayload(
      { order_id: 'O1', status: 'Success', amount: '100' },
      'O1'
    );
    assert.equal(remote.fromWebhookFallback, true);
    assert.equal(zapupi.isSuccessStatus(remote.status), true);
  });

  it('storing a forged Success webhook does not credit the wallet', async () => {
    const { user } = await createUser({ balance: 50, username: 'p9_wh_forge' });
    const orderId = `P9WH_${Date.now()}`;
    const order = await PaymentOrder.create({
      userId: user._id,
      orderId,
      amount: 100,
      purpose: 'wallet_topup',
      status: 'PENDING',
      paymentMethod: 'zapupi',
      walletCredited: false,
      lastWebhookPayload: {
        order_id: orderId,
        status: 'Success',
        amount: '9999',
        txn_id: 'FAKE',
      },
    });

    const fromWh = zapupi.remoteFromWebhookPayload(order.lastWebhookPayload, order.orderId);
    assert.ok(fromWh.fromWebhookFallback);
    assert.notEqual(Number(fromWh.amount), Number(order.amount));

    // Even if status were SUCCESS locally, real-money credit fails closed without RS txns
    order.status = 'SUCCESS';
    await order.save();
    const credit = await creditWalletForPaymentOrder(order, { source: 'webhook_forge' });
    assert.equal(credit.credited, false);
    assert.equal(credit.reason, TRANSACTIONS_REQUIRED_CODE);
    assert.equal((await User.findById(user._id)).wallet.balance, 50);
    assert.equal((await PaymentOrder.findById(order._id)).walletCredited, false);
  });
});
