const express = require('express');
const crypto = require('crypto');
const User = require('../models/User');
const Tournament = require('../models/Tournament');
const TournamentParticipant = require('../models/TournamentParticipant');
const TeamMember = require('../models/TeamMember');
const PaymentOrder = require('../models/PaymentOrder');
const PaymentLog = require('../models/PaymentLog');
const { authMiddleware } = require('../middleware/auth');
const {
  paymentCreateLimiter,
  paymentWebhookLimiter,
} = require('../middleware/rateLimit');
const { getZapUpiConfig, assertZapUpiReady, assertValidTopupAmount } = require('../config/zapupi');
const {
  isPaymentEnabled,
  PAYMENT_DISABLED_MESSAGE,
} = require('../config/payments');
const {
  getPublicPaymentConfig,
  requirePaymentCapability,
} = require('../services/paymentAvailability');
const zapupi = require('../services/zapupiService');
const { creditWalletForPaymentOrder } = require('../services/walletCreditService');
const { fulfillTournamentEntryPayment } = require('../services/tournamentEntryFulfillment');
const lifecycle = require('../services/tournamentLifecycle');
const { assertTransactionsForRealMoney } = require('../services/mongoTxn');

const router = express.Router();

function webhookUrl() {
  let url;
  try { url = new URL(process.env.PUBLIC_BASE_URL || ''); } catch (_) { /* missing configuration */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw Object.assign(new Error('Configure PUBLIC_BASE_URL as an HTTPS origin'), {
      code: 'ZAPUPI_NOT_CONFIGURED', status: 503,
    });
  }
  return `${url.origin}/api/payments/zapupi/webhook`;
}

async function writeLog(entry) {
  try {
    await PaymentLog.create(entry);
  } catch (e) {
    console.error('[payments] log failed:', e.message);
  }
}

function uniqueOrderId() {
  // ZapUPI rejects IDs with hyphens/special chars — keep alphanumeric only.
  return `ORD${Date.now()}${crypto.randomBytes(4).toString('hex')}`.toUpperCase();
}

function userFacingError(code, fallback) {
  const map = {
    PAYMENT_DISABLED: PAYMENT_DISABLED_MESSAGE,
    ZAPUPI_DISABLED: 'UPI payments are temporarily unavailable. Please try again later.',
    ZAPUPI_NOT_CONFIGURED: 'Payment gateway is not configured yet. Please contact support.',
    ZAPUPI_NO_CASHIER:
      'Payment gateway has no active UPI cashier. Link and activate a UPI merchant/cashier in the ZapUPI panel, then retry.',
    ZAPUPI_AUTH_FAILED: 'Payment gateway credentials were rejected. Check ZAPUPI_KEY on the server.',
    ZAPUPI_ACCOUNT_PENDING:
      'Payment gateway account is not fully approved yet (KYC/activation pending). Live payments stay off until approval.',
    ZAPUPI_API_ERROR: 'Unable to reach the payment gateway. Please try again.',
    INVALID_AMOUNT: 'Please enter a valid amount.',
    ORDER_NOT_FOUND: 'Payment order not found.',
    ORDER_EXPIRED: 'This payment session expired. Please try again.',
    PAYMENT_FAILED: 'Payment failed. Please try again.',
    PAYMENT_CANCELLED: 'Payment was cancelled.',
    PAYMENT_PENDING: 'Payment is still pending. Complete UPI and wait a moment.',
    INVALID_ORDER: 'Invalid payment order.',
    TRANSACTIONS_REQUIRED: 'Payments are temporarily unavailable on this deployment.',
    NETWORK_ERROR: 'Network error. Please check your connection and try again.',
    TIMEOUT: 'Payment timed out. If money was deducted, wait or contact support with your Order ID.',
    DUPLICATE_CALLBACK: 'This payment was already processed.',
    ALREADY_JOINED: 'You have already joined this tournament.',
    TOURNAMENT_CLOSED: 'Registration is not open for this tournament.',
    TOURNAMENT_FULL: 'Tournament is full.',
  };
  return map[code] || fallback || 'Something went wrong with the payment.';
}

