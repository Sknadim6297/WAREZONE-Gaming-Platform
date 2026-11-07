const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const {
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
} = require('./helpers');

describe('Games admin authorization', () => {
  let app;

  before(async () => {
    await connectTestDb();
    const gamesRoutes = require('../routes/games');
    app = express();
    app.use(express.json());
    app.use('/api/games', gamesRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('rejects normal user creating a game with 403', async () => {
    const { token } = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/games/admin/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Hacked Game', image: '/x.png' });

    assert.equal(res.status, 403);
    assert.match(String(res.body.error || ''), /admin/i);
  });

  it('allows admin to create a game', async () => {
    const { token } = await createUser({
      role: 'admin',
      username: 'admin1',
      email: 'admin1@t.local',
    });
    const res = await request(app)
      .post('/api/games/admin/create')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `AdminGame_${Date.now()}`, image: '/x.png' });

    assert.equal(res.status, 201);
    assert.ok(res.body.game);
  });
});
