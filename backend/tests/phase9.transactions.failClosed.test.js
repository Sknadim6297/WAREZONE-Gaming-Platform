/**
 * Phase 9 — real-money financial ops fail closed without multi-doc transactions.
 * Runs on standalone Mongo (default test URI). Replica-set path is covered separately.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const {
  joinSoloWithWallet,
} = require('../services/walletJoinService');
const {
  supportsMultiDocTransactions,
  resetTxnSupportCache,
  TRANSACTIONS_REQUIRED_CODE,
} = require('../services/mongoTxn');
const { creditWalletForPaymentOrder } = require('../services/walletCreditService');
const { processPayoutCredit } = require('../services/winnerPayoutService');
const { cancelTournamentWithRefunds } = require('../services/tournamentRefundService');
const PaymentOrder = require('../models/PaymentOrder');
const WinnerPayout = require('../models/WinnerPayout');
const User = require('../models/User');

describe('Phase 9 — fail closed without Mongo transactions (real money)', () => {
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

  it('detects standalone has no multi-doc transactions', async () => {
    const supported = await supportsMultiDocTransactions({ force: true });
    assert.equal(supported, false);
  });

  it('solo join returns TRANSACTIONS_REQUIRED when payments enabled on standalone', async () => {
    const { user } = await createUser({ balance: 500, username: 'p9_join_fail' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 50,
    });

    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, TRANSACTIONS_REQUIRED_CODE);
    assert.equal((await User.findById(user._id)).wallet.balance, 500);
  });

  it('demo join still works when PAYMENT_ENABLED=false on standalone', async () => {
    process.env.PAYMENT_ENABLED = 'false';
    resetTxnSupportCache();
    const { user } = await createUser({ balance: 500, username: 'p9_demo_join' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 50,
    });
    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, true);
    assert.equal(result.usedTransaction, false);
    assert.equal((await User.findById(user._id)).wallet.balance, 450);
  });

  it('ZapUPI credit refuses without transactions in real-money mode', async () => {
    const { user } = await createUser({ balance: 100, username: 'p9_zap_fail' });
    const order = await PaymentOrder.create({
      userId: user._id,
      orderId: `P9ZAP_${Date.now()}`,
      amount: 200,
      purpose: 'wallet_topup',
      status: 'SUCCESS',
      paymentMethod: 'zapupi',
      walletCredited: false,
    });
    const credit = await creditWalletForPaymentOrder(order, { source: 'test' });
    assert.equal(credit.credited, false);
    assert.equal(credit.reason, TRANSACTIONS_REQUIRED_CODE);
    assert.equal((await User.findById(user._id)).wallet.balance, 100);
  });

  it('payout credit refuses without transactions in real-money mode', async () => {
    const { user } = await createUser({ balance: 100, username: 'p9_pay_fail' });
    const { tournament } = await createUpcomingTournament({ entryFee: 10 });
    const payout = await WinnerPayout.create({
      tournamentId: tournament._id,
      userId: user._id,
      resultId: tournament._id,
      resultModel: 'BattleRoyaleResult',
      matchType: 'solo',
      amount: 50,
      status: 'PENDING',
      scheduledPayoutAt: new Date(Date.now() - 1000),
      description: 'P9 test payout',
    });
    const paid = await processPayoutCredit(payout._id, { force: true });
    assert.equal(paid.ok, false);
    assert.equal(paid.code, TRANSACTIONS_REQUIRED_CODE);
    assert.equal((await User.findById(user._id)).wallet.balance, 100);
  });

  it('cancel/refund refuses without transactions in real-money mode', async () => {
    process.env.PAYMENT_ENABLED = 'false';
    resetTxnSupportCache();
    const { user } = await createUser({ balance: 500, username: 'p9_ref_setup' });
    const { tournament } = await createUpcomingTournament({ entryFee: 25 });
    const joined = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(joined.ok, true);
    assert.equal((await User.findById(user._id)).wallet.balance, 475);

    process.env.PAYMENT_ENABLED = 'true';
    resetTxnSupportCache();
    let threw = null;
    try {
      await cancelTournamentWithRefunds(tournament._id, user._id, 'P9 test');
    } catch (e) {
      threw = e;
    }
    assert.ok(threw);
    assert.equal(threw.code, TRANSACTIONS_REQUIRED_CODE);
    assert.equal((await User.findById(user._id)).wallet.balance, 475);
  });
});
