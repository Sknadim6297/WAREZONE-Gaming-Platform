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
const tournamentRoutes = require('../routes/tournaments');
const managementRoutes = require('../routes/tournamentManagement');
const lifecycle = require('../services/tournamentLifecycle');
const TournamentParticipant = require('../models/TournamentParticipant');

describe('Phase 6 — BR slots fees & results participant count', () => {
  let app;

  before(async () => {
    await connectTestDb();
    app = express();
    app.use(express.json());
    app.use('/api/tournaments', tournamentRoutes);
    app.use('/api/tournament-management', managementRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('duo book-slot charges fee × 2 and blocks wrong slot count', async () => {
    const { user, token } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 48,
      entryFee: 10,
      playerFormat: 'duo',
      mode: 'duo',
      category: 'battle_royale',
      matchTypeName: 'Battle Royale',
      isTeamVsTeam: false,
      hasKillRewards: true,
      defaultSlots: 48,
    });

    const bad = await request(app)
      .post(`/api/tournaments/${tournament._id}/book-slot`)
      .set('Authorization', `Bearer ${token}`)
      .send({ slotNumber: 1, gamingID: 'DuoName', gamingUID: 'UID111' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'SLOT_COUNT_MISMATCH');

    const ok = await request(app)
      .post(`/api/tournaments/${tournament._id}/book-slot`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        slotNumbers: [1, 2],
        gamingID: 'DuoName',
        gamingUID: 'UID111',
      });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.totalAmount, 20);
  });

  it('getJoinedCount uses participants not booked seats (duo books 2 seats)', async () => {
    const { user, token } = await createUser({ balance: 500 });
    const { tournament } = await createUpcomingTournament({
      maxParticipants: 48,
      entryFee: 10,
      playerFormat: 'duo',
      mode: 'duo',
      category: 'battle_royale',
      matchTypeName: 'Battle Royale',
      isTeamVsTeam: false,
      defaultSlots: 48,
    });

    await request(app)
      .post(`/api/tournaments/${tournament._id}/book-slot`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        slotNumbers: [3, 4],
        gamingID: 'CountDuo',
        gamingUID: 'UID222',
      })
      .expect(200);

    const refreshed = await require('../models/Tournament').findById(tournament._id);
    const booked = refreshed.slots.filter((s) => s.isBooked).length;
    assert.equal(booked, 2);
    assert.equal(await TournamentParticipant.countDocuments({ tournamentId: tournament._id }), 1);
    assert.equal(await lifecycle.getJoinedCount(tournament._id, refreshed), 1);
  });
});
