/**
 * Local smoke: auth → topup → create tournament (admin) → join → room gate → history.
 * Uses disposable users. Requires API on localhost:5000 and Mongo connected.
 * Run: node scripts/smoke-tournament-flow.js
 */
const BASE = process.env.SMOKE_API_URL || 'http://127.0.0.1:5000/api';

async function req(path, { method = 'GET', token, body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data };
  } catch (err) {
    throw new Error(`${method} ${path}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const stamp = Date.now();
  const health = await req('/health');
  assert(health.status === 200, `health failed: ${health.status}`);

  const userReg = await req('/auth/register', {
    method: 'POST',
    body: {
      username: `smoke_u_${stamp}`,
      email: `smoke_u_${stamp}@test.local`,
      password: 'SmokeTest1!',
      phone: `9${String(stamp).slice(-9)}`,
    },
  });
  // Idempotent: login if already registered
  let userToken = userReg.data.token;
  if (!userToken) {
    const login = await req('/auth/login', {
      method: 'POST',
      body: {
        email: `smoke_u_${stamp}@test.local`,
        password: 'SmokeTest1!',
      },
    });
    assert(login.status === 200, `login user: ${login.status} ${JSON.stringify(login.data)}`);
    userToken = login.data.token;
  }
  assert(userToken, 'missing user token');

  const topup = await req('/wallet/topup', {
    method: 'POST',
    token: userToken,
    body: { amount: 500 },
  });
  assert(topup.status === 200, `topup: ${topup.status} ${JSON.stringify(topup.data)}`);

  // Non-admin must not create games
  const forbidden = await req('/games/admin/create', {
    method: 'POST',
    token: userToken,
    body: { name: `Hack_${stamp}`, image: '/x.png' },
  });
  assert(forbidden.status === 403, `expected 403 for user game create, got ${forbidden.status}`);

  // Need admin — try login with known create-admin defaults or skip tournament create
  const adminLogin = await req('/auth/admin-login', {
    method: 'POST',
    body: { email: process.env.SMOKE_ADMIN_EMAIL || 'admin@skwin.com', password: process.env.SMOKE_ADMIN_PASSWORD || 'admin123' },
  });

  if (adminLogin.status !== 200 || !adminLogin.data.token) {
    console.log('SKIP admin tournament create — no admin credentials (set SMOKE_ADMIN_EMAIL/PASSWORD)');
    console.log('PASS smoke core: health, register, topup, games admin 403');
    return;
  }

  const adminToken = adminLogin.data.token;
  let games = await req('/games/list');
  assert(games.status === 200, 'games list failed');
  let game = Array.isArray(games.data) ? games.data[0] : games.data?.games?.[0];
  if (!game) {
    const createdGame = await req('/games/admin/create', {
      method: 'POST',
      token: adminToken,
      body: { name: `Smoke Game ${stamp}`, image: '/uploads/smoke.png', status: 'active' },
    });
    assert(createdGame.status === 201 || createdGame.status === 200, `create game: ${createdGame.status}`);
    game = createdGame.data.game;
  }

  let modes = await req(`/games/${game._id || game.id}/modes`);
  let mode = Array.isArray(modes.data) ? modes.data[0] : null;
  if (!mode) {
    const createdMode = await req('/games/modes/admin/create', {
      method: 'POST',
      token: adminToken,
      body: {
        gameId: game._id || game.id,
        name: `Smoke Mode ${stamp}`,
        status: 'active',
      },
    });
    assert(createdMode.status === 201 || createdMode.status === 200, `create mode: ${createdMode.status}`);
    mode = createdMode.data.mode;
  }
  assert(mode, 'no game modes');

  const startDate = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const created = await req('/tournaments/admin/create', {
    method: 'POST',
    token: adminToken,
    body: {
      name: `Smoke Match ${stamp}`,
      game: game._id || game.id,
      gameMode: mode._id || mode.id,
      entryFee: 50,
      maxParticipants: 48,
      joiningSlots: 48,
      playerFormat: 'solo',
      mode: 'solo',
      category: 'battle_royale',
      startDate,
      status: 'upcoming',
    },
  });
  assert(created.status === 201 || created.status === 200, `create tournament: ${created.status} ${JSON.stringify(created.data)}`);
  const tournamentId = created.data.tournament?._id || created.data._id;
  assert(tournamentId, 'no tournament id');

  // New tournaments start as draft — publish / set upcoming before join
  const published = await req(`/tournament-management/admin/${tournamentId}/publish`, {
    method: 'POST',
    token: adminToken,
  });
  if (published.status >= 400) {
    const statusSet = await req(`/tournaments/admin/${tournamentId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: { status: 'upcoming' },
    });
    assert(statusSet.status === 200, `publish/status: ${published.status}/${statusSet.status} ${JSON.stringify(statusSet.data)}`);
  }

  const join = await req(`/tournaments/${tournamentId}/join`, {
    method: 'POST',
    token: userToken,
  });
  assert(join.status === 200, `join: ${join.status} ${JSON.stringify(join.data)}`);

  const dup = await req(`/tournaments/${tournamentId}/join`, {
    method: 'POST',
    token: userToken,
  });
  assert(dup.status === 400, `duplicate join should 400, got ${dup.status}`);

  const mine = await req('/tournaments/my-tournaments', { token: userToken });
  assert(mine.status === 200, `my-tournaments: ${mine.status}`);

  const room = await req(`/tournaments/${tournamentId}/room-info`, { token: userToken });
  assert(room.status === 400 || room.status === 200, `room-info unexpected ${room.status}`);

  const hist = await req('/wallet/history', { token: userToken });
  assert(hist.status === 200, `wallet history: ${hist.status}`);

  console.log('PASS smoke full flow:', {
    tournamentId,
    joinBalance: join.data.walletBalance,
    roomStatus: room.status,
  });
}

main().catch((err) => {
  console.error('FAIL', err.message);
  process.exit(1);
});
