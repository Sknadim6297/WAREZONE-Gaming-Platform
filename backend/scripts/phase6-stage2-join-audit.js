/**
 * Phase 6 Stage 2 — isolated discovery + join API audit (demo wallet only).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');

const BASE = process.env.PHASE6_API_BASE || 'http://127.0.0.1:5000/api';
const EMAIL = process.env.PHASE6_CUSTOMER_EMAIL || 'p6c_mw620mgm@test.local';
const PASSWORD = process.env.PHASE6_CUSTOMER_PASSWORD || 'Phase6Pass!23';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');

  let login = await req('POST', '/auth/login', {
    body: { email: EMAIL, password: PASSWORD },
  });
  if (login.status !== 200) {
    // recreate if missing
    const stamp = Date.now().toString(36);
    await req('POST', '/auth/register', {
      body: {
        firstName: 'Phase6',
        lastName: 'Customer',
        username: `p6c_${stamp}`,
        email: EMAIL,
        phone: `9${String(Date.now()).slice(-9)}`,
        password: PASSWORD,
        confirmPassword: PASSWORD,
      },
    });
    login = await req('POST', '/auth/login', {
      body: { email: EMAIL, password: PASSWORD },
    });
  }
  check('Customer login', login.status === 200, login.data?.user?.username);
  const token = login.data?.token;
  const userId = login.data?.user?.id || login.data?.user?._id;

  // Ensure demo balance for join (PAYMENT_ENABLED is false in local .env)
  const user = await User.findById(userId);
  user.status = 'active';
  user.wallet.balance = 500;
  await user.save();
  check('Seeded demo wallet 500', true, 'local/test only');

  const list = await req('GET', '/tournaments/list');
  check('Tournament list reachable', list.status === 200, `count=${(list.data?.tournaments || list.data || []).length || list.data?.length || '?'}`);

  // Prefer Phase5 admin match if present, else any upcoming
  let tournament =
    (await Tournament.findOne({ name: /Phase5 Admin UI Match/i, status: { $in: ['upcoming', 'published'] } })) ||
    (await Tournament.findOne({ status: 'upcoming', lifecycleStatus: 'upcoming' }).sort({ createdAt: -1 }));

  if (!tournament) {
    check('Find joinable tournament', false, 'none found');
    console.log(`STAGE2_API_FAILURES=${failures}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  // Ensure joinable
  tournament.status = 'upcoming';
  tournament.lifecycleStatus = 'upcoming';
  tournament.locked = false;
  tournament.entryFee = tournament.entryFee || 10;
  if (!tournament.maxParticipants || tournament.maxParticipants < 2) tournament.maxParticipants = 50;
  await tournament.save();

  check('Tournament selected', true, `${tournament.name} fee=${tournament.entryFee}`);

  const details = await req('GET', `/tournaments/${tournament._id}/details`, { token });
  check(
    'Tournament details',
    details.status === 200,
    details.data?.tournament?.name || details.data?.name || details.data?.error
  );

  const canJoin = await req('GET', `/tournaments/${tournament._id}/canJoin`, { token });
  check('canJoin endpoint', [200, 400].includes(canJoin.status), JSON.stringify(canJoin.data).slice(0, 120));

  // Clean prior join for idempotent re-run
  await TournamentParticipant.deleteMany({ tournamentId: tournament._id, userId });
  await WalletTransaction.deleteMany({
    userId,
    tournamentId: tournament._id,
    type: 'tournament_entry',
  });
  await Tournament.findByIdAndUpdate(tournament._id, {
    $pull: { registeredPlayers: userId },
    $set: { currentParticipants: await TournamentParticipant.countDocuments({ tournamentId: tournament._id }) },
  });
  user.wallet.balance = 500;
  await user.save();

  const before = (await User.findById(userId)).wallet.balance;
  const join = await req('POST', `/tournaments/${tournament._id}/join`, { token });
  check('Join success', join.status === 200, join.data?.message || join.data?.error);

  const after = (await User.findById(userId)).wallet.balance;
  const fee = Number(tournament.entryFee) || 0;
  check('Wallet deducted', after === before - fee, `before=${before} after=${after} fee=${fee}`);

  const part = await TournamentParticipant.findOne({ tournamentId: tournament._id, userId });
  check('Participant created', Boolean(part));

  const ledger = await WalletTransaction.findOne({
    userId,
    tournamentId: tournament._id,
    type: 'tournament_entry',
  });
  check('Entry ledger completed', ledger?.status === 'completed' && ledger?.balanceApplied === true);

  const dup = await req('POST', `/tournaments/${tournament._id}/join`, { token });
  check('Duplicate join blocked', dup.status === 400, dup.data?.error || dup.data?.code);

  const room = await req('GET', `/tournaments/${tournament._id}/room-info`, { token });
  check(
    'Room info for participant',
    [200, 403, 400].includes(room.status),
    `${room.status} ${JSON.stringify(room.data).slice(0, 100)}`
  );

  // Insufficient funds path with second user
  const stamp = Date.now().toString(36);
  const poorEmail = `p6poor_${stamp}@test.local`;
  const reg = await req('POST', '/auth/register', {
    body: {
      firstName: 'Poor',
      lastName: 'User',
      username: `p6poor_${stamp}`,
      email: poorEmail,
      phone: `8${String(Date.now()).slice(-9)}`,
      password: 'Phase6Pass!23',
      confirmPassword: 'Phase6Pass!23',
    },
  });
  check('Poor user register', reg.status === 201);
  const poorLogin = await req('POST', '/auth/login', {
    body: { email: poorEmail, password: 'Phase6Pass!23' },
  });
  const poorToken = poorLogin.data?.token;
  const poorJoin = await req('POST', `/tournaments/${tournament._id}/join`, { token: poorToken });
  check('Insufficient balance blocked', poorJoin.status === 400, poorJoin.data?.error);

  console.log('TOURNAMENT_ID=' + tournament._id);
  console.log('TOURNAMENT_NAME=' + tournament.name);
  console.log(`STAGE2_API_FAILURES=${failures}`);
  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
