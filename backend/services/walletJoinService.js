const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const WalletTransaction = require('../models/WalletTransaction');
const lifecycle = require('./tournamentLifecycle');
const {
  supportsMultiDocTransactions,
  runInTransactionIfSupported,
  assertTransactionsForRealMoney,
  realMoneyRequiresTransactions,
  TRANSACTIONS_REQUIRED_CODE,
} = require('./mongoTxn');

function entryLedgerKey(tournamentId, userId) {
  return `ENTRY_${String(tournamentId)}_${String(userId)}`;
}

/**
 * Ensure a unique pending/completed entry ledger exists (idempotent key).
 */
async function ensureEntryLedger({
  tournamentId,
  userId,
  amount,
  description,
  session = null,
}) {
  const transactionId = entryLedgerKey(tournamentId, userId);
  const opts = session ? { session } : {};
  let ledger = await WalletTransaction.findOne({ transactionId }).session(session || null);
  if (ledger) return ledger;

  try {
    const created = await WalletTransaction.create(
      [
        {
          userId,
          type: 'tournament_entry',
          amount,
          tournamentId,
          description,
          status: 'pending',
          balanceApplied: false,
          transactionId,
          paymentMethod: 'wallet',
        },
      ],
      opts
    );
    return Array.isArray(created) ? created[0] : created;
  } catch (err) {
    if (err && err.code === 11000) {
      return WalletTransaction.findOne({ transactionId }).session(session || null);
    }
    throw err;
  }
}

const MAX_BONUS_ENTRY_PERCENT = 0.2;

function getEntryPaymentSplit(user, entryFee) {
  const fee = Number(entryFee) || 0;
  const bonusBalance = Number(user?.wallet?.bonusBalance) || 0;
  const maxBonusAllowed = Math.floor(fee * MAX_BONUS_ENTRY_PERCENT);
  const bonusUsed = Math.min(bonusBalance, maxBonusAllowed);
  const realMoneyRequired = Math.max(fee - bonusUsed, 0);

  return {
    bonusUsed,
    realMoneyRequired,
    maxBonusAllowed,
  };
}

function resolveJoinCapacity(tournament) {
  // Prefer explicit tournament capacity (schema field) over match-type defaults.
  const fromMax = Number(tournament.maxParticipants);
  if (Number.isFinite(fromMax) && fromMax > 0) return fromMax;
  const fromJoining = Number(tournament.joiningSlots);
  if (Number.isFinite(fromJoining) && fromJoining > 0) return fromJoining;
  const structure = lifecycle.getMatchStructure(tournament);
  const fromStructure = Number(structure?.totalSlots);
  if (Number.isFinite(fromStructure) && fromStructure > 0) return fromStructure;
  return 50;
}

/** Atomically reserve one join seat. Returns null if full or already reserved for user. */
async function reserveJoinSeat(tournamentId, capacity, userId) {
  return Tournament.findOneAndUpdate(
    {
      _id: tournamentId,
      currentParticipants: { $lt: capacity },
      registeredPlayers: { $ne: userId },
    },
    {
      $inc: { currentParticipants: 1 },
      $addToSet: { registeredPlayers: userId },
    },
    { new: true }
  );
}

async function releaseJoinSeat(tournamentId, userId) {
  return Tournament.findOneAndUpdate(
    { _id: tournamentId, currentParticipants: { $gt: 0 } },
    {
      $inc: { currentParticipants: -1 },
      $pull: { registeredPlayers: userId },
    },
    { new: true }
  );
}

/**
 * Rebuild seat counters from TournamentParticipant truth.
 * Fixes orphan seats after a crash between reserveJoinSeat and participant create
 * (standalone Mongo has no multi-doc transactions).
 */
async function reconcileTournamentCapacity(tournamentId) {
  const participants = await TournamentParticipant.find({ tournamentId })
    .select('userId')
    .lean();
  const ids = participants.map((p) => p.userId);
  return Tournament.findByIdAndUpdate(
    tournamentId,
    {
      $set: {
        currentParticipants: ids.length,
        registeredPlayers: ids,
      },
    },
    { new: true }
  );
}