function customerMobile(user) {
  const raw = user?.phone || user?.mobile || user?.phoneNumber || user?.whatsapp || '';
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

async function settleSuccessfulPayment(paymentOrder, { source, txnId, utr } = {}) {
  const purpose = paymentOrder.purpose || paymentOrder.metadata?.purpose || 'wallet_topup';
  if (!isPaymentEnabled() || !paymentOrder.providerVerifiedAt) return { purpose, status: 'PENDING' };

  if (txnId) paymentOrder.zapupiTxnId = paymentOrder.zapupiTxnId || String(txnId);
  if (utr) paymentOrder.zapupiUtr = paymentOrder.zapupiUtr || String(utr);

  if (purpose === 'tournament_entry') {
    if (!['SUCCESS', 'PAID'].includes(paymentOrder.status)) {
      paymentOrder.status = 'SUCCESS';
    }
    await paymentOrder.save();
    const fulfill = await fulfillTournamentEntryPayment(paymentOrder, { source });
    const fresh = await PaymentOrder.findById(paymentOrder._id);
    const joined = Boolean(fresh?.tournamentJoined) || fulfill.reason === 'ALREADY_JOINED';
    if (fresh) {
      paymentOrder.tournamentJoined = fresh.tournamentJoined;
      paymentOrder.status = fresh.status;
    }
    return {
      purpose,
      status: joined ? 'PAID' : 'SUCCESS',
      walletCredited: false,
      tournamentJoined: Boolean(joined),
      fulfill,
    };
  }

  if (!['SUCCESS', 'PAID'].includes(paymentOrder.status)) {
    paymentOrder.status = 'SUCCESS';
  }
  await paymentOrder.save();
  const credit = await creditWalletForPaymentOrder(paymentOrder, {
    source,
    txnId: paymentOrder.zapupiTxnId,
    utr: paymentOrder.zapupiUtr,
  });
  const fresh = await PaymentOrder.findById(paymentOrder._id);
  if (fresh) {
    paymentOrder.walletCredited = fresh.walletCredited;
    paymentOrder.status = fresh.status;
  }
  return {
    purpose: 'wallet_topup',
    status: 'SUCCESS',
    walletCredited: Boolean(fresh?.walletCredited || credit.credited || credit.reason === 'ALREADY_CREDITED'),
    tournamentJoined: false,
    credit,
  };
}

function buildStatusPayload(paymentOrder, extra = {}) {
  const purpose = paymentOrder.purpose || paymentOrder.metadata?.purpose || 'wallet_topup';
  let status = paymentOrder.status;
  if (purpose === 'tournament_entry' && paymentOrder.tournamentJoined) status = 'PAID';
  return {
    success: true,
    orderId: paymentOrder.orderId,
    status,
    purpose,
    amount: paymentOrder.amount,
    currency: paymentOrder.currency,
    tournamentId: paymentOrder.tournamentId || null,
    walletCredited: Boolean(paymentOrder.walletCredited),
    tournamentJoined: Boolean(paymentOrder.tournamentJoined),
    txnId: paymentOrder.zapupiTxnId || null,
    utr: paymentOrder.zapupiUtr || null,
    paidAt: paymentOrder.lastVerifiedAt || paymentOrder.updatedAt || null,
    ...extra,
  };
}

function inrSubunits(value) {
  const text = String(value ?? '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return NaN;
  const [whole, fraction = ''] = text.split('.');
  const subunits = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(subunits) ? subunits : NaN;
}

async function verifyAndSettle(paymentOrder, { source } = {}) {
  if (!isPaymentEnabled()) return { localStatus: 'PENDING' };
  let remote;
  try {
    remote = await zapupi.getOrderStatus(paymentOrder.orderId);
  } catch (error) {
    await writeLog({ orderId: paymentOrder.orderId, event: 'STATUS_API_REQUIRED', source,
      success: false, errorCode: error.code || 'STATUS_API_UNAVAILABLE' });
    return { localStatus: 'PENDING', statusApiUnavailable: true };
  }
  if (!remote?.ok || remote.unavailable || !remote.status) {
    return { localStatus: 'PENDING', statusApiUnavailable: true };
  }

  const cfg = getZapUpiConfig();
  const environment = String(remote.environment || '').trim().toLowerCase();
  const expectedEnvironments = cfg.env === 'production' ? ['cashier', 'zappay'] : [cfg.env];
  if (String(remote.orderId ?? '') !== paymentOrder.orderId ||
      paymentOrder.currency !== 'INR' ||
      String(remote.currency ?? 'INR').toUpperCase() !== 'INR' ||
      !expectedEnvironments.includes(environment) ||
      (cfg.env !== 'test' && zapupi.isTestEnvironment(environment, remote.txnId))) {
    await writeLog({ orderId: paymentOrder.orderId, event: 'PROVIDER_RESPONSE_MISMATCH', source, success: false });
    return { localStatus: 'PENDING' };
  }

  const localStatus = zapupi.mapZapStatusToLocal(remote.status);
  if (localStatus === 'SUCCESS') {
    const expected = inrSubunits(paymentOrder.amount);
    if (expected <= 0 || inrSubunits(remote.amount) !== expected ||
        inrSubunits(remote.payAmount) !== expected || typeof remote.txnId !== 'string' ||
        !remote.txnId.trim()) {
      await writeLog({ orderId: paymentOrder.orderId, event: 'PROVIDER_PAYMENT_MISMATCH', source, success: false });
      return { localStatus: 'PENDING' };
    }
    const verified = await PaymentOrder.findOneAndUpdate({
      _id: paymentOrder._id, userId: paymentOrder.userId, amount: paymentOrder.amount,
      currency: 'INR', providerVerifiedAt: null, walletCredited: { $ne: true },
      tournamentJoined: { $ne: true },
    }, { $set: {
      status: 'SUCCESS', providerVerifiedAt: new Date(), lastVerifiedAt: new Date(),
      lastStatusPayload: remote.raw, zapupiTxnId: remote.txnId,
      zapupiUtr: remote.utr, zapupiEnvironment: environment,
    }, $unset: { failureReason: 1 } }, { new: true });
    const order = verified || await PaymentOrder.findById(paymentOrder._id);
    if (!order?.providerVerifiedAt || order.zapupiTxnId !== remote.txnId) {
      return { localStatus: 'PENDING' };
    }
    return { localStatus, settle: await settleSuccessfulPayment(order, { source }) };
  }

  if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(localStatus)) {
    await PaymentOrder.updateOne({
      _id: paymentOrder._id, providerVerifiedAt: null,
      walletCredited: { $ne: true }, tournamentJoined: { $ne: true },
    }, { $set: { status: localStatus, failureReason: localStatus, lastVerifiedAt: new Date() } });
  }
  return { localStatus };
}

async function createZapUpiOrder({
  user,
  amountNum,
  purpose = 'wallet_topup',
  tournamentId = null,
  metadata = {},
}) {
  const cfg = assertZapUpiReady();
  await assertTransactionsForRealMoney();
  const orderId = uniqueOrderId();
  const notifyUrl = webhookUrl();
  const expiry = new Date(Date.now() + cfg.orderExpiryMinutes * 60 * 1000);

  await writeLog({
    orderId,
    userId: user._id,
    event: purpose === 'tournament_entry' ? 'CREATE_ORDER_REQUESTED' : 'CREATE_QR_REQUESTED',
    source: 'api',
    requestPayload: { amount: amountNum, purpose, tournamentId },
  });

  const remarkParts = [
    purpose === 'tournament_entry' ? 'Tournament entry' : 'Wallet top-up',
    String(user._id),
    tournamentId ? String(tournamentId) : '',
  ].filter(Boolean);

  const paymentOrder = await PaymentOrder.create({
    orderId, userId: user._id, purpose, tournamentId: tournamentId || undefined,
    amount: amountNum, currency: cfg.currency, status: 'CREATED', paymentMethod: 'zapupi',
    qrExpiresAt: expiry, metadata: { purpose, ...metadata },
  });

  const created = await zapupi.createOrder({
    orderId,
    amount: amountNum,
    customerMobile: customerMobile(user),
    remark: remarkParts.join(' | '),
    webhookUrl: notifyUrl,
  });

  paymentOrder.paymentUrl = created.paymentUrl;
  paymentOrder.rawCreateResponse = created.raw;
  await paymentOrder.save();
  await PaymentOrder.updateOne({ _id: paymentOrder._id, status: 'CREATED' }, { $set: { status: 'PENDING' } });
  paymentOrder.status = 'PENDING';

  await writeLog({
    orderId: paymentOrder.orderId,
    paymentOrderId: paymentOrder._id,
    userId: user._id,
    event: 'ORDER_CREATED',
    source: 'api',
    success: true,
    responsePayload: { purpose, hasPaymentUrl: Boolean(created.paymentUrl) },
  });

  return { paymentOrder, expiry };
}

function orderPublicFields(paymentOrder, extra = {}) {
  return {
    success: true,
    orderId: paymentOrder.orderId,
    amount: paymentOrder.amount,
    currency: paymentOrder.currency,
    status: paymentOrder.status,
    purpose: paymentOrder.purpose,
    tournamentId: paymentOrder.tournamentId || null,
    paymentMethod: 'ZapUPI',
    paymentUrl: paymentOrder.paymentUrl,
    expiresAt: paymentOrder.qrExpiresAt,
    expiresInSeconds: paymentOrder.qrExpiresAt
      ? Math.max(0, Math.floor((new Date(paymentOrder.qrExpiresAt).getTime() - Date.now()) / 1000))
      : 0,
    ...extra,
  };
}

/** Public status for app — no secrets */
router.get('/config', authMiddleware, async (req, res) => {
  try {
    res.json(await getPublicPaymentConfig());
  } catch (error) {
    console.error('[payments] config read failed:', error.message);
    res.status(503).json({
      success: false,
      enabled: false,
      paymentEnabled: false,
      zapupiReady: false,
      demoTopupsEnabled: false,
      capabilities: {
        walletDeposits: { enabled: false, message: 'Payment availability could not be verified.' },
        tournamentPayments: { enabled: false, message: 'Payment availability could not be verified.' },
        withdrawals: { enabled: false, message: 'Payment availability could not be verified.' },
      },
      message: 'Payment availability could not be verified. Please try again later.',
    });
  }
});

/**
 * Create ZapUPI order for wallet top-up.
 * POST /api/payments/zapupi/create-qr
 */
async function handleCreateWalletOrder(req, res) {
  try {
    assertZapUpiReady();
    let amountNum;
    try {
      amountNum = assertValidTopupAmount(req.body?.amount);
    } catch (amountErr) {
      return res.status(amountErr.status || 400).json({
        success: false,
        code: amountErr.code || 'INVALID_AMOUNT',
        message: amountErr.message,
      });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Session expired — please log in again',
      });
    }

    const { paymentOrder } = await createZapUpiOrder({
      user,
      amountNum,
      purpose: 'wallet_topup',
    });

    res.json(
      orderPublicFields(paymentOrder, {
        purpose: 'wallet_topup',
        walletBalance: (user.wallet?.balance || 0) + (user.wallet?.bonusBalance || 0),
        message: 'Open the payment page and scan the UPI QR',
      })
    );
  } catch (error) {
    console.error('[payments] create wallet order failed:', error.code || 'INTERNAL_ERROR');
    await writeLog({
      userId: req.userId,
      event: 'CREATE_QR_FAILED',
      source: 'api',
      success: false,
      message: error.message,
      errorCode: error.code || 'ZAPUPI_API_ERROR',
    });
    res.status(error.status || 500).json({
      success: false,
      code: error.code || 'ZAPUPI_API_ERROR',
      message: userFacingError(error.code),
    });
  }
}

