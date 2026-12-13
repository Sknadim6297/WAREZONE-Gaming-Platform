const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUpcomingTournament,
} = require('./helpers');
const { allowDemoWalletCredit, isPaymentEnabled } = require('../config/payments');
const lifecycle = require('../services/tournamentLifecycle');
const TournamentParticipant = require('../models/TournamentParticipant');

describe('Wallet and room safety', () => {
  let app;

  before(async () => {
    await connectTestDb();
    const walletRoutes = require('../routes/wallet');
    const tournamentRoutes = require('../routes/tournaments');
    app = express();
    app.use(express.json());
    app.use('/api/wallet', walletRoutes);
    app.use('/api/tournaments', tournamentRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
    process.env.PAYMENT_ENABLED = 'false';
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEMO_WALLET_CREDIT = 'true';
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('allowDemoWalletCredit is false in production without explicit flag', () => {
    process.env.PAYMENT_ENABLED = 'false';
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_DEMO_WALLET_CREDIT;
    assert.equal(allowDemoWalletCredit(), false);
  });

  it('allowDemoWalletCredit requires an explicit opt-in in test env', () => {
    process.env.PAYMENT_ENABLED = 'false';
    process.env.NODE_ENV = 'test';
    delete process.env.ALLOW_DEMO_WALLET_CREDIT;
    assert.equal(allowDemoWalletCredit(), false);
    process.env.ALLOW_DEMO_WALLET_CREDIT = 'true';
    assert.equal(allowDemoWalletCredit(), true);
  });

  it('demo top-up works when allowed', async () => {
    const { token, user } = await createUser({ balance: 0 });
    const res = await request(app)
      .post('/api/wallet/topup')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 100 });
    assert.equal(res.status, 200);
    assert.equal(res.body.balance, 100);
    assert.equal(isPaymentEnabled(), false);
    const refreshed = await require('../models/User').findById(user._id);
    assert.equal(refreshed.wallet.balance, 100);
  });

  it('buy-pack never free-credits when payments enabled', async () => {
    process.env.PAYMENT_ENABLED = 'true';
    const { token } = await createUser({ balance: 0 });
    const res = await request(app)
      .post('/api/wallet/buy-pack')
      .set('Authorization', `Bearer ${token}`)
      .send({ packId: '000000000000000000000001' });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'USE_ZAPUPI');
  });

  it('room-info denied for non-participants', async () => {
    const joined = await createUser({
      balance: 500,
      username: 'joined1',
      email: 'joined1@t.local',
    });
    const stranger = await createUser({
      balance: 500,
      username: 'stranger1',
      email: 'stranger1@t.local',
    });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 10,
      entryFee: 50,
      roomId: 'ROOM99',
      roomPassword: 'PASS99',
      showRoomCredentials: true,
    });

    // Force credentials visible window via lifecycle helper expectations:
    // set start soon and mark credentials shared.
    tournament.startDate = new Date(Date.now() + 60 * 1000);
    tournament.roomCredentialsSharedAt = new Date();
    tournament.roomId = 'ROOM99';
    tournament.roomPassword = 'PASS99';
    tournament.showRoomCredentials = true;
    await tournament.save();

    await TournamentParticipant.create({
      tournamentId: tournament._id,
      userId: joined.user._id,
      status: 'joined',
    });

    const denied = await request(app)
      .get(`/api/tournaments/${tournament._id}/room-info`)
      .set('Authorization', `Bearer ${stranger.token}`);
    assert.equal(denied.status, 403);

    const allowed = await request(app)
      .get(`/api/tournaments/${tournament._id}/room-info`)
      .set('Authorization', `Bearer ${joined.token}`);
    // May be 200 (visible) or 400 (not yet unlock time) — never 403 for participant
    assert.notEqual(allowed.status, 403);
    if (allowed.status === 200) {
      assert.equal(allowed.body.roomId, 'ROOM99');
    }
  });

  it('cancelled tournament is not joinable via eligibility', async () => {
    const { tournament } = await createUpcomingTournament({
      status: 'cancelled',
      lifecycleStatus: 'cancelled',
    });
    const status = lifecycle.getEffectiveStatus(tournament);
    assert.equal(status, 'cancelled');
  });
});