/**
 * Atomically debit wallet for an entry fee. Never allows negative balance.
 * Returns updated user or null if funds insufficient / user invalid.
 */
async function debitWalletForEntry(userId, { realMoneyRequired, bonusUsed }) {
  const real = Math.max(0, Number(realMoneyRequired) || 0);
  const bonus = Math.max(0, Number(bonusUsed) || 0);

  const filter = {
    _id: userId,
    role: { $ne: 'admin' },
    status: 'active',
    'wallet.balance': { $gte: real },
  };
  if (bonus > 0) {
    filter['wallet.bonusBalance'] = { $gte: bonus };
  }

  return User.findOneAndUpdate(
    filter,
    {
      $inc: {
        'wallet.balance': -real,
        'wallet.bonusBalance': -bonus,
        'wallet.bonusUsed': bonus,
        'tournament.participatedCount': 1,
      },
    },
    { new: true }
  );
}

async function refundWalletForEntry(userId, { realMoneyRequired, bonusUsed }) {
  const real = Math.max(0, Number(realMoneyRequired) || 0);
  const bonus = Math.max(0, Number(bonusUsed) || 0);
  return User.findByIdAndUpdate(
    userId,
    {
      $inc: {
        'wallet.balance': real,
        'wallet.bonusBalance': bonus,
        'wallet.bonusUsed': -bonus,
        'tournament.participatedCount': -1,
      },
    },
    { new: true }
  );
}

/**
 * Core join steps (no outer transaction). Crash-safer ledger-first order:
 * 1) unique ENTRY ledger (idempotent)
 * 2) reserve seat + participant
 * 3) claim ledger then debit wallet
 * 4) mark ledger completed
 *
 * When multi-doc transactions are available (replica set), caller wraps this.
 */
