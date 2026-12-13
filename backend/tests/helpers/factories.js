const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../../models/User');
const Game = require('../../models/Game');
const GameMode = require('../../models/GameMode');
const MatchType = require('../../models/MatchType');
const Tournament = require('../../models/Tournament');
const CoinPack = require('../../models/CoinPack');
const { getJwtSecret, JWT_EXPIRES_IN } = require('../../config/jwt');

async function createUser(overrides = {}) {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const password = overrides.password || 'TestPass123';
  const user = await User.create({
    username: overrides.username || `user_${suffix}`,
    email: overrides.email || `user_${suffix}@example.com`,
    password: await bcrypt.hash(password, 8),
    role: overrides.role || 'user',
    status: overrides.status || 'active',
    authVersion: overrides.authVersion ?? 0,
    wallet: {
      balance: overrides.balance ?? 500,
      bonusBalance: overrides.bonusBalance ?? 0,
      bonusUsed: 0,
      frozenBalance: 0,
      totalDeposited: overrides.balance ?? 500,
      totalWithdrawn: 0,
      totalWinnings: 0,
    },
    tournament: { participatedCount: 0, wins: 0, earnings: 0 },
    ...overrides.fields,
  });
  return { user, password, token: signToken(user) };
}

function signToken(user) {
  return jwt.sign(
    { userId: user._id, role: user.role, v: user.authVersion || 0 },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRES_IN }
  );
}

async function createAdmin(overrides = {}) {
  return createUser({ ...overrides, role: 'admin', balance: overrides.balance ?? 0 });
}

async function createBrTournament(overrides = {}) {
  const game =
    overrides.game ||
    (await Game.create({
      name: `FF_${Date.now()}_${Math.floor(Math.random() * 1e5)}`,
      image: '/games/ff.png',
      status: 'active',
    }));
  const gameMode =
    overrides.gameMode ||
    (await GameMode.create({
      game: game._id,
      name: `BR_${Date.now()}_${Math.floor(Math.random() * 1e5)}`,
      image: '/modes/br.png',
    }));
  let matchType = overrides.matchType;
  if (!matchType) {
    matchType = await MatchType.findOne({ name: 'Battle Royale' });
    if (!matchType) {
      matchType = await MatchType.create({
        name: 'Battle Royale',
        active: true,
        hasKillRewards: true,
        defaultSlots: 48,
      });
    }
  }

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

  const tournament = await Tournament.create({
    name: overrides.name || `Test Match ${Date.now()}`,
    game: game._id,
    gameMode: gameMode._id,
    matchType: matchType._id,
    playerFormat: overrides.playerFormat || 'solo',
    mode: overrides.playerFormat || 'solo',
    category: 'battle_royale',
    lifecycleStatus: overrides.lifecycleStatus || 'upcoming',
    status: overrides.status || 'upcoming',
    entryFee: overrides.entryFee ?? 50,
    prizePool: overrides.prizePool ?? 100,
    maxParticipants,
    joiningSlots: maxParticipants,
    currentParticipants: 0,
    registeredPlayers: [],
    slots,
    startDate: overrides.startDate || new Date(Date.now() + 60 * 60 * 1000),
    createdBy: overrides.createdBy || undefined,
  });

  return { tournament, game, gameMode, matchType };
}

async function createCoinPack(overrides = {}) {
  return CoinPack.create({
    label: overrides.label || 'Starter',
    coins: overrides.coins ?? 100,
    bonusCoins: overrides.bonusCoins ?? 0,
    priceInr: overrides.priceInr ?? 100,
    isActive: true,
    sortOrder: 1,
  });
}

module.exports = {
  createUser,
  createAdmin,
  createBrTournament,
  createCoinPack,
  signToken,
};
