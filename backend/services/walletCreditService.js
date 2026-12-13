const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const PaymentOrder = require('../models/PaymentOrder');
const PaymentLog = require('../models/PaymentLog');
const { isPaymentEnabled } = require('../config/payments');
const { notifyWalletCredited } = require('./tournamentPushEvents');
const { buildEventKey } = require('./notificationService');
const { runInTransactionIfSupported, TRANSACTIONS_REQUIRED_CODE } = require('./mongoTxn');

async function creditWalletForPaymentOrder(paymentOrder, { source = 'api' } = {}) {
  if (!isPaymentEnabled()) return { credited: false, reason: 'PAYMENT_DISABLED' };
  if (!paymentOrder) return { credited: false, reason: 'ORDER_NOT_FOUND' };

  const transactionId = 'ZAP_' + paymentOrder.orderId;
  let result;
  try {
    ({ result } = await runInTransactionIfSupported(async (session) => {
      const order = await PaymentOrder.findOne({
        _id: paymentOrder._id, orderId: paymentOrder.orderId, userId: paymentOrder.userId,
      }).session(session);
      if (!order) return { credited: false, reason: 'ORDER_NOT_FOUND' };
      if (order.walletCredited) {
        return { credited: false, reason: 'ALREADY_CREDITED', transactionId: order.walletTransactionId };
      }
      if (!order.providerVerifiedAt || !order.zapupiTxnId ||
          !['SUCCESS', 'PAID'].includes(order.status) || order.purpose !== 'wallet_topup' ||
          order.currency !== 'INR' || !Number.isFinite(order.amount) || order.amount <= 0) {
        return { credited: false, reason: 'UNVERIFIED_ORDER' };
      }

      // Serialize competing attempts on the order. The claim is rolled back with
      // the ledger and wallet if any write fails.
      await PaymentOrder.updateOne({ _id: order._id }, { $set: { walletCredited: true } }, { session });

      const prior = await WalletTransaction.findOne({ transactionId }).session(session);
      if (prior) {
        // Old code could mark balanceApplied before incrementing the wallet.
        // An orphan ledger from that flow requires manual reconciliation.
        throw Object.assign(new Error('Existing ledger needs reconciliation'), { code: 'LEGACY_LEDGER_REVIEW' });
      }
      const [ledger] = await WalletTransaction.create([{
        transactionId, userId: order.userId, type: 'deposit', amount: order.amount,
        paymentMethod: 'ZapUPI', description: 'ZapUPI wallet deposit',
        status: 'completed', balanceApplied: true, paymentOrderId: order._id,
        zapupiTxnId: order.zapupiTxnId, zapupiUtr: order.zapupiUtr,
      }], { session });
      const user = await User.findByIdAndUpdate(order.userId, {
        $inc: { 'wallet.balance': order.amount, 'wallet.totalDeposited': order.amount },
      }, { new: true, session });
      if (!user) throw Object.assign(new Error('Order owner is missing'), { code: 'USER_NOT_FOUND' });

      await PaymentOrder.updateOne({ _id: order._id }, {
        $set: { walletTransactionId: ledger._id, status: 'SUCCESS' },
      }, { session });
      return { credited: true, reason: 'CREDITED', transactionId: ledger._id,
        balance: user.wallet.balance, amount: order.amount };
    }, { requireTransaction: true }));
  } catch (error) {
    if ([TRANSACTIONS_REQUIRED_CODE, 'USER_NOT_FOUND', 'LEGACY_LEDGER_REVIEW'].includes(error.code)) {
      return { credited: false, reason: error.code };
    }
    throw error;
  }

  if (result.credited) {
    await notifyWalletCredited(paymentOrder.userId, result.amount, {
      eventKey: buildEventKey(['wallet_zapupi', result.transactionId]),
      description: 'Your ZapUPI payment has been credited.',
    }).catch(() => {});
    await PaymentLog.create({
      orderId: paymentOrder.orderId, paymentOrderId: paymentOrder._id, userId: paymentOrder.userId,
      event: 'WALLET_CREDITED', source, success: true,
      responsePayload: { balance: result.balance, transactionId: result.transactionId },
    }).catch(() => {});
  }
  return result;
}

module.exports = { creditWalletForPaymentOrder };