async function joinSoloWithWalletCore({ tournamentId, userId, session = null }) {
  const tournament = await Tournament.findById(tournamentId)
    .populate('matchType')
    .session(session || null);
  if (!tournament) {
    return { ok: false, status: 404, error: 'Tournament not found' };
  }

  if (lifecycle.isCustomMatch(tournament) || lifecycle.usesTeamRegistration(tournament)) {
    return {
      ok: false,
      status: 400,
      error:
        'This tournament requires team registration. Captain pays entry fee for every player on the roster.',
      code: 'TEAM_REGISTRATION_REQUIRED',
    };
  }

  const user = await User.findById(userId).session(session || null);
  if (!user) {
    return { ok: false, status: 404, error: 'User not found' };
  }
  if (user.role === 'admin') {
    return { ok: false, status: 403, error: 'Admins cannot join tournaments as participants' };
  }
  if (user.status !== 'active') {
    return { ok: false, status: 403, error: 'Account is not active' };
  }

  if (tournament.locked || tournament.status === 'locked') {
    return {
      ok: false,
      status: 400,
      error:
        'Tournament will start soon! Registration is now closed. Better luck in the next tournament!',
    };
  }

  const status = lifecycle.getEffectiveStatus(tournament);
  if (status === 'ongoing' || tournament.status === 'live') {
    return {
      ok: false,
      status: 400,
      error: 'Tournament has already started! Registration is closed. Join the next tournament!',
    };
  }
  if (status === 'completed' || status === 'cancelled') {
    return {
      ok: false,
      status: 400,
      error: 'This tournament has ended. Check out our upcoming tournaments!',
    };
  }
  if (status !== 'upcoming') {
    return {
      ok: false,
      status: 400,
      error: 'Registration is currently closed for this tournament. Try another one!',
    };
  }

  const capacity = resolveJoinCapacity(tournament);
  const charge = lifecycle.resolveEntryCharge(tournament);
  const split = getEntryPaymentSplit(user, charge.totalAmount);
  const description = `Entry fee for ${tournament.name} — ₹${charge.feePerPlayer}/player × ${charge.playersCharged} (bonus ₹${split.bonusUsed}, real ₹${split.realMoneyRequired})`;

  if (user.wallet.balance < split.realMoneyRequired) {
    return {
      ok: false,
      status: 400,
      error: `Insufficient real balance! You need ₹${split.realMoneyRequired} real money and can use ₹${split.bonusUsed} bonus. Current real balance: ₹${user.wallet.balance}.`,
      feePerPlayer: charge.feePerPlayer,
      playersCharged: charge.playersCharged,
      totalAmount: charge.totalAmount,
    };
  }

  // Ledger first — unique per user/tournament (retry-safe).
  const ledger = await ensureEntryLedger({
    tournamentId,
    userId,
    amount: charge.totalAmount,
    description,
    session,
  });

  if (ledger && ledger.balanceApplied && ledger.status === 'completed') {
    const existing = await TournamentParticipant.findOne({ tournamentId, userId }).session(
      session || null
    );
    return {
      ok: false,
      status: 400,
      error: 'You have already joined this tournament! Good luck!',
      code: 'ALREADY_JOINED',
      participant: existing,
      transaction: ledger,
    };
  }

  let reserved = await Tournament.findOneAndUpdate(
    {
      _id: tournamentId,
      currentParticipants: { $lt: capacity },
      registeredPlayers: { $ne: userId },
    },
    {
      $inc: { currentParticipants: 1 },
      $addToSet: { registeredPlayers: userId },
    },
    { new: true, session: session || undefined }
  );
  if (!reserved) {
    const alreadySeat = await Tournament.findOne({
      _id: tournamentId,
      registeredPlayers: userId,
    })
      .select('_id')
      .session(session || null);
    if (alreadySeat) {
      // Crash recovery: seat/participant may exist while ENTRY ledger is still pending.
      await recoverPendingEntryLedger({ tournamentId, userId, session });
      return {
        ok: false,
        status: 400,
        error: 'You have already joined this tournament! Good luck!',
        code: 'ALREADY_JOINED',
      };
    }
    const actual = await TournamentParticipant.countDocuments({ tournamentId }).session(
      session || null
    );
    if (actual < capacity) {
      await reconcileTournamentCapacity(tournamentId);
      reserved = await Tournament.findOneAndUpdate(
        {
          _id: tournamentId,
          currentParticipants: { $lt: capacity },
          registeredPlayers: { $ne: userId },
        },
        {
          $inc: { currentParticipants: 1 },
          $addToSet: { registeredPlayers: userId },
        },
        { new: true, session: session || undefined }
      );
    }
  }
  if (!reserved) {
    return {
      ok: false,
      status: 400,
      error: 'Tournament is full! All slots are taken. Check out other available tournaments!',
    };
  }

  let participant;
  try {
    const created = await TournamentParticipant.create(
      [
        {
          tournamentId,
          userId,
          status: 'joined',
        },
      ],
      session ? { session } : {}
    );
    participant = Array.isArray(created) ? created[0] : created;
  } catch (err) {
    await releaseJoinSeat(tournamentId, userId);
    if (err && err.code === 11000) {
      return {
        ok: false,
        status: 400,
        error: 'You have already joined this tournament! Good luck!',
        code: 'ALREADY_JOINED',
      };
    }
    throw err;
  }

  // Claim debit right first (balanceApplied=true) so retries never double-charge.
  // If debit fails, roll claim back and release seat/participant.
  const claimed = await WalletTransaction.findOneAndUpdate(
    {
      _id: ledger._id,
      balanceApplied: { $ne: true },
      status: { $in: ['pending', 'failed'] },
    },
    {
      $set: {
        status: 'completed',
        balanceApplied: true,
        amount: charge.totalAmount,
        description,
      },
    },
    { new: true, session: session || undefined }
  );

  if (!claimed) {
    // Another request finished debit; keep participant if present.
    return {
      ok: false,
      status: 400,
      error: 'You have already joined this tournament! Good luck!',
      code: 'ALREADY_JOINED',
      participant,
      transaction: ledger,
    };
  }

  const debitFilter = {
    _id: userId,
    role: { $ne: 'admin' },
    status: 'active',
    'wallet.balance': { $gte: split.realMoneyRequired },
  };
  if (split.bonusUsed > 0) {
    debitFilter['wallet.bonusBalance'] = { $gte: split.bonusUsed };
  }

  const updatedUser = await User.findOneAndUpdate(
    debitFilter,
    {
      $inc: {
        'wallet.balance': -split.realMoneyRequired,
        'wallet.bonusBalance': -split.bonusUsed,
        'wallet.bonusUsed': split.bonusUsed,
        'tournament.participatedCount': 1,
      },
    },
    { new: true, session: session || undefined }
  );

  if (!updatedUser) {
    await TournamentParticipant.deleteOne({ _id: participant._id }).session(session || null);
    await releaseJoinSeat(tournamentId, userId);
    await WalletTransaction.findByIdAndUpdate(
      ledger._id,
      { $set: { status: 'failed', balanceApplied: false } },
      { session: session || undefined }
    );
    return {
      ok: false,
      status: 400,
      error: `Insufficient real balance! You need ₹${split.realMoneyRequired} real money. Current real balance: ₹${user.wallet.balance}.`,
      feePerPlayer: charge.feePerPlayer,
      playersCharged: charge.playersCharged,
      totalAmount: charge.totalAmount,
    };
  }

  return {
    ok: true,
    participant,
    transaction: claimed,
    user: updatedUser,
    charge,
    split,
    tournament,
    capacity,
  };
}

