const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');
const WinnerPayout = require('../models/WinnerPayout');
const TournamentRefund = require('../models/TournamentRefund');
const { joinSoloWithWallet } = require('../services/walletJoinService');
const {
  ensurePayoutRecords,
  processPayoutCredit,
} = require('../services/winnerPayoutService');
const {
  cancelTournamentWithRefunds,
  refundParticipant,
} = require('../services/tournamentRefundService');

describe('Phase 3 — match lifecycle, prizes, refunds', () => {
  before(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('full lifecycle: join → publish results → payout once → duplicate payout blocked', async () => {
    const winner = await createUser({ balance: 500, username: 'winner_1' });
    const admin = await createUser({
      balance: 0,
      role: 'admin',
      username: 'admin_prize',
      email: 'admin_prize@t.local',
    });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
      prizePool: 500,
    });

    const joined = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: winner.user._id,
    });
    assert.equal(joined.ok, true);
    assert.equal((await User.findById(winner.user._id)).wallet.balance, 400);

    tournament.roomId = 'ROOM-77';
    tournament.roomPassword = 'PASS-77';
    tournament.showRoomCredentials = true;
    tournament.status = 'ongoing';
    tournament.lifecycleStatus = 'ongoing';
    await tournament.save();

    tournament.status = 'completed';
    tournament.lifecycleStatus = 'completed';
    tournament.resultsPublished = true;
    tournament.resultsPublishedAt = new Date();
    await tournament.save();

    const resultId = new mongoose.Types.ObjectId();
    const created = await ensurePayoutRecords([
      {
        tournamentId: tournament._id,
        userId: winner.user._id,
        resultId,
        resultModel: 'BattleRoyaleResult',
        matchType: 'solo',
        amount: 300,
        usernameSnapshot: winner.user.username,
        description: '1st place prize',
      },
    ]);
    assert.ok(created.length >= 1);
    const payoutId = created[0]._id;

    // Not due yet (10 min wait) unless forced
    const early = await processPayoutCredit(payoutId, { force: false });
    assert.equal(early.ok, false);
    assert.equal(early.code, 'NOT_DUE');

    const paid = await processPayoutCredit(payoutId, {
      force: true,
      tournamentName: tournament.name,
    });
    assert.equal(paid.ok, true);
    assert.equal((await User.findById(winner.user._id)).wallet.balance, 700);

    const dup = await processPayoutCredit(payoutId, { force: true });
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'ALREADY_PAID');
    assert.equal((await User.findById(winner.user._id)).wallet.balance, 700);

    const concurrent = await Promise.all([
      processPayoutCredit(payoutId, { force: true }),
      processPayoutCredit(payoutId, { force: true }),
    ]);
    assert.ok(concurrent.every((r) => r.ok === false && r.code === 'ALREADY_PAID'));
    assert.equal((await User.findById(winner.user._id)).wallet.balance, 700);

    const winTxns = await WalletTransaction.find({
      userId: winner.user._id,
      type: 'winning',
      tournamentId: tournament._id,
    });
    assert.equal(winTxns.length, 1);

    // admin unused but ensures role path exists for checklist
    assert.equal(admin.user.role, 'admin');
  });

  it('cancel after join refunds exactly once (duplicate refund skipped)', async () => {
    const player = await createUser({ balance: 500, username: 'refund_player' });
    const admin = await createUser({
      role: 'admin',
      username: 'admin_refund',
      email: 'admin_refund@t.local',
      balance: 0,
    });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    assert.equal(
      (
        await joinSoloWithWallet({
          tournamentId: tournament._id,
          userId: player.user._id,
        })
      ).ok,
      true
    );

    const first = await cancelTournamentWithRefunds(
      tournament._id,
      admin.user._id,
      'Test cancel'
    );
    assert.equal(first.completed, 1);
    assert.equal((await User.findById(player.user._id)).wallet.balance, 500);
    assert.equal(
      (await Tournament.findById(tournament._id)).status,
      'cancelled'
    );

    const second = await cancelTournamentWithRefunds(
      tournament._id,
      admin.user._id,
      'Retry cancel'
    );
    assert.equal(second.completed, 0);
    assert.ok(second.skipped >= 1);
    assert.equal((await User.findById(player.user._id)).wallet.balance, 500);

    const refunds = await TournamentRefund.find({
      tournamentId: tournament._id,
      userId: player.user._id,
    });
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].status, 'completed');

    const directDup = await refundParticipant({
      tournamentId: tournament._id,
      userId: player.user._id,
      amount: 100,
      adminId: admin.user._id,
      tournamentName: tournament.name,
    });
    assert.equal(directDup.skipped, true);
    assert.equal((await User.findById(player.user._id)).wallet.balance, 500);
  });

  it('cancel before anyone joins leaves wallets untouched', async () => {
    const admin = await createUser({
      role: 'admin',
      username: 'admin_empty',
      email: 'admin_empty@t.local',
    });
    const spectator = await createUser({
      balance: 500,
      username: 'spectator_1',
    });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    const result = await cancelTournamentWithRefunds(
      tournament._id,
      admin.user._id,
      'Empty cancel'
    );
    assert.equal(result.completed, 0);
    assert.equal((await User.findById(spectator.user._id)).wallet.balance, 500);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      0
    );
  });

  it('ensurePayoutRecords is idempotent for same result', async () => {
    const user = await createUser({ balance: 100, username: 'payout_idem' });
    const { tournament } = await createUpcomingTournament({ maxParticipants: 5 });
    const resultId = new mongoose.Types.ObjectId();
    const payload = {
      tournamentId: tournament._id,
      userId: user.user._id,
      resultId,
      resultModel: 'BattleRoyaleResult',
      matchType: 'solo',
      amount: 150,
    };

    await ensurePayoutRecords([payload]);
    await ensurePayoutRecords([payload]);
    assert.equal(
      await WinnerPayout.countDocuments({
        tournamentId: tournament._id,
        userId: user.user._id,
        resultId,
      }),
      1
    );
  });
});
