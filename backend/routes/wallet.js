const express = require('express');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const { authMiddleware } = require('../middleware/auth');
const {
  notifyWalletCredited,
  notifyWalletDebited,
} = require('../services/tournamentPushEvents');
const { buildEventKey } = require('../services/notificationService');
const {
  isPaymentEnabled,
  allowDemoWalletCredit,
  PAYMENT_DISABLED_MESSAGE,
  WITHDRAW_DISABLED_MESSAGE,
} = require('../config/payments');
const {
  assertTransactionsForRealMoney,
  TRANSACTIONS_REQUIRED_CODE,
} = require('../services/mongoTxn');
const router = express.Router();

// Get wallet balance
router.get('/balance', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Session expired — please log in again',
        code: 'USER_NOT_FOUND',
      });
    }

    const balance = user.wallet.balance || 0;
    const bonusBalance = user.wallet.bonusBalance || 0;

    res.json({
      success: true,
      balance,
      bonusBalance,
      totalBalance: balance + bonusBalance,
      bonusUsed: user.wallet.bonusUsed || 0,
      totalDeposited: user.wallet.totalDeposited || 0,
      totalWithdrawn: user.wallet.totalWithdrawn || 0,
      totalWinnings: user.wallet.totalWinnings || 0,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch wallet balance' });
  }
});

// Top up wallet (testing / demo path — used when ZapUPI gateway is not live)
router.post('/topup', authMiddleware, async (req, res) => {
  try {
    // Live payments: never free-credit. Demo top-up only when payments are off and env allows.
    if (isPaymentEnabled()) {
      return res.status(403).json({
        success: false,
        code: 'USE_ZAPUPI',
        message: 'Please complete payment via ZapUPI. Direct top-up is disabled.',
      });
    }
    if (!allowDemoWalletCredit()) {
      return res.status(403).json({
        success: false,
        code: 'DEMO_TOPUP_DISABLED',
        message:
          'Demo wallet credits are disabled in this environment. Set ALLOW_DEMO_WALLET_CREDIT=true for isolated testing only, or enable ZapUPI.',
      });
    }

    const { amount, paymentMethod = 'demo', transactionId = `TXN_${Date.now()}` } = req.body;

    // Validate amount
    const amountNum = parseFloat(amount);
    if (!amount || isNaN(amountNum) || amountNum <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid amount' });
    }

    if (amountNum < 10) {
      return res.status(400).json({ success: false, message: 'Minimum deposit amount is ₹10' });
    }

    if (amountNum > 10000) {
      return res.status(400).json({ success: false, message: 'Maximum deposit amount is ₹10,000 per transaction' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Session expired — please log in again',
        code: 'USER_NOT_FOUND',
      });
    }

    const methodLabel = isPaymentEnabled() ? paymentMethod : 'testing';

    // Create transaction
    const transaction = new WalletTransaction({
      userId: req.userId,
      type: 'deposit',
      amount: amountNum,
      paymentMethod: methodLabel,
      transactionId,
      description: isPaymentEnabled()
        ? `Wallet top-up via ${methodLabel}`
        : `Testing top-up (gateway off) · ₹${amountNum}`,
      status: 'completed',
    });

    await transaction.save();

    await notifyWalletCredited(req.userId, amountNum, {
      eventKey: buildEventKey(['wallet_topup', transaction._id]),
      description: `₹${amountNum} has been credited to your wallet.`,
    }).catch(() => {});

    // Update wallet
    user.wallet.balance += amountNum;
    user.wallet.totalDeposited += amountNum;
    await user.save();

    res.json({
      success: true,
      message: 'Wallet topped up successfully',
      balance: user.wallet.balance,
      transaction,
    });
  } catch (error) {
    console.error('Topup error:', error);
    res.status(500).json({ success: false, message: 'Top-up failed: ' + error.message });
  }
});