/**
 * Recover incomplete ENTRY ledger when participant/seat already exists.
 * Claims ledger first (balanceApplied), then debits once — same order as join.
 * Idempotent: safe under concurrent retries (no double debit).
 *
 * Standalone Mongo: compensating recovery only — not multi-doc ACID.
 */
async function recoverPendingEntryLedger({ tournamentId, userId, session = null }) {
  const transactionId = entryLedgerKey(tournamentId, userId);
  const ledger = await WalletTransaction.findOne({ transactionId }).session(session || null);
  if (!ledger) {
    return { recovered: false, reason: 'NO_LEDGER' };
  }
  if (ledger.balanceApplied && ledger.status === 'completed') {
    return { recovered: false, reason: 'ALREADY_COMPLETE' };
  }

  const participant = await TournamentParticipant.findOne({ tournamentId, userId }).session(
    session || null
  );
  if (!participant) {
    return { recovered: false, reason: 'NO_PARTICIPANT' };
  }

  const tournament = await Tournament.findById(tournamentId)
    .populate('matchType')
    .session(session || null);
  if (!tournament) {
    return { recovered: false, reason: 'NO_TOURNAMENT' };
  }

  const user = await User.findById(userId).session(session || null);
  if (!user) {
    return { recovered: false, reason: 'NO_USER' };
  }

  const charge = lifecycle.resolveEntryCharge(tournament);
  const split = getEntryPaymentSplit(user, charge.totalAmount);
  const description = ledger.description || `Entry fee for ${tournament.name} — recovered`;

  const claimed = await WalletTransaction.findOneAndUpdate(
    {
      _id: ledger._id,
      balanceApplied: { $ne: true },
      status: { $in: ['pending', 'failed'] },
    },
    {
      $set: {
        status: 'completed',
        balanceApplied: true,
        amount: charge.totalAmount,
        description,
      },
    },
    { new: true, session: session || undefined }
  );

  if (!claimed) {
    return { recovered: false, reason: 'CLAIM_LOST' };
  }

  const debitFilter = {
    _id: userId,
    role: { $ne: 'admin' },
    status: 'active',
    'wallet.balance': { $gte: split.realMoneyRequired },
  };
  if (split.bonusUsed > 0) {
    debitFilter['wallet.bonusBalance'] = { $gte: split.bonusUsed };
  }

  const updatedUser = await User.findOneAndUpdate(
    debitFilter,
    {
      $inc: {
        'wallet.balance': -split.realMoneyRequired,
        'wallet.bonusBalance': -split.bonusUsed,
        'wallet.bonusUsed': split.bonusUsed,
        'tournament.participatedCount': 1,
      },
    },
    { new: true, session: session || undefined }
  );

  if (!updatedUser) {
    // Keep seat/participant; leave failed ledger for ops — do not double-remove.
    await WalletTransaction.findByIdAndUpdate(
      ledger._id,
      { $set: { status: 'failed', balanceApplied: false } },
      { session: session || undefined }
    );
    return { recovered: false, reason: 'INSUFFICIENT_FUNDS' };
  }

  return { recovered: true, reason: 'DEBITED_AND_COMPLETED' };
}

