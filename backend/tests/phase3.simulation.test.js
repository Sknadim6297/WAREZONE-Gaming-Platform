const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUsers,
  createUpcomingTournament,
} = require('./helpers');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const {
  joinSoloWithWallet,
  claimSlotAtomic,
  reserveJoinSeat,
} = require('../services/walletJoinService');

describe('Phase 3 — 20-user simulation & edge cases', () => {
  let app;

  before(async () => {
    await connectTestDb();
    const tournamentRoutes = require('../routes/tournaments');
    app = express();
    app.use(express.json());
    app.use('/api/tournaments', tournamentRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('20 concurrent joins: exactly capacity accepted, wallets consistent', async () => {
    const capacity = 8;
    const users = await createUsers(20, { balance: 500, prefix: 'u20' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: capacity,
      entryFee: 100,
    });

    const results = await Promise.all(
      users.map((u) =>
        joinSoloWithWallet({ tournamentId: tournament._id, userId: u.user._id })
      )
    );

    const ok = results.filter((r) => r.ok);
    const fail = results.filter((r) => !r.ok);
    assert.equal(ok.length, capacity);
    assert.equal(fail.length, 20 - capacity);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      capacity
    );

    const refreshedTournament = await Tournament.findById(tournament._id);
    assert.equal(refreshedTournament.currentParticipants, capacity);

    let charged = 0;
    for (const u of users) {
      const bal = (await User.findById(u.user._id)).wallet.balance;
      if (bal === 400) charged += 1;
      else assert.equal(bal, 500);
    }
    assert.equal(charged, capacity);
  });

  it('duplicate / retry join does not double-charge', async () => {
    const { user } = await createUser({ balance: 500, username: 'retry_user_1' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    const first = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(first.ok, true);

    const retries = await Promise.all(
      Array.from({ length: 5 }, () =>
        joinSoloWithWallet({ tournamentId: tournament._id, userId: user._id })
      )
    );
    assert.ok(retries.every((r) => !r.ok));
    assert.equal((await User.findById(user._id)).wallet.balance, 400);
    assert.equal(
      await TournamentParticipant.countDocuments({
        tournamentId: tournament._id,
        userId: user._id,
      }),
      1
    );
  });

  it('insufficient balance never creates participant', async () => {
    const users = await createUsers(5, { balance: 20, prefix: 'poor' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });
    const results = await Promise.all(
      users.map((u) =>
        joinSoloWithWallet({ tournamentId: tournament._id, userId: u.user._id })
      )
    );
    assert.ok(results.every((r) => !r.ok));
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      0
    );
  });

  it('cancelled tournament rejects joins', async () => {
    const { user } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      status: 'cancelled',
      lifecycleStatus: 'cancelled',
      maxParticipants: 10,
      entryFee: 50,
    });
    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, false);
    assert.equal((await User.findById(user._id)).wallet.balance, 500);
  });

  it('ongoing / locked registration deadline rejects joins', async () => {
    const { user } = await createUser({ balance: 500, username: 'late_joiner' });
    const { tournament } = await createUpcomingTournament({
      status: 'ongoing',
      lifecycleStatus: 'ongoing',
      maxParticipants: 10,
      entryFee: 50,
    });
    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, false);
  });

  it('concurrent slot booking: only one winner per seat', async () => {
    const users = await createUsers(10, { balance: 500, prefix: 'slot' });
    const { tournament } = await createUpcomingTournament({ maxParticipants: 10 });

    const claims = await Promise.all(
      users.map((u) =>
        claimSlotAtomic(tournament._id, 3, {
          userId: u.user._id,
          gamingUsername: `Gamer${u.user.username}`,
          gamingUID: `UID${u.user._id.toString().slice(-6)}`,
        })
      )
    );
    assert.equal(claims.filter(Boolean).length, 1);
    const refreshed = await Tournament.findById(tournament._id);
    assert.equal(refreshed.slots.find((s) => s.slotNumber === 3).isBooked, true);
  });

  it('orphan seat after crashed reserve is healed by reconcile', async () => {
    const users = await createUsers(2, { balance: 500, prefix: 'orphan' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 1,
      entryFee: 100,
    });

    // Simulate crash: seat reserved, no participant written.
    await reserveJoinSeat(tournament._id, 1, users[0].user._id);
    assert.equal((await Tournament.findById(tournament._id)).currentParticipants, 1);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      0
    );

    const healed = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: users[1].user._id,
    });
    assert.equal(healed.ok, true);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      1
    );
  });

  it('HTTP join path mirrors service integrity under load', async () => {
    const capacity = 5;
    const users = await createUsers(12, { balance: 500, prefix: 'http' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: capacity,
      entryFee: 50,
    });

    const responses = await Promise.all(
      users.map((u) =>
        request(app)
          .post(`/api/tournaments/${tournament._id}/join`)
          .set('Authorization', `Bearer ${u.token}`)
      )
    );

    const success = responses.filter((r) => r.status === 200);
    assert.equal(success.length, capacity);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      capacity
    );
  });
});