/**
 * Pay & Join — ZapUPI order for tournament entry fee.
 */
async function handleCreateTournamentOrder(req, res) {
  try {
    const cfg = assertZapUpiReady();
    const tournamentId = req.body?.tournamentId;
    if (!tournamentId) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ORDER',
        message: 'tournamentId is required',
      });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Session expired — please log in again',
      });
    }
    if (user.role === 'admin') {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Admins cannot join as participants',
      });
    }
    if (user.status !== 'active') {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Account is not active',
      });
    }

    const tournament = await Tournament.findById(tournamentId);
    if (!tournament) {
      return res.status(404).json({
        success: false,
        code: 'INVALID_ORDER',
        message: 'Tournament not found',
      });
    }

    const tStatus = lifecycle.getEffectiveStatus(tournament);
    if (!lifecycle.canJoin(tStatus)) {
      return res.status(400).json({
        success: false,
        code: 'TOURNAMENT_CLOSED',
        message: userFacingError('TOURNAMENT_CLOSED'),
      });
    }

    const alreadyParticipant = await TournamentParticipant.findOne({
      tournamentId: tournament._id,
      userId: user._id,
    });
    const alreadyMember = await TeamMember.findOne({
      tournamentId: tournament._id,
      userId: user._id,
    });
    if (alreadyParticipant || alreadyMember) {
      return res.status(400).json({
        success: false,
        code: 'ALREADY_JOINED',
        message: userFacingError('ALREADY_JOINED'),
        tournamentJoined: true,
      });
    }

    const paidPendingJoin = await PaymentOrder.findOne({
      userId: user._id,
      tournamentId: tournament._id,
      purpose: 'tournament_entry',
      status: { $in: ['SUCCESS', 'PAID'] },
      tournamentJoined: false,
    }).sort({ createdAt: -1 });
    if (paidPendingJoin) {
      const verified = await verifyAndSettle(paidPendingJoin, { source: 'api' });
      const settle = verified.settle || {};
      return res.json({
        success: true,
        orderId: paidPendingJoin.orderId,
        status: 'PAID',
        purpose: 'tournament_entry',
        tournamentId: tournament._id,
        tournamentJoined: settle.tournamentJoined,
        amount: paidPendingJoin.amount,
        message: settle.tournamentJoined
          ? 'Payment already verified. You have joined the tournament.'
          : 'Payment verified earlier — completing join…',
        alreadyPaid: true,
      });
    }

    const existingPending = await PaymentOrder.findOne({
      userId: user._id,
      tournamentId: tournament._id,
      purpose: 'tournament_entry',
      status: { $in: ['PENDING', 'CREATED', 'ACTIVE'] },
      paymentUrl: { $exists: true, $ne: '' },
      qrExpiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });
    if (existingPending?.paymentUrl) {
      return res.json(
        orderPublicFields(existingPending, {
          purpose: 'tournament_entry',
          tournamentName: tournament.name,
          resumed: true,
          message: 'Complete payment with the existing ZapUPI order',
        })
      );
    }

    const isTeam =
      lifecycle.isCustomMatch(tournament) || lifecycle.usesTeamRegistration(tournament);
    const charge = lifecycle.resolveEntryCharge(tournament);
    const amountNum = Number(charge.totalAmount) || 0;
    if (!amountNum || amountNum < cfg.minAmount || amountNum > cfg.maxAmount) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_AMOUNT',
        message:
          amountNum < cfg.minAmount
            ? `Entry fee must be at least ₹${cfg.minAmount}`
            : userFacingError('INVALID_AMOUNT'),
      });
    }

    let metadata = {
      purpose: 'tournament_entry',
      tournamentName: tournament.name,
      joinKind: isTeam ? 'team' : 'solo',
      feePerPlayer: charge.feePerPlayer,
      playersCharged: charge.playersCharged,
      totalAmount: charge.totalAmount,
    };

    if (isTeam) {
      const teamName = String(req.body?.teamName || '').trim();
      const players = Array.isArray(req.body?.players) ? req.body.players : [];
      const structure = lifecycle.getMatchStructure(tournament);
      const requiredPlayers = Math.max(1, Number(structure.playersPerTeam) || 1);
      if (!teamName) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ORDER',
          message: 'Team name is required',
        });
      }
      if (players.length !== requiredPlayers) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ORDER',
          message: `Provide exactly ${requiredPlayers} players with Game ID + UID (${structure.playerFormatLabel || 'Solo'})`,
        });
      }
      const normalizedPlayers = players.map((p) => ({
        name: String(p?.name || p?.gamingUsername || '').trim(),
        gamingUID: String(p?.gamingUID || p?.uid || '').trim(),
      }));
      if (normalizedPlayers.some((p) => p.name.length < 3 || p.gamingUID.length < 3)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ORDER',
          message: 'Every player needs Game ID and UID (min 3 characters)',
        });
      }
      metadata = {
        ...metadata,
        teamName,
        teamSide: req.body?.teamSide || req.body?.side || null,
        slotNumber: req.body?.slotNumber || null,
        players: normalizedPlayers,
      };
    } else {
      const gamingUsername = String(
        req.body?.gamingUsername || req.body?.gamingID || ''
      ).trim();
      const gamingUID = String(req.body?.gamingUID || '').trim();
      if (gamingUsername.length < 3 || gamingUID.length < 3) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ORDER',
          message: 'Game ID and UID are required (min 3 characters)',
        });
      }
      metadata = { ...metadata, gamingUsername, gamingUID, slotNumber: req.body?.slotNumber || null };
    }

    const { paymentOrder } = await createZapUpiOrder({
      user,
      amountNum,
      purpose: 'tournament_entry',
      tournamentId: tournament._id,
      metadata,
    });

    res.json(
      orderPublicFields(paymentOrder, {
        purpose: 'tournament_entry',
        tournamentName: tournament.name,
        message: 'Scan the QR on the ZapUPI page to pay the entry fee',
      })
    );
  } catch (error) {
    console.error('[payments] create tournament order failed:', error.code || 'INTERNAL_ERROR');
    await writeLog({
      userId: req.userId,
      event: 'CREATE_ORDER_FAILED',
      source: 'api',
      success: false,
      message: error.message,
      errorCode: error.code || 'ZAPUPI_API_ERROR',
    });
    res.status(error.status || 500).json({
      success: false,
      code: error.code || 'ZAPUPI_API_ERROR',
      message: userFacingError(error.code),
    });
  }
}