/**
 * Wallet-paid solo join. Uses multi-doc transactions when Mongo supports them.
 * Real-money mode (PAYMENT_ENABLED) fails closed without transactions.
 * Demo/testing may use ledger-first compensating flow on standalone Mongo.
 */
async function joinSoloWithWallet({ tournamentId, userId }) {
  try {
    await assertTransactionsForRealMoney();
  } catch (err) {
    if (err.code === TRANSACTIONS_REQUIRED_CODE) {
      return { ok: false, code: TRANSACTIONS_REQUIRED_CODE, error: err.message };
    }
    throw err;
  }

  const requireTransaction = realMoneyRequiresTransactions();
  const canTxn = await supportsMultiDocTransactions();
  if (canTxn) {
    try {
      const { result } = await runInTransactionIfSupported(
        (session) => joinSoloWithWalletCore({ tournamentId, userId, session }),
        { requireTransaction }
      );
      return { ...result, usedTransaction: true };
    } catch (err) {
      if (err.code === TRANSACTIONS_REQUIRED_CODE) {
        return { ok: false, code: TRANSACTIONS_REQUIRED_CODE, error: err.message };
      }
      if (requireTransaction) {
        throw err;
      }
      // Demo only: fall through to compensating path if txn unexpectedly fails.
      console.warn('[walletJoin] transaction path failed, using compensating join:', err.message);
    }
  }

  if (requireTransaction) {
    return {
      ok: false,
      code: TRANSACTIONS_REQUIRED_CODE,
      error: 'Multi-document transactions are required for real-money joins.',
    };
  }

  const result = await joinSoloWithWalletCore({ tournamentId, userId, session: null });
  return { ...result, usedTransaction: false };
}

/**
 * Claim one free slot atomically. Returns updated tournament doc or null if taken.
 */
async function claimSlotAtomic(tournamentId, slotNumber, { userId, gamingUsername, gamingUID }) {
  const now = new Date();
  return Tournament.findOneAndUpdate(
    {
      _id: tournamentId,
      slots: {
        $elemMatch: {
          slotNumber: Number(slotNumber),
          isBooked: false,
        },
      },
    },
    {
      $set: {
        'slots.$[s].userId': userId,
        'slots.$[s].gamingUsername': gamingUsername,
        'slots.$[s].gamingUID': gamingUID,
        'slots.$[s].bookedAt': now,
        'slots.$[s].isBooked': true,
        updatedAt: now,
      },
    },
    {
      arrayFilters: [{ 's.slotNumber': Number(slotNumber), 's.isBooked': false }],
      new: true,
    }
  );
}

async function releaseSlotAtomic(tournamentId, slotNumber) {
  return Tournament.findOneAndUpdate(
    { _id: tournamentId },
    {
      $set: {
        'slots.$[s].userId': null,
        'slots.$[s].gamingUsername': null,
        'slots.$[s].gamingUID': null,
        'slots.$[s].bookedAt': null,
        'slots.$[s].isBooked': false,
        updatedAt: new Date(),
      },
    },
    {
      arrayFilters: [{ 's.slotNumber': Number(slotNumber) }],
      new: true,
    }
  );
}

module.exports = {
  MAX_BONUS_ENTRY_PERCENT,
  getEntryPaymentSplit,
  resolveJoinCapacity,
  reserveJoinSeat,
  releaseJoinSeat,
  reconcileTournamentCapacity,
  recoverPendingEntryLedger,
  debitWalletForEntry,
  refundWalletForEntry,
  entryLedgerKey,
  ensureEntryLedger,
  joinSoloWithWalletCore,
  joinSoloWithWallet,
  claimSlotAtomic,
  releaseSlotAtomic,
};
