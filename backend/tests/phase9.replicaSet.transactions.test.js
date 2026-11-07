/**
 * Phase 9 — replica-set integration tests.
 * SKIPPED automatically when Mongo topology is standalone (default local/test).
 *
 * To run for real:
 *   1) Start an isolated replica set (example):
 *        mongod --replSet rs0 --port 27018 --dbpath /data/rs0 --bind_ip 127.0.0.1
 *        mongosh --port 27018 --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27018'}]})"
 *   2) MONGODB_TEST_URI=mongodb://127.0.0.1:27018/sk-win-rs-test?replicaSet=rs0 npm test -- --test-name-pattern="replica-set"
 *
 * Never points at production. Never auto-migrates Mongo.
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
  supportsMultiDocTransactions,
  resetTxnSupportCache,
  runInTransactionIfSupported,
} = require('../services/mongoTxn');
const { joinSoloWithWallet } = require('../services/walletJoinService');
const User = require('../models/User');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');

describe('Phase 9 — replica-set transactions (optional)', () => {
  let rsAvailable = false;

  before(async () => {
    await connectTestDb();
    resetTxnSupportCache();
    rsAvailable = await supportsMultiDocTransactions({ force: true });
    if (!rsAvailable) {
      console.log(
        'SKIP replica-set suite: standalone Mongo detected. Provide isolated RS via MONGODB_TEST_URI to enable.'
      );
    }
  });

  beforeEach(async () => {
    if (!rsAvailable) return;
    await resetTestDb();
    resetTxnSupportCache();
    process.env.PAYMENT_ENABLED = 'true';
  });

  after(async () => {
    process.env.PAYMENT_ENABLED = 'false';
    await disconnectTestDb();
  });

  it('reports whether replica-set transactions are available', async () => {
    const supported = await supportsMultiDocTransactions({ force: true });
    assert.equal(typeof supported, 'boolean');
    if (!supported) {
      assert.equal(rsAvailable, false);
    }
  });

  it('join uses multi-doc transaction when replica set available', async (t) => {
    if (!rsAvailable) {
      t.skip('Requires isolated Mongo replica set');
      return;
    }
    const { user } = await createUser({ balance: 500, username: 'p9_rs_join' });
    const { tournament } = await createUpcomingTournament({ entryFee: 100, maxParticipants: 8 });
    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, true);
    assert.equal(result.usedTransaction, true);
    assert.equal((await User.findById(user._id)).wallet.balance, 400);
    assert.equal(
      await TournamentParticipant.countDocuments({
        tournamentId: tournament._id,
        userId: user._id,
      }),
      1
    );
  });

  it('transaction rollback leaves wallet unchanged on forced failure', async (t) => {
    if (!rsAvailable) {
      t.skip('Requires isolated Mongo replica set');
      return;
    }
    const { user } = await createUser({ balance: 300, username: 'p9_rs_rb' });
    const before = (await User.findById(user._id)).wallet.balance;
    let threw = false;
    try {
      await runInTransactionIfSupported(
        async (session) => {
          await User.findByIdAndUpdate(
            user._id,
            { $inc: { 'wallet.balance': -50 } },
            { session }
          );
          throw new Error('forced_rollback');
        },
        { requireTransaction: true }
      );
    } catch (e) {
      threw = /forced_rollback/.test(String(e.message));
    }
    assert.equal(threw, true);
    assert.equal((await User.findById(user._id)).wallet.balance, before);
    assert.equal(
      await WalletTransaction.countDocuments({ userId: user._id }),
      0
    );
  });
});