async function handleStatus(req, res) {
  try {
    assertZapUpiReady();
    const { orderId } = req.params;
    const paymentOrder = await PaymentOrder.findOne({ orderId, userId: req.userId });
    if (!paymentOrder) {
      return res.status(404).json({
        success: false,
        code: 'ORDER_NOT_FOUND',
        message: userFacingError('ORDER_NOT_FOUND'),
      });
    }

    const purpose = paymentOrder.purpose || paymentOrder.metadata?.purpose || 'wallet_topup';

    if (purpose === 'tournament_entry' && paymentOrder.tournamentJoined) {
      return res.json(
        buildStatusPayload(paymentOrder, {
          status: 'PAID',
          message: 'Payment successful. You have joined the tournament.',
        })
      );
    }

    if (purpose === 'wallet_topup' && paymentOrder.walletCredited) {
      const user = await User.findById(req.userId);
      return res.json(
        buildStatusPayload(paymentOrder, {
          status: 'SUCCESS',
          walletCredited: true,
          balance: user?.wallet?.balance,
          message: 'Payment successful. Wallet updated.',
        })
      );
    }

    if (
      purpose === 'wallet_topup' &&
      paymentOrder.providerVerifiedAt &&
      ['SUCCESS', 'PAID'].includes(paymentOrder.status) &&
      !paymentOrder.walletCredited
    ) {
      const settle = await settleSuccessfulPayment(paymentOrder, { source: 'poll' });
      const fresh = await PaymentOrder.findById(paymentOrder._id);
      const user = await User.findById(req.userId);
      return res.json(
        buildStatusPayload(fresh, {
          status: 'SUCCESS',
          walletCredited: Boolean(fresh?.walletCredited),
          balance: user?.wallet?.balance,
          message: fresh?.walletCredited
            ? 'Payment successful. Wallet updated.'
            : settle.credit?.message || 'Payment verified. Crediting wallet…',
        })
      );
    }

    if (
      purpose === 'tournament_entry' &&
      paymentOrder.providerVerifiedAt &&
      ['SUCCESS', 'PAID'].includes(paymentOrder.status) &&
      !paymentOrder.tournamentJoined
    ) {
      const settle = await settleSuccessfulPayment(paymentOrder, { source: 'poll' });
      const fresh = await PaymentOrder.findById(paymentOrder._id);
      return res.json(
        buildStatusPayload(fresh, {
          status: settle.tournamentJoined ? 'PAID' : fresh.status,
          tournamentJoined: settle.tournamentJoined,
          message: settle.tournamentJoined
            ? 'Payment successful. You have joined the tournament.'
            : settle.fulfill?.message || 'Payment verified. Completing join…',
        })
      );
    }

    if (paymentOrder.qrExpiresAt && paymentOrder.qrExpiresAt.getTime() < Date.now()) {
      try {
        const verified = await verifyAndSettle(paymentOrder, { source: 'poll' });
        if (verified.localStatus === 'SUCCESS') {
          const fresh = await PaymentOrder.findById(paymentOrder._id);
          const user = await User.findById(req.userId);
          return res.json(
            buildStatusPayload(fresh, {
              status: purpose === 'tournament_entry' && fresh.tournamentJoined ? 'PAID' : 'SUCCESS',
              tournamentJoined: Boolean(fresh.tournamentJoined),
              walletCredited: Boolean(fresh.walletCredited),
              balance: user?.wallet?.balance,
              message:
                purpose === 'tournament_entry'
                  ? fresh.tournamentJoined
                    ? 'Payment successful. You have joined the tournament.'
                    : 'Payment received. Completing join…'
                  : fresh.walletCredited
                    ? 'Payment successful. Wallet updated.'
                    : 'Payment verified. Crediting wallet…',
            })
          );
        }
      } catch (_) {
        /* fall through to expired */
      }
      if (!['SUCCESS', 'PAID', 'FAILED'].includes(paymentOrder.status)) {
        const expired = await PaymentOrder.updateOne({
          _id: paymentOrder._id, providerVerifiedAt: null,
          status: { $nin: ['SUCCESS', 'PAID', 'FAILED'] },
        }, { $set: { status: 'EXPIRED' } });
        if (expired.matchedCount) paymentOrder.status = 'EXPIRED';
      }
      if (paymentOrder.status === 'EXPIRED') {
        return res.json(
          buildStatusPayload(paymentOrder, {
            status: 'EXPIRED',
            code: 'ORDER_EXPIRED',
            message: userFacingError('ORDER_EXPIRED'),
          })
        );
      }
    }

    let verified;
    try {
      verified = await verifyAndSettle(paymentOrder, { source: 'poll' });
    } catch (apiErr) {
      await writeLog({
        orderId,
        paymentOrderId: paymentOrder._id,
        userId: req.userId,
        event: 'STATUS_POLL_FAILED',
        source: 'poll',
        success: false,
        message: apiErr.message,
        errorCode: apiErr.code,
      });
      return res.status(502).json({
        success: false,
        code: 'NETWORK_ERROR',
        message: userFacingError('NETWORK_ERROR'),
        status: paymentOrder.status,
      });
    }

    const fresh = await PaymentOrder.findById(paymentOrder._id);
    const user = await User.findById(req.userId);

    if (verified.localStatus === 'SUCCESS') {
      if (purpose === 'tournament_entry') {
        return res.json(
          buildStatusPayload(fresh, {
            status: fresh.tournamentJoined ? 'PAID' : 'SUCCESS',
            tournamentJoined: Boolean(fresh.tournamentJoined),
            message: fresh.tournamentJoined
              ? 'Payment successful. You have joined the tournament.'
              : verified.settle?.fulfill?.message || 'Payment received. Completing join…',
          })
        );
      }
      return res.json(
        buildStatusPayload(fresh, {
          status: 'SUCCESS',
          walletCredited: Boolean(fresh.walletCredited),
          newlyCredited: verified.settle?.credit?.credited,
          balance: user?.wallet?.balance,
          message: fresh.walletCredited
            ? 'Payment successful. Wallet updated.'
            : 'Payment verified. Crediting wallet…',
        })
      );
    }

    if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(verified.localStatus)) {
      const code =
        verified.localStatus === 'EXPIRED'
          ? 'ORDER_EXPIRED'
          : verified.localStatus === 'CANCELLED'
            ? 'PAYMENT_CANCELLED'
            : 'PAYMENT_FAILED';
      return res.json(
        buildStatusPayload(fresh, {
          status: verified.localStatus,
          code,
          message: userFacingError(code),
        })
      );
    }

    return res.json(
      buildStatusPayload(fresh, {
        status: 'PENDING',
        message: userFacingError('PAYMENT_PENDING'),
      })
    );
  } catch (error) {
    console.error('[payments] status error:', error.message);
    res.status(error.status || 500).json({
      success: false,
      code: error.code || 'NETWORK_ERROR',
      message: userFacingError(error.code),
    });
  }
}

