const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const Game = require('../models/Game');
const GameMode = require('../models/GameMode');
const MatchType = require('../models/MatchType');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const WinnerPayout = require('../models/WinnerPayout');
const TournamentRefund = require('../models/TournamentRefund');
const WalletTransaction = require('../models/WalletTransaction');

const TEST_URI =
  process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/sk-win-test';
const JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-phase2';

async function connectTestDb() {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.PAYMENT_ENABLED = 'false';
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_DEMO_WALLET_CREDIT = 'true';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(TEST_URI);
  }
}

async function resetTestDb() {
  if (mongoose.connection.readyState !== 1) {
    await connectTestDb();
  }
  await mongoose.connection.dropDatabase();
  // Recreate unique indexes after drop (critical for duplicate-join protection).
  const models = [
    TournamentParticipant,
    User,
    Tournament,
    Game,
    MatchType,
    Team,
    TeamMember,
    WinnerPayout,
    TournamentRefund,
    // WalletTransaction has a legacy sparse+partial index that MongoDB 9 rejects on createIndexes.
  ];
  await Promise.all(
    models.map(async (model) => {
      try {
        await model.createIndexes();
      } catch (err) {
        // Keep tests running if an unrelated schema index is incompatible with the server.
        if (!/partialFilterExpression|sparse/i.test(String(err.message || ''))) {
          throw err;
        }
      }
    })
  );
}

async function disconnectTestDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

async function createUser(overrides = {}) {
  const password = overrides.password || 'Test1234!';
  const hash = await bcrypt.hash(password, 10);
  const user = await User.create({
    username: overrides.username || `user_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    email: overrides.email || `u_${Date.now()}_${Math.floor(Math.random() * 9999)}@test.local`,
    password: hash,
    role: overrides.role || 'user',
    status: overrides.status || 'active',
    wallet: {
      balance: overrides.balance ?? 1000,
      bonusBalance: overrides.bonusBalance ?? 0,
      bonusUsed: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      totalWinnings: 0,
      frozenBalance: 0,
    },
    tournament: {
      participatedCount: 0,
      wins: 0,
      earnings: 0,
    },
  });
  return { user, password, token: signToken(user) };
}

function signToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), v: user.authVersion || 0 },
    JWT_SECRET,
    { expiresIn: '2h' }
  );
}

async function createUpcomingTournament(overrides = {}) {
  let game = overrides.gameId
    ? await Game.findById(overrides.gameId)
    : await Game.create({
        name: `Game_${Date.now()}`,
        image: '/uploads/test.png',
        status: 'active',
      });
  let gameMode = overrides.gameModeId
    ? await GameMode.findById(overrides.gameModeId)
    : await GameMode.create({
        game: game._id,
        name: `Mode_${Date.now()}`,
        status: 'active',
      });

  const maxParticipants = overrides.maxParticipants ?? 2;
  const slots = [];
  for (let i = 1; i <= maxParticipants; i += 1) {
    slots.push({
      slotNumber: i,
      userId: null,
      gamingUsername: null,
      gamingUID: null,
      bookedAt: null,
      isBooked: false,
    });
  }

  let matchType = overrides.matchTypeId
    ? await MatchType.findById(overrides.matchTypeId)
    : null;
  if (!matchType && overrides.matchTypeName) {
    matchType = await MatchType.findOneAndUpdate(
      { name: overrides.matchTypeName },
      {
        $setOnInsert: {
          name: overrides.matchTypeName,
          isTeamVsTeam: Boolean(overrides.isTeamVsTeam),
          hasKillRewards: overrides.hasKillRewards !== false,
          defaultSlots: overrides.defaultSlots || maxParticipants,
          active: true,
        },
      },
      { upsert: true, new: true }
    );
  }

  const tournament = await Tournament.create({
    name: overrides.name || `T_${Date.now()}`,
    game: game._id,
    gameMode: gameMode._id,
    matchType: matchType?._id,
    entryFee: overrides.entryFee ?? 100,
    maxParticipants,
    maxTeams: overrides.maxTeams ?? 2,
    joiningSlots: maxParticipants,
    currentParticipants: 0,
    playerFormat: overrides.playerFormat || 'solo',
    mode: overrides.mode || 'solo',
    category: overrides.category || 'battle_royale',
    status: overrides.status || 'upcoming',
    lifecycleStatus: overrides.lifecycleStatus || 'upcoming',
    startDate: overrides.startDate || new Date(Date.now() + 60 * 60 * 1000),
    registeredPlayers: [],
    slots,
    roomId: overrides.roomId || '',
    roomPassword: overrides.roomPassword || '',
    showRoomCredentials: overrides.showRoomCredentials || false,
    prizePool: overrides.prizePool ?? 0,
    autoPaymentEnabled: overrides.autoPaymentEnabled !== false,
  });

  return { tournament, game, gameMode, matchType };
}

async function createUsers(count, { balance = 1000, prefix = 'sim' } = {}) {
  const users = [];
  for (let i = 0; i < count; i += 1) {
    users.push(
      // eslint-disable-next-line no-await-in-loop
      await createUser({
        balance,
        username: `${prefix}_${i}_${Date.now().toString(36)}`,
        email: `${prefix}_${i}_${Date.now()}@test.local`,
      })
    );
  }
  return users;
}

module.exports = {
  TEST_URI,
  JWT_SECRET,
  connectTestDb,
  resetTestDb,
  disconnectTestDb,
  createUser,
  createUsers,
  signToken,
  createUpcomingTournament,
};
