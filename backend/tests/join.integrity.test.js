const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const TournamentParticipant = require('../models/TournamentParticipant');
const User = require('../models/User');
const {
  joinSoloWithWallet,
  claimSlotAtomic,
  resolveJoinCapacity,
} = require('../services/walletJoinService');

describe('Tournament join integrity', () => {
  before(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('uses maxParticipants capacity (not maxPlayers)', async () => {
    const { tournament } = await createUpcomingTournament({ maxParticipants: 3 });
    assert.equal(resolveJoinCapacity(tournament), 3);
    assert.equal(tournament.maxPlayers, undefined);
  });

  it('deducts entry fee once and creates participant', async () => {
    const { user } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 100,
    });

    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, true);

    const refreshed = await User.findById(user._id);
    assert.equal(refreshed.wallet.balance, 400);

    const count = await TournamentParticipant.countDocuments({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(count, 1);
  });

  it('blocks duplicate join for same user', async () => {
    const { user } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 50,
    });

    const first = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(first.ok, true);

    const second = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(second.ok, false);
    assert.match(second.error, /already joined/i);

    const refreshed = await User.findById(user._id);
    assert.equal(refreshed.wallet.balance, 450);
  });

  it('blocks join when tournament is full', async () => {
    const a = await createUser({ balance: 500, username: 'user_a1', email: 'a1@t.local' });
    const b = await createUser({ balance: 500, username: 'user_b1', email: 'b1@t.local' });
    const c = await createUser({ balance: 500, username: 'user_c1', email: 'c1@t.local' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 2,
      entryFee: 100,
    });

    assert.equal(
      (await joinSoloWithWallet({ tournamentId: tournament._id, userId: a.user._id })).ok,
      true
    );
    assert.equal(
      (await joinSoloWithWallet({ tournamentId: tournament._id, userId: b.user._id })).ok,
      true
    );
    const third = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: c.user._id,
    });
    assert.equal(third.ok, false);
    assert.match(third.error, /full/i);

    const refreshed = await User.findById(c.user._id);
    assert.equal(refreshed.wallet.balance, 500);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      2
    );
  });

  it('blocks join with insufficient balance without creating participant', async () => {
    const { user } = await createUser({ balance: 10 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 5,
      entryFee: 100,
    });
    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, false);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      0
    );
    const refreshed = await User.findById(user._id);
    assert.equal(refreshed.wallet.balance, 10);
  });

  it('handles concurrent joins without overbooking', async () => {
    const users = [];
    for (let i = 0; i < 8; i += 1) {
      users.push(
        await createUser({
          balance: 500,
          username: `c_${i}`,
          email: `c_${i}@t.local`,
        })
      );
    }
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 3,
      entryFee: 100,
    });

    const results = await Promise.all(
      users.map((u) =>
        joinSoloWithWallet({ tournamentId: tournament._id, userId: u.user._id })
      )
    );

    const ok = results.filter((r) => r.ok);
    const fail = results.filter((r) => !r.ok);
    assert.equal(ok.length, 3);
    assert.equal(fail.length, 5);
    assert.equal(
      await TournamentParticipant.countDocuments({ tournamentId: tournament._id }),
      3
    );

    let charged = 0;
    for (const u of users) {
      const refreshed = await User.findById(u.user._id);
      if (refreshed.wallet.balance === 400) charged += 1;
      else assert.equal(refreshed.wallet.balance, 500);
    }
    assert.equal(charged, 3);
  });

  it('prevents concurrent double-book of the same slot', async () => {
    const u1 = await createUser({ balance: 500, username: 'slot_u1', email: 's1@t.local' });
    const u2 = await createUser({ balance: 500, username: 'slot_u2', email: 's2@t.local' });
    const { tournament } = await createUpcomingTournament({ maxParticipants: 4 });

    const [a, b] = await Promise.all([
      claimSlotAtomic(tournament._id, 1, {
        userId: u1.user._id,
        gamingUsername: 'PlayerOne',
        gamingUID: 'UID111',
      }),
      claimSlotAtomic(tournament._id, 1, {
        userId: u2.user._id,
        gamingUsername: 'PlayerTwo',
        gamingUID: 'UID222',
      }),
    ]);

    const wins = [a, b].filter(Boolean);
    assert.equal(wins.length, 1);

    const refreshed = await require('../models/Tournament').findById(tournament._id);
    const slot1 = refreshed.slots.find((s) => s.slotNumber === 1);
    assert.equal(slot1.isBooked, true);
  });
});
