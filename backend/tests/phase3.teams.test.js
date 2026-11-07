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
const User = require('../models/User');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const lifecycle = require('../services/tournamentLifecycle');

function playersForFormat(format) {
  if (format === 'squad') {
    return [
      { name: 'P1Name', gamingUID: 'UID1001' },
      { name: 'P2Name', gamingUID: 'UID1002' },
      { name: 'P3Name', gamingUID: 'UID1003' },
      { name: 'P4Name', gamingUID: 'UID1004' },
    ];
  }
  if (format === 'duo') {
    return [
      { name: 'P1Name', gamingUID: 'UID2001' },
      { name: 'P2Name', gamingUID: 'UID2002' },
    ];
  }
  return [{ name: 'SoloName', gamingUID: 'UID3001' }];
}

describe('Phase 3 — team registration', () => {
  let app;

  before(async () => {
    await connectTestDb();
    const managementRoutes = require('../routes/tournamentManagement');
    app = express();
    app.use(express.json());
    app.use('/api/tournament-management', managementRoutes);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  after(async () => {
    await disconnectTestDb();
  });

  it('Clash Squad solo team: captain pays 1x fee, side A/B enforced', async () => {
    const captain = await createUser({ balance: 500, username: 'cap_solo_cs' });
    const { tournament, matchType } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'solo',
      mode: 'solo',
      maxTeams: 2,
      maxParticipants: 2,
      entryFee: 100,
      defaultSlots: 2,
    });
    assert.ok(matchType);
    assert.equal(lifecycle.usesTeamRegistration(tournament), true);

    const res = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Alpha Solo',
        teamSide: 'A',
        players: playersForFormat('solo'),
      });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payment.totalAmount, 100);
    assert.equal((await User.findById(captain.user._id)).wallet.balance, 400);
    assert.equal(await Team.countDocuments({ tournamentId: tournament._id }), 1);
    assert.equal(await TeamMember.countDocuments({ tournamentId: tournament._id }), 1);

    const sideTaken = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${(await createUser({ balance: 500, username: 'cap_b' })).token}`)
      .send({
        teamName: 'Beta Solo',
        teamSide: 'A',
        players: [{ name: 'OtherPlayer', gamingUID: 'UID9999' }],
      });
    assert.equal(sideTaken.status, 400);
  });

  it('Duo team charges fee × 2 and rejects wrong roster size', async () => {
    const captain = await createUser({ balance: 1000, username: 'cap_duo' });
    const { tournament } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad Duo',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'duo',
      mode: 'duo',
      maxTeams: 2,
      maxParticipants: 4,
      entryFee: 50,
      defaultSlots: 2,
    });

    const bad = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Duo Bad',
        teamSide: 'A',
        players: playersForFormat('solo'),
      });
    assert.equal(bad.status, 400);

    const ok = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Duo Good',
        teamSide: 'A',
        players: playersForFormat('duo'),
      });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.payment.playersCharged, 2);
    assert.equal(ok.body.payment.totalAmount, 100);
    assert.equal((await User.findById(captain.user._id)).wallet.balance, 900);
  });

  it('Squad team charges fee × 4', async () => {
    const captain = await createUser({ balance: 1000, username: 'cap_squad' });
    const { tournament } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad Squad',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'squad',
      mode: 'squad',
      maxTeams: 2,
      maxParticipants: 8,
      entryFee: 25,
      defaultSlots: 2,
    });

    const res = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Squad One',
        teamSide: 'A',
        players: playersForFormat('squad'),
      });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payment.totalAmount, 100);
    assert.equal((await User.findById(captain.user._id)).wallet.balance, 900);
  });

  it('duplicate captain registration is blocked and not double-charged', async () => {
    const captain = await createUser({ balance: 500, username: 'cap_dup' });
    const { tournament } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad Dup',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'solo',
      mode: 'solo',
      maxTeams: 2,
      maxParticipants: 2,
      entryFee: 100,
    });

    const first = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'First',
        teamSide: 'A',
        players: playersForFormat('solo'),
      });
    assert.equal(first.status, 201);

    const second = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Second',
        teamSide: 'B',
        players: [{ name: 'AgainName', gamingUID: 'UID8888' }],
      });
    assert.equal(second.status, 400);
    assert.equal((await User.findById(captain.user._id)).wallet.balance, 400);
    assert.equal(await Team.countDocuments({ tournamentId: tournament._id }), 1);
  });

  it('concurrent team registrations fill sides without overbooking', async () => {
    const captains = [];
    for (let i = 0; i < 6; i += 1) {
      captains.push(
        // eslint-disable-next-line no-await-in-loop
        await createUser({
          balance: 500,
          username: `conc_cap_${i}`,
          email: `conc_cap_${i}@t.local`,
        })
      );
    }
    const { tournament } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad Conc',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'solo',
      mode: 'solo',
      maxTeams: 2,
      maxParticipants: 2,
      entryFee: 100,
    });

    const responses = await Promise.all(
      captains.map((c, idx) =>
        request(app)
          .post(`/api/tournament-management/${tournament._id}/register-team`)
          .set('Authorization', `Bearer ${c.token}`)
          .send({
            teamName: `Team${idx}`,
            teamSide: idx % 2 === 0 ? 'A' : 'B',
            players: [{ name: `Player${idx}xx`, gamingUID: `UID${1000 + idx}` }],
          })
      )
    );

    const success = responses.filter((r) => r.status === 201);
    assert.equal(success.length, 2);
    assert.equal(await Team.countDocuments({ tournamentId: tournament._id, status: 'registered' }), 2);

    let charged = 0;
    for (const c of captains) {
      const bal = (await User.findById(c.user._id)).wallet.balance;
      if (bal === 400) charged += 1;
      else assert.equal(bal, 500);
    }
    assert.equal(charged, 2);
  });

  it('insufficient balance rolls back team create', async () => {
    const captain = await createUser({ balance: 10, username: 'cap_broke' });
    const { tournament } = await createUpcomingTournament({
      category: 'custom',
      matchTypeName: 'Clash Squad Broke',
      isTeamVsTeam: true,
      hasKillRewards: false,
      playerFormat: 'solo',
      mode: 'solo',
      maxTeams: 2,
      entryFee: 100,
    });

    const res = await request(app)
      .post(`/api/tournament-management/${tournament._id}/register-team`)
      .set('Authorization', `Bearer ${captain.token}`)
      .send({
        teamName: 'Broke Team',
        teamSide: 'A',
        players: playersForFormat('solo'),
      });
    assert.equal(res.status, 400);
    assert.equal(await Team.countDocuments({ tournamentId: tournament._id }), 0);
    assert.equal(await TeamMember.countDocuments({ tournamentId: tournament._id }), 0);
    assert.equal((await User.findById(captain.user._id)).wallet.balance, 10);
  });
});
