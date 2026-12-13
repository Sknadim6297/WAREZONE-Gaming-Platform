const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const User = require('../models/User');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');
const PaymentOrder = require('../models/PaymentOrder');
const {
  joinSoloWithWallet,
  entryLedgerKey,
} = require('../services/walletJoinService');
const {
  supportsMultiDocTransactions,
  resetTxnSupportCache,
} = require('../services/mongoTxn');
const { creditWalletForPaymentOrder } = require('../services/walletCreditService');

describe('Phase 4 — wallet safety & payment idempotency', () => {
  before(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDb();
    resetTxnSupportCache();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('reports multi-doc transactions unavailable on standalone Mongo', async () => {
    const supported = await supportsMultiDocTransactions({ force: true });
    assert.equal(supported, false);
  });

  it('join writes idempotent ENTRY ledger and survives retries', async () => {
    const { user } = await createUser({ balance: 500, username: 'ledger_user' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    const first = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(first.ok, true);
    assert.equal(first.usedTransaction, false);

    const key = entryLedgerKey(tournament._id, user._id);
    const ledger = await WalletTransaction.findOne({ transactionId: key });
    assert.ok(ledger);
    assert.equal(ledger.status, 'completed');
    assert.equal(ledger.balanceApplied, true);

    const retry = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(retry.ok, false);
    assert.equal(retry.code, 'ALREADY_JOINED');
    assert.equal((await User.findById(user._id)).wallet.balance, 400);
    assert.equal(
      await WalletTransaction.countDocuments({
        transactionId: key,
        type: 'tournament_entry',
      }),
      1
    );
  });

  it('concurrent joins from same user charge at most once', async () => {
    const { user } = await createUser({ balance: 500, username: 'same_user_conc' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        joinSoloWithWallet({ tournamentId: tournament._id, userId: user._id })
      )
    );

    const ok = results.filter((r) => r.ok);
    assert.equal(ok.length, 1);
    assert.equal((await User.findById(user._id)).wallet.balance, 400);
    assert.equal(
      await TournamentParticipant.countDocuments({
        tournamentId: tournament._id,
        userId: user._id,
      }),
      1
    );
  });

  it('verified ZapUPI credit requires a replica set even in demo mode', async () => {
    const { user } = await createUser({ balance: 0, username: 'zap_user' });
    const order = await PaymentOrder.create({
      orderId: 'STANDALONE_WALLET_FIXTURE', userId: user._id, amount: 250,
      status: 'SUCCESS', providerVerifiedAt: new Date(), zapupiTxnId: 'STANDALONE_FIXTURE',
    });
    const disabled = await creditWalletForPaymentOrder(order);
    assert.equal(disabled.reason, 'PAYMENT_DISABLED');
    process.env.PAYMENT_ENABLED = 'true';
    try {
      const credit = await creditWalletForPaymentOrder(order);
      assert.equal(credit.reason, 'TRANSACTIONS_REQUIRED');
      assert.equal((await User.findById(user._id)).wallet.balance, 0);
      assert.equal(await WalletTransaction.countDocuments({ paymentOrderId: order._id }), 0);
    } finally {
      process.env.PAYMENT_ENABLED = 'false';
    }
  });
});
