/**
 * Phase 6 Stage 2b + Stage 3 live audit against local sk-win DB.
 * Demo wallet only. Uses force:true for payout credit after verifying NOT_DUE without force.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');
const Game = require('../models/Game');
const GameMode = require('../models/GameMode');
const MatchType = require('../models/MatchType');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const BattleRoyaleResult = require('../models/BattleRoyaleResult');
const {
  ensurePayoutRecords,
  processPayoutCredit,
  PAYOUT_WAIT_MS,
} = require('../services/winnerPayoutService');

const BASE = process.env.PHASE6_API_BASE || 'http://127.0.0.1:5000/api';
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const stamp = Date.now().toString(36);

let failures = 0;
const results = {};
function check(key, name, ok, detail = '') {
  results[key] = { name, ok: !!ok, detail };
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function api(method, path, { token, body } = {}) {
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

function sign(user) {
  return jwt.sign(
    { userId: user._id.toString(), role: user.role, v: user.authVersion || 0 },
    JWT_SECRET,
    { expiresIn: '2h' }
  );
}

async function ensureUser({ email, username, role = 'user', balance = 1000 }) {
  let user = await User.findOne({ email });
  const hash = await bcrypt.hash('Phase6Pass!23', 10);
  if (!user) {
    user = await User.create({
      username,
      email,
      password: hash,
      role,
      status: 'active',
      firstName: 'P6',
      lastName: role === 'admin' ? 'Admin' : 'User',
      phone: `9${String(Date.now()).slice(-9)}`,
      wallet: {
        balance,
        bonusBalance: 0,
        bonusUsed: 0,
        totalDeposited: 0,
        totalWithdrawn: 0,
        totalWinnings: 0,
        frozenBalance: 0,
      },
      tournament: { participatedCount: 0, wins: 0, earnings: 0 },
    });
  } else {
    user.password = hash;
    user.role = role;
    user.status = 'active';
    user.wallet.balance = balance;
    await user.save();
  }
  return { user, token: sign(user), password: 'Phase6Pass!23' };
}

function makeSlots(n) {
  const slots = [];
  for (let i = 1; i <= n; i += 1) {
    slots.push({
      slotNumber: i,
      userId: null,
      gamingUsername: null,
      gamingUID: null,
      bookedAt: null,
      isBooked: false,
    });
  }
  return slots;
}

async function createFixture({
  name,
  category,
  playerFormat,
  matchTypeName,
  isTeamVsTeam,
  entryFee,
  maxParticipants,
  prizePool = 200,
}) {
  let game = await Game.findOne({ name: /Smoke Game|Phase6 Game/i });
  if (!game) {
    game = await Game.create({
      name: `Phase6 Game ${stamp}`,
      image: '/uploads/test.png',
      status: 'active',
    });
  }
  let gameMode = await GameMode.findOne({ game: game._id });
  if (!gameMode) {
    gameMode = await GameMode.create({
      game: game._id,
      name: `Phase6 Mode ${stamp}`,
      status: 'active',
    });
  }
  const matchType = await MatchType.findOneAndUpdate(
    { name: matchTypeName },
    {
      $setOnInsert: {
        name: matchTypeName,
        isTeamVsTeam: Boolean(isTeamVsTeam),
        hasKillRewards: !isTeamVsTeam,
        defaultSlots: isTeamVsTeam ? 2 : maxParticipants,
        active: true,
      },
    },
    { upsert: true, new: true }
  );

  const tournament = await Tournament.create({
    name,
    game: game._id,
    gameMode: gameMode._id,
    matchType: matchType._id,
    entryFee,
    maxParticipants,
    maxTeams: isTeamVsTeam ? 2 : 12,
    joiningSlots: maxParticipants,
    currentParticipants: 0,
    playerFormat,
    mode: playerFormat,
    category,
    status: 'upcoming',
    lifecycleStatus: 'upcoming',
    startDate: new Date(Date.now() + 2 * 60 * 60 * 1000),
    registeredPlayers: [],
    slots: makeSlots(maxParticipants),
    roomId: '',
    roomPassword: '',
    showRoomCredentials: false,
    prizePool,
    prizes: {
      first: Math.max(100, Math.floor(prizePool * 0.6)),
      second: Math.max(0, Math.floor(prizePool * 0.3)),
      third: Math.max(0, Math.floor(prizePool * 0.1)),
    },
    perKill: 10,
    map: 'Bermuda',
    autoPaymentEnabled: true,
  });
  return tournament;
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');

  const customer = await ensureUser({
    email: 'p6c_mw620mgm@test.local',
    username: 'p6c_mw620mgm',
    balance: 2000,
  });
  const customer2 = await ensureUser({
    email: `p6slot2_${stamp}@test.local`,
    username: `p6slot2_${stamp}`,
    balance: 2000,
  });
  const poor = await ensureUser({
    email: `p6poor2_${stamp}@test.local`,
    username: `p6poor2_${stamp}`,
    balance: 0,
  });
  const admin = await ensureUser({
    email: `p6admin_${stamp}@test.local`,
    username: `p6admin_${stamp}`,
    role: 'admin',
    balance: 0,
  });

  // -------- BR DUO --------
  const duo = await createFixture({
    name: `P6 BR Duo ${stamp}`,
    category: 'battle_royale',
    playerFormat: 'duo',
    matchTypeName: 'Battle Royale',
    isTeamVsTeam: false,
    entryFee: 10,
    maxParticipants: 48,
  });

  const duoWrongCount = await api('POST', `/tournaments/${duo._id}/book-slot`, {
    token: customer.token,
    body: {
      slotNumber: 1,
      gamingID: 'DuoPlayer',
      gamingUID: 'UID1001',
    },
  });
  check(
    'duo_slot_count',
    'BR Duo rejects single slot (needs 2)',
    duoWrongCount.status === 400 && duoWrongCount.data?.code === 'SLOT_COUNT_MISMATCH',
    duoWrongCount.data?.error
  );

  const duoBook = await api('POST', `/tournaments/${duo._id}/book-slot`, {
    token: customer.token,
    body: {
      slotNumbers: [1, 2],
      gamingID: 'DuoPlayer',
      gamingUID: 'UID1001',
    },
  });
  check(
    'duo_book',
    'BR Duo books 2 slots',
    duoBook.status === 200 && duoBook.data?.success === true,
    `total=${duoBook.data?.totalAmount} status=${duoBook.status} ${duoBook.data?.error || ''}`
  );
  check(
    'duo_fee',
    'BR Duo charges fee × 2 (₹20)',
    Number(duoBook.data?.totalAmount) === 20,
    String(duoBook.data?.totalAmount)
  );
  const duoBal = (await User.findById(customer.user._id)).wallet.balance;
  check('duo_wallet', 'BR Duo wallet deducted ₹20', duoBal === 1980, String(duoBal));

  const duoDup = await api('POST', `/tournaments/${duo._id}/book-slot`, {
    token: customer.token,
    body: { slotNumbers: [3, 4], gamingID: 'DuoPlayer', gamingUID: 'UID1001' },
  });
  check('duo_dup', 'BR Duo duplicate booking blocked', duoDup.status === 400, duoDup.data?.error);

  const duoTaken = await api('POST', `/tournaments/${duo._id}/book-slot`, {
    token: customer2.token,
    body: { slotNumbers: [1, 2], gamingID: 'OtherDuo', gamingUID: 'UID2002' },
  });
  check('duo_taken', 'BR Duo occupied slots blocked', duoTaken.status === 400, duoTaken.data?.error);

  const duoPoor = await api('POST', `/tournaments/${duo._id}/book-slot`, {
    token: poor.token,
    body: { slotNumbers: [5, 6], gamingID: 'PoorDuo', gamingUID: 'UID3003' },
  });
  check(
    'duo_poor',
    'BR Duo insufficient balance blocked',
    duoPoor.status === 400,
    duoPoor.data?.message || duoPoor.data?.error
  );

  // -------- BR SQUAD --------
  const squad = await createFixture({
    name: `P6 BR Squad ${stamp}`,
    category: 'battle_royale',
    playerFormat: 'squad',
    matchTypeName: 'Battle Royale',
    isTeamVsTeam: false,
    entryFee: 10,
    maxParticipants: 48,
  });
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 2000 } });

  const squadBad = await api('POST', `/tournaments/${squad._id}/book-slot`, {
    token: customer.token,
    body: { slotNumbers: [1, 2], gamingID: 'Sq', gamingUID: 'UID4004' },
  });
  check(
    'squad_count',
    'BR Squad rejects wrong slot count',
    squadBad.status === 400,
    squadBad.data?.error
  );

  const squadBook = await api('POST', `/tournaments/${squad._id}/book-slot`, {
    token: customer.token,
    body: {
      slotNumbers: [1, 2, 3, 4],
      gamingID: 'SquadLead',
      gamingUID: 'UID4004',
    },
  });
  check(
    'squad_book',
    'BR Squad books 4 slots',
    squadBook.status === 200 && Number(squadBook.data?.totalAmount) === 40,
    `total=${squadBook.data?.totalAmount} ${squadBook.data?.error || ''}`
  );

  // -------- CLASH SQUAD TEAMS --------
  const cs1 = await createFixture({
    name: `P6 CS 1v1 ${stamp}`,
    category: 'custom',
    playerFormat: 'solo',
    matchTypeName: 'Clash Squad',
    isTeamVsTeam: true,
    entryFee: 50,
    maxParticipants: 2,
  });
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 2000 } });

  const teamBad = await api('POST', `/tournament-management/${cs1._id}/register-team`, {
    token: customer.token,
    body: {
      teamName: 'Bad Size',
      teamSide: 'A',
      players: [
        { name: 'A1', gamingUID: 'A1' },
        { name: 'A2', gamingUID: 'A2' },
      ],
    },
  });
  check('team_size', 'CS 1v1 rejects wrong roster size', teamBad.status === 400, teamBad.data?.error);

  const teamOk = await api('POST', `/tournament-management/${cs1._id}/register-team`, {
    token: customer.token,
    body: {
      teamName: 'Alpha One',
      teamSide: 'A',
      players: [{ name: 'AlphaCap', gamingUID: 'CAPUID1' }],
    },
  });
  check(
    'team_1v1',
    'CS 1v1 team register charges ₹50',
    teamOk.status === 201 && Number(teamOk.data?.payment?.totalAmount) === 50,
    `${teamOk.status} ${JSON.stringify(teamOk.data?.payment || teamOk.data?.error)}`
  );

  const teamDupSide = await api('POST', `/tournament-management/${cs1._id}/register-team`, {
    token: customer2.token,
    body: {
      teamName: 'Alpha Two',
      teamSide: 'A',
      players: [{ name: 'Other', gamingUID: 'OTHER1' }],
    },
  });
  check('team_side', 'CS duplicate side blocked', teamDupSide.status === 400, teamDupSide.data?.error);

  const cs2 = await createFixture({
    name: `P6 CS 2v2 ${stamp}`,
    category: 'custom',
    playerFormat: 'duo',
    matchTypeName: 'Clash Squad',
    isTeamVsTeam: true,
    entryFee: 25,
    maxParticipants: 4,
  });
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 2000 } });
  const team2 = await api('POST', `/tournament-management/${cs2._id}/register-team`, {
    token: customer.token,
    body: {
      teamName: 'Duo A',
      teamSide: 'A',
      players: [
        { name: 'DuoOne', gamingUID: 'D1UID99' },
        { name: 'DuoTwo', gamingUID: 'D2UID99' },
      ],
    },
  });
  check(
    'team_2v2',
    'CS 2v2 charges fee × 2 (₹50)',
    team2.status === 201 && Number(team2.data?.payment?.totalAmount) === 50,
    String(team2.data?.payment?.totalAmount || team2.data?.error)
  );

  const cs4 = await createFixture({
    name: `P6 CS 4v4 ${stamp}`,
    category: 'custom',
    playerFormat: 'squad',
    matchTypeName: 'Clash Squad',
    isTeamVsTeam: true,
    entryFee: 20,
    maxParticipants: 8,
  });
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 2000 } });
  const team4 = await api('POST', `/tournament-management/${cs4._id}/register-team`, {
    token: customer.token,
    body: {
      teamName: 'Squad A',
      teamSide: 'A',
      players: [
        { name: 'SqOne', gamingUID: 'S1UID99' },
        { name: 'SqTwo', gamingUID: 'S2UID99' },
        { name: 'SqThree', gamingUID: 'S3UID99' },
        { name: 'SqFour', gamingUID: 'S4UID99' },
      ],
    },
  });
  check(
    'team_4v4',
    'CS 4v4 charges fee × 4 (₹80)',
    team4.status === 201 && Number(team4.data?.payment?.totalAmount) === 80,
    String(team4.data?.payment?.totalAmount || team4.data?.error)
  );

  // -------- WALLET HISTORY for earlier Phase5 join (₹10) + duo --------
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 490 } });
  // restore realistic balance after multiple fixtures — history check is about ledger rows
  const history = await api('GET', '/wallet/history', { token: customer.token });
  const entries = history.data?.transactions || history.data?.history || history.data || [];
  const entryList = Array.isArray(entries) ? entries : [];
  const entryTen = entryList.filter(
    (t) =>
      t.type === 'tournament_entry' &&
      (Number(t.amount) === 10 || String(t.description || '').includes('₹10'))
  );
  check(
    'wallet_history_api',
    'Wallet history API returns entries',
    history.status === 200 && entryList.length > 0,
    `count=${entryList.length} tenFeeRows=${entryTen.length}`
  );
  const dupEntryKeys = {};
  let dupLedger = false;
  for (const t of entryList.filter((x) => x.type === 'tournament_entry' && x.transactionId)) {
    if (dupEntryKeys[t.transactionId]) dupLedger = true;
    dupEntryKeys[t.transactionId] = true;
  }
  check('wallet_no_dup_keys', 'No duplicate ENTRY transactionId keys', !dupLedger);

  // -------- ROOM CREDENTIALS on isolated joined BR solo --------
  const roomT = await createFixture({
    name: `P6 Room Match ${stamp}`,
    category: 'battle_royale',
    playerFormat: 'solo',
    matchTypeName: 'Battle Royale',
    isTeamVsTeam: false,
    entryFee: 10,
    maxParticipants: 48,
  });
  // Keep start far away so auto unlock window is closed until force-show.
  roomT.startDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  roomT.roomId = 'HIDDEN-ROOM';
  roomT.roomPassword = 'hidden-pass';
  roomT.showRoomCredentials = false;
  await roomT.save();
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 500 } });
  const roomJoin = await api('POST', `/tournaments/${roomT._id}/book-slot`, {
    token: customer.token,
    body: { slotNumbers: [1], gamingID: 'RoomPlayer', gamingUID: 'ROOMUID1' },
  });
  check('room_join', 'Room fixture join', roomJoin.status === 200, roomJoin.data?.error);

  const roomBefore = await api('GET', `/tournaments/${roomT._id}/room-info`, {
    token: customer.token,
  });
  const beforeVisible =
    roomBefore.status === 200 &&
    (roomBefore.data?.roomId || roomBefore.data?.room?.roomId);
  check(
    'room_protected',
    'Room credentials protected before release',
    roomBefore.status === 400 || !beforeVisible,
    `${roomBefore.status} ${roomBefore.data?.error || JSON.stringify(roomBefore.data).slice(0, 80)}`
  );

  const roomPut = await api('PUT', `/tournaments/admin/${roomT._id}/room`, {
    token: admin.token,
    body: {
      roomId: 'P6-ROOM-77',
      roomPassword: 'p6secret',
      showRoomCredentials: true,
    },
  });
  check(
    'room_admin_release',
    'Admin releases room credentials',
    roomPut.status === 200,
    roomPut.data?.error || roomPut.data?.message || String(roomPut.status)
  );

  const roomAfter = await api('GET', `/tournaments/${roomT._id}/room-info`, {
    token: customer.token,
  });
  check(
    'room_participant_see',
    'Participant sees room after release',
    roomAfter.status === 200 &&
      (roomAfter.data?.roomId === 'P6-ROOM-77' || roomAfter.data?.room?.roomId === 'P6-ROOM-77'),
    JSON.stringify(roomAfter.data).slice(0, 160)
  );

  const outsider = await ensureUser({
    email: `p6out_${stamp}@test.local`,
    username: `p6out_${stamp}`,
    balance: 100,
  });
  const roomOut = await api('GET', `/tournaments/${roomT._id}/room-info`, {
    token: outsider.token,
  });
  check(
    'room_non_participant',
    'Non-participant denied room credentials',
    roomOut.status === 403 || roomOut.status === 400,
    `${roomOut.status} ${roomOut.data?.error || ''}`
  );

  // -------- RESULTS + PRIZE (isolated solo match) --------
  const prizeT = await createFixture({
    name: `P6 Prize Match ${stamp}`,
    category: 'battle_royale',
    playerFormat: 'solo',
    matchTypeName: 'Battle Royale',
    isTeamVsTeam: false,
    entryFee: 10,
    maxParticipants: 10,
    prizePool: 100,
  });
  await User.findByIdAndUpdate(customer.user._id, { $set: { 'wallet.balance': 500 } });
  // BR UI path is slot booking (1 seat for solo), not legacy /join alone.
  const prizeJoin = await api('POST', `/tournaments/${prizeT._id}/book-slot`, {
    token: customer.token,
    body: {
      slotNumbers: [1],
      gamingID: 'PrizeWinner',
      gamingUID: 'PRIZEUID1',
    },
  });
  check(
    'prize_join',
    'Prize fixture solo slot book',
    prizeJoin.status === 200,
    prizeJoin.data?.error || prizeJoin.data?.message
  );

  const start = await api('POST', `/tournament-management/admin/${prizeT._id}/start-match`, {
    token: admin.token,
  });
  check('match_start', 'Admin start match', start.status === 200, start.data?.error || String(start.status));

  const complete = await api('POST', `/tournament-management/admin/${prizeT._id}/complete-match`, {
    token: admin.token,
  });
  check(
    'match_complete',
    'Admin complete match',
    complete.status === 200,
    complete.data?.error || String(complete.status)
  );

  const joinedCountDbg = await TournamentParticipant.countDocuments({
    tournamentId: prizeT._id,
  });
  check(
    'prize_participant_db',
    'Prize fixture has participant in DB',
    joinedCountDbg >= 1,
    `count=${joinedCountDbg}`
  );

  // Results body uses `entries` with position/kills/prize (not results/rank).
  const brPost = await api(
    'POST',
    `/tournament-management/admin/${prizeT._id}/results/battle-royale`,
    {
      token: admin.token,
      body: {
        entries: [
          {
            userId: customer.user._id.toString(),
            kills: 5,
            position: 1,
            prize: 100,
          },
        ],
      },
    }
  );
  check(
    'results_enter',
    'Admin enter BR results',
    brPost.status === 200 || brPost.status === 201,
    `${brPost.status} ${brPost.data?.error || brPost.data?.message || ''}`
  );

  // Unpublish path not available — use a fresh tournament if already published empty.
  let publishTid = prizeT._id;
  if (brPost.status >= 400) {
    // Fall back: ensurePayoutRecords directly after manual BR row for audit continuity
    const BattleRoyaleResult = require('../models/BattleRoyaleResult');
    await BattleRoyaleResult.create({
      tournamentId: prizeT._id,
      userId: customer.user._id,
      position: 1,
      kills: 5,
      prize: 100,
    });
  }

  const publish = await api(
    'POST',
    `/tournament-management/admin/${publishTid}/publish-results`,
    { token: admin.token }
  );
  check(
    'results_publish',
    'Admin publish results',
    publish.status === 200 || publish.data?.alreadyPublished === true,
    publish.data?.error || String(publish.status)
  );

  const publicResults = await api('GET', `/tournament-management/${prizeT._id}/results`);
  check(
    'results_public',
    'Customer can fetch published results',
    publicResults.status === 200,
    String(publicResults.status)
  );

  // Payout delay respected
  let payout = await WinnerPayoutSafe(prizeT._id, customer.user._id);
  if (payout) {
    const early = await processPayoutCredit(payout._id, { force: false });
    check(
      'payout_delay',
      'Payout NOT_DUE without force (delay respected)',
      early.ok === false && early.code === 'NOT_DUE',
      `${early.code} waitMs=${PAYOUT_WAIT_MS}`
    );
    const balBefore = (await User.findById(customer.user._id)).wallet.balance;
    const paid = await processPayoutCredit(payout._id, {
      force: true,
      tournamentName: prizeT.name,
    });
    check('payout_force', 'Forced payout credits once (test-only)', paid.ok === true, paid.code);
    const balAfter = (await User.findById(customer.user._id)).wallet.balance;
    check(
      'payout_amount',
      'Prize credited to wallet',
      balAfter > balBefore,
      `before=${balBefore} after=${balAfter}`
    );
    const dupPay = await processPayoutCredit(payout._id, { force: true });
    check(
      'payout_dup',
      'Duplicate payout blocked',
      dupPay.ok === false && dupPay.code === 'ALREADY_PAID',
      dupPay.code
    );
  } else {
    check('payout_delay', 'Payout record exists after publish', false, 'no WinnerPayout row');
    check('payout_force', 'Forced payout', false, 'skipped');
    check('payout_amount', 'Prize credited', false, 'skipped');
    check('payout_dup', 'Duplicate payout blocked', false, 'skipped');
  }

  console.log('\nIDS');
  console.log('DUO_ID=' + duo._id);
  console.log('SQUAD_ID=' + squad._id);
  console.log('CS1_ID=' + cs1._id);
  console.log('PRIZE_ID=' + prizeT._id);
  console.log('ADMIN_EMAIL=' + admin.user.email);
  console.log('CUSTOMER_EMAIL=' + customer.user.email);
  console.log(`STAGE2B3_API_FAILURES=${failures}`);
  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});

async function WinnerPayoutSafe(tournamentId, userId) {
  const WinnerPayout = require('../models/WinnerPayout');
  return WinnerPayout.findOne({ tournamentId, userId }).sort({ createdAt: -1 });
}