// Withdraw from wallet
router.post('/withdraw', authMiddleware, async (req, res) => {
  try {
    if (!isPaymentEnabled()) {
      return res.status(503).json({
        success: false,
        code: 'PAYMENT_DISABLED',
        message: WITHDRAW_DISABLED_MESSAGE,
      });
    }

    try {
      await assertTransactionsForRealMoney();
    } catch (txnErr) {
      if (txnErr.code === TRANSACTIONS_REQUIRED_CODE) {
        return res.status(503).json({
          success: false,
          code: TRANSACTIONS_REQUIRED_CODE,
          message: txnErr.message,
        });
      }
      throw txnErr;
    }

    const { amount, bankDetails } = req.body;

    // Validate amount
    const amountNum = parseFloat(amount);
    if (!amount || isNaN(amountNum) || amountNum <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid amount' });
    }

    if (amountNum < 25) {
      return res.status(400).json({ success: false, message: 'Minimum withdrawal amount is ₹25' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Session expired — please log in again',
        code: 'USER_NOT_FOUND',
      });
    }

    if (user.wallet.balance < amountNum) {
      return res.status(400).json({ success: false, message: 'Insufficient real balance. Bonus balance cannot be withdrawn.' });
    }

    const frozen = Number(user.wallet.frozenBalance) || 0;
    const available = Math.max(0, (user.wallet.balance || 0) - frozen);
    if (amountNum > available) {
      return res.status(400).json({
        success: false,
        message: `Insufficient withdrawable balance. ₹${frozen} is frozen. Available: ₹${available}.`,
        code: 'FROZEN_BALANCE',
        frozen,
        available,
      });
    }

    // Create transaction
    const transaction = new WalletTransaction({
      userId: req.userId,
      type: 'withdraw',
      amount: amountNum,
      description: 'Wallet withdrawal',
      status: 'pending',
    });

    await transaction.save();

    await notifyWalletDebited(req.userId, amountNum, {
      eventKey: buildEventKey(['wallet_withdraw', transaction._id]),
      description: `₹${amountNum} has been deducted from your wallet.`,
    }).catch(() => {});

    // Update wallet
    user.wallet.balance -= amountNum;
    user.wallet.totalWithdrawn += amountNum;
    await user.save();

    res.json({
      success: true,
      message: 'Withdrawal initiated successfully',
      balance: user.wallet.balance,
      transaction,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Withdrawal failed: ' + error.message });
  }
});

// Buy coin pack — never credit without a verified payment gateway order.
router.post('/buy-pack', authMiddleware, async (req, res) => {
  try {
    if (!isPaymentEnabled()) {
      return res.status(503).json({
        success: false,
        code: 'PAYMENT_DISABLED',
        message: PAYMENT_DISABLED_MESSAGE,
      });
    }

    // Previously this endpoint credited packs with no payment proof (critical).
    // Pack purchases must go through ZapUPI create-order / webhook settlement.
    return res.status(403).json({
      success: false,
      code: 'USE_ZAPUPI',
      message:
        'Coin packs require ZapUPI payment. Create a wallet top-up / pack order via the payment gateway — unpaid credits are not allowed.',
    });
  } catch (error) {
    console.error('Buy pack error:', error);
    res.status(500).json({ success: false, message: 'Purchase failed' });
  }
});

// Get transaction history
router.get('/history', authMiddleware, async (req, res) => {
  try {
    const userId = req.userId;
    console.log('Fetching history for userId:', userId);
    
    if (!userId) {
      console.log('No userId in request');
      return res.status(200).json({ 
        success: true,
        transactions: []
      });
    }

    let transactions = [];
    try {
      transactions = await WalletTransaction.find({ userId: userId })
        .sort({ createdAt: -1 })
        .limit(50);
    } catch (dbError) {
      console.error('Database query error:', dbError.message);
      // Return empty array instead of failing
      transactions = [];
    }

    console.log('Transactions found:', transactions?.length || 0);

    res.json({
      success: true,
      transactions: Array.isArray(transactions) ? transactions : [],
    });
  } catch (error) {
    console.error('History endpoint error:', error.message, error.stack);
    res.status(200).json({ 
      success: true,
      transactions: []
    });
  }
});

module.exports = router;
