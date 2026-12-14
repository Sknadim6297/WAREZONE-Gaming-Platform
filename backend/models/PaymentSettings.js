const mongoose = require('mongoose');

const paymentSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    walletDepositsEnabled: { type: Boolean, default: false },
    tournamentPaymentsEnabled: { type: Boolean, default: false },
    withdrawalsEnabled: { type: Boolean, default: false },
    maintenanceMessages: {
      walletDeposits: {
        type: String,
        default: 'Wallet deposits are temporarily unavailable. Please try again later.',
      },
      tournamentPayments: {
        type: String,
        default: 'Tournament payments are temporarily unavailable. Please try again later.',
      },
      withdrawals: {
        type: String,
        default: 'Withdrawals are temporarily unavailable. Please try again later.',
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PaymentSettings', paymentSettingsSchema);
