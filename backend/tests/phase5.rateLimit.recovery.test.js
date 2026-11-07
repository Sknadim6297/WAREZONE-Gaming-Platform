const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const {
  connectTestDb,
  disconnectTestDb,
  resetTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const {
  createRateLimiter,
  resetAllRateLimiters,
  authLoginLimiter,
  tournamentJoinLimiter,
} = require('../middleware/rateLimit');
const {
  joinSoloWithWallet,
  recoverPendingEntryLedger,
  ensureEntryLedger,
  reserveJoinSeat,
  reconcileTournamentCapacity,
  entryLedgerKey,
} = require('../services/walletJoinService');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');
const Tournament = require('../models/Tournament');
const User = require('../models/User');
const authRoutes = require('../routes/auth');
const tournamentRoutes = require('../routes/tournaments');
const { authMiddleware } = require('../middleware/auth');

describe('Phase 5 — rate limiting & financial recovery', () => {
  let app;

  before(async () => {
    await connectTestDb();
    app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/tournaments', tournamentRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
    resetAllRateLimiters();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('rate limiter returns 429 after max requests for same key', async () => {
    const limiter = createRateLimiter({
      name: 'test-burst',
      windowMs: 60_000,
      max: 3,
      keyFn: (req) => String(req.body?.email || ''),
    });
    const mini = express();
    mini.use(express.json());
    mini.post('/ping', limiter, (req, res) => res.json({ ok: true }));

    for (let i = 0; i < 3; i++) {
      const res = await request(mini).post('/ping').send({ email: 'a@test.local' });
      assert.equal(res.status, 200);
    }
    const blocked = await request(mini).post('/ping').send({ email: 'a@test.local' });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'RATE_LIMITED');

    // Different identity is not blocked
    const other = await request(mini).post('/ping').send({ email: 'b@test.local' });
    assert.equal(other.status, 200);
  });

  it('login endpoint rate limit allows legitimate attempts then blocks flood', async () => {
    process.env.RATE_AUTH_LOGIN_MAX = '5';
    // Recreate limiter behavior via direct middleware already bound — use createRateLimiter twin
    const limiter = createRateLimiter({
      name: 'auth-login-test',
      windowMs: 60_000,
      max: 5,
      keyFn: (req) => String(req.body?.email || ''),
    });
    const mini = express();
    mini.use(express.json());
    mini.post('/api/auth/login', limiter, (req, res) =>
      res.status(401).json({ error: 'Invalid credentials' })
    );

    for (let i = 0; i < 5; i++) {
      const res = await request(mini)
        .post('/api/auth/login')
        .send({ email: 'flood@test.local', password: 'x' });
      assert.equal(res.status, 401);
    }
    const limited = await request(mini)
      .post('/api/auth/login')
      .send({ email: 'flood@test.local', password: 'x' });
    assert.equal(limited.status, 429);
  });

  it('join limiter permits concurrent different users within budget', async () => {
    const { user: u1, token: t1 } = await createUser({ balance: 500, username: 'rl_u1' });
    const { user: u2, token: t2 } = await createUser({ balance: 500, username: 'rl_u2' });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 10,
      status: 'upcoming',
    });

    const [a, b] = await Promise.all([
      request(app)
        .post(`/api/tournaments/${tournament._id}/join`)
        .set('Authorization', `Bearer ${t1}`),
      request(app)
        .post(`/api/tournaments/${tournament._id}/join`)
        .set('Authorization', `Bearer ${t2}`),
    ]);

    assert.equal(a.status, 200, a.body?.error);
    assert.equal(b.status, 200, b.body?.error);
    assert.ok(u1 && u2);
  });

  it('recoverPendingEntryLedger debits once when seat+participant exist without applied ledger', async () => {
    const { user } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 5,
      entryFee: 50,
      status: 'upcoming',
    });

    await ensureEntryLedger({
      tournamentId: tournament._id,
      userId: user._id,
      amount: 50,
      description: 'pending crash sim',
    });
    await reserveJoinSeat(tournament._id, 5, user._id);
    await TournamentParticipant.create({
      tournamentId: tournament._id,
      userId: user._id,
      status: 'joined',
    });

    const first = await recoverPendingEntryLedger({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(first.recovered, true);

    const after = await User.findById(user._id);
    assert.equal(after.wallet.balance, 450);

    const ledger = await WalletTransaction.findOne({
      transactionId: entryLedgerKey(tournament._id, user._id),
    });
    assert.equal(ledger.balanceApplied, true);
    assert.equal(ledger.status, 'completed');

    const second = await recoverPendingEntryLedger({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(second.recovered, false);
    assert.equal(second.reason, 'ALREADY_COMPLETE');

    const finalUser = await User.findById(user._id);
    assert.equal(finalUser.wallet.balance, 450);
  });

  it('orphan seat reconcile restores capacity from participants', async () => {
    const { user } = await createUser({ balance: 200 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 4,
      entryFee: 10,
      status: 'upcoming',
    });

    // Fake orphan: counter bumped without participant
    await Tournament.findByIdAndUpdate(tournament._id, {
      $set: { currentParticipants: 2, registeredPlayers: [user._id] },
    });

    const healed = await reconcileTournamentCapacity(tournament._id);
    assert.equal(healed.currentParticipants, 0);
    assert.equal(healed.registeredPlayers.length, 0);
  });

  it('join after simulated mid-flight seat uses recovery without double charge', async () => {
    const { user } = await createUser({ balance: 300 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 3,
      entryFee: 40,
      status: 'upcoming',
    });

    await ensureEntryLedger({
      tournamentId: tournament._id,
      userId: user._id,
      amount: 40,
      description: 'mid-flight',
    });
    await reserveJoinSeat(tournament._id, 3, user._id);
    await TournamentParticipant.create({
      tournamentId: tournament._id,
      userId: user._id,
      status: 'joined',
    });

    const result = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'ALREADY_JOINED');

    const refreshed = await User.findById(user._id);
    assert.equal(refreshed.wallet.balance, 260);

    const retry = await joinSoloWithWallet({
      tournamentId: tournament._id,
      userId: user._id,
    });
    assert.equal(retry.code, 'ALREADY_JOINED');
    const again = await User.findById(user._id);
    assert.equal(again.wallet.balance, 260);
  });

  it('authMiddleware rejects missing token on join (authorization)', async () => {
    const { tournament } = await createUpcomingTournament({ maxParticipants: 2, entryFee: 10 });
    const res = await request(app).post(`/api/tournaments/${tournament._id}/join`);
    assert.ok([401, 403].includes(res.status));
  });

  it('wired authLoginLimiter and tournamentJoinLimiter export correctly', () => {
    assert.equal(typeof authLoginLimiter, 'function');
    assert.equal(typeof tournamentJoinLimiter, 'function');
    assert.equal(typeof authMiddleware, 'function');
  });
});