async function handleCancel(req, res) {
  try {
    const paymentOrder = await PaymentOrder.findOne({
      orderId: req.params.orderId,
      userId: req.userId,
    });
    if (!paymentOrder) {
      return res.status(404).json({
        success: false,
        code: 'ORDER_NOT_FOUND',
        message: userFacingError('ORDER_NOT_FOUND'),
      });
    }

    if (
      paymentOrder.walletCredited ||
      paymentOrder.tournamentJoined ||
      paymentOrder.status === 'SUCCESS' ||
      paymentOrder.status === 'PAID'
    ) {
      return res.json({
        success: true,
        status: paymentOrder.tournamentJoined ? 'PAID' : 'SUCCESS',
        message: 'Payment already completed.',
        tournamentJoined: Boolean(paymentOrder.tournamentJoined),
        walletCredited: Boolean(paymentOrder.walletCredited),
      });
    }

    // Always re-verify before cancelling — user may have paid, then hit back.
    // Especially important when ZapUPI status API is unavailable for test orders.
    try {
      const verified = await verifyAndSettle(paymentOrder, {
        source: 'api',
      });
      if (verified.localStatus === 'SUCCESS') {
        const fresh = await PaymentOrder.findById(paymentOrder._id);
        const user = await User.findById(req.userId);
        return res.json({
          success: true,
          status: fresh.tournamentJoined ? 'PAID' : 'SUCCESS',
          message: 'Payment already completed.',
          tournamentJoined: Boolean(fresh.tournamentJoined),
          walletCredited: Boolean(fresh.walletCredited),
          balance: user?.wallet?.balance,
        });
      }
    } catch (_) {
      /* still allow local cancel if not paid */
    }

    if (!['FAILED', 'EXPIRED', 'CANCELLED', 'SUCCESS', 'PAID'].includes(paymentOrder.status)) {
      const cancelled = await PaymentOrder.findOneAndUpdate({
        _id: paymentOrder._id, providerVerifiedAt: null,
        status: { $nin: ['SUCCESS', 'PAID', 'FAILED', 'EXPIRED'] },
      }, { $set: { status: 'CANCELLED', failureReason: 'USER_CANCELLED' } }, { new: true });
      if (!cancelled) return res.json({ success: true, status: 'PENDING', code: 'PAYMENT_PENDING' });
      paymentOrder.status = cancelled.status;
    }

    await writeLog({
      orderId: paymentOrder.orderId,
      paymentOrderId: paymentOrder._id,
      userId: req.userId,
      event: 'USER_CANCELLED',
      source: 'api',
    });

    res.json({
      success: true,
      status: paymentOrder.status,
      message: userFacingError('PAYMENT_CANCELLED'),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: userFacingError('NETWORK_ERROR'),
    });
  }
}

/**
 * ZapUPI webhook. Always 200 + {status:'ok'}.
 * Provider docs do not define a signed webhook — treat body as an untrusted nudge,
 * persist it for audit, then independently verify via authenticated order-status
 * before any wallet credit (see verifyAndSettle).
 */
router.post('/zapupi/webhook', paymentWebhookLimiter, async (req, res) => {
  const ack = () => res.status(200).json({ status: 'ok' });
  if (!isPaymentEnabled()) return ack();
  const expectedSecret = String(process.env.ZAPUPI_WEBHOOK_SECRET || '').trim();
  if (getZapUpiConfig().env !== 'test' && !expectedSecret) {
    return res.status(503).json({ status: 'retry' });
  }
  if (expectedSecret) {
    const expected = Buffer.from(expectedSecret);
    const supplied = Buffer.from(req.get('x-zapupi-webhook-secret') || '');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return ack();
  }
  const { order_id: orderId } = req.body || {};
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return ack();

  try {
    const order = await PaymentOrder.findOne({ orderId });
    if (order && !order.walletCredited && !order.tournamentJoined) {
      const result = await verifyAndSettle(order, { source: 'webhook' });
      if (result.statusApiUnavailable) return res.status(503).json({ status: 'retry' });
    }
    return ack();
  } catch (_) {
    return res.status(503).json({ status: 'retry' });
  }
});

router.post(
  '/zapupi/create-qr',
  authMiddleware,
  paymentCreateLimiter,
  requirePaymentCapability('walletDeposits'),
  handleCreateWalletOrder
);
router.post(
  '/zapupi/create-order',
  authMiddleware,
  paymentCreateLimiter,
  requirePaymentCapability('tournamentPayments'),
  handleCreateTournamentOrder
);
router.get('/zapupi/status/:orderId', authMiddleware, handleStatus);
router.post('/zapupi/cancel/:orderId', authMiddleware, handleCancel);

module.exports = router;
