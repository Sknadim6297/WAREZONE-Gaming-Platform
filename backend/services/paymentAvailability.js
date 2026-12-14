const PaymentSettings = require('../models/PaymentSettings');
const {
  isPaymentEnabled,
  allowDemoWalletCredit,
  PAYMENT_DISABLED_MESSAGE,
} = require('../config/payments');
const { getZapUpiConfig } = require('../config/zapupi');
const { supportsMultiDocTransactions } = require('./mongoTxn');

const DEFAULT_SETTINGS = Object.freeze({
  walletDepositsEnabled: false,
  tournamentPaymentsEnabled: false,
  withdrawalsEnabled: false,
  maintenanceMessages: {
    walletDeposits: 'Wallet deposits are temporarily unavailable. Please try again later.',
    tournamentPayments: 'Tournament payments are temporarily unavailable. Please try again later.',
    withdrawals: 'Withdrawals are temporarily unavailable. Please try again later.',
  },
});

function normalizeSettings(document) {
  const messages = document?.maintenanceMessages || {};
  return {
    walletDepositsEnabled: document?.walletDepositsEnabled === true,
    tournamentPaymentsEnabled: document?.tournamentPaymentsEnabled === true,
    withdrawalsEnabled: document?.withdrawalsEnabled === true,
    maintenanceMessages: {
      walletDeposits: String(messages.walletDeposits || DEFAULT_SETTINGS.maintenanceMessages.walletDeposits),
      tournamentPayments: String(messages.tournamentPayments || DEFAULT_SETTINGS.maintenanceMessages.tournamentPayments),
      withdrawals: String(messages.withdrawals || DEFAULT_SETTINGS.maintenanceMessages.withdrawals),
    },
  };
}

async function getPaymentSafety() {
  const zapupi = getZapUpiConfig();
  let transactionsReady = false;
  try {
    transactionsReady = await supportsMultiDocTransactions();
  } catch (error) {
    console.error('[payments] transaction capability check failed:', error.message);
  }

  const globalGate = isPaymentEnabled();
  const zapupiBlockers = [];
  if (!globalGate) zapupiBlockers.push('Set PAYMENT_ENABLED=true on the backend after go-live approval.');
  if (!transactionsReady) zapupiBlockers.push('MongoDB multi-document transactions are unavailable.');
  if (!zapupi.enabled) zapupiBlockers.push('Set ZAPUPI_ENABLED=true on the backend.');
  if (!zapupi.configured) zapupiBlockers.push('Configure the server-side ZapUPI key.');
  if (!zapupi.productionModeReady) zapupiBlockers.push('ZapUPI is still in test mode on a production server.');
  if (!zapupi.webhookReady) zapupiBlockers.push('Configure the live webhook secret.');
  if (!zapupi.publicBaseUrlReady) zapupiBlockers.push('Configure PUBLIC_BASE_URL as an HTTPS origin.');
  if (!zapupi.webhookIngressReady) {
    zapupiBlockers.push('Verify trusted webhook ingress and set ZAPUPI_WEBHOOK_INGRESS_VERIFIED=true.');
  }
  if (!zapupi.liveCashierReady) {
    zapupiBlockers.push('Verify the live cashier in the ZapUPI dashboard and set ZAPUPI_LIVE_CASHIER_VERIFIED=true.');
  }

  const withdrawalBlockers = [];
  if (!globalGate) withdrawalBlockers.push('Set PAYMENT_ENABLED=true on the backend after go-live approval.');
  if (!transactionsReady) withdrawalBlockers.push('MongoDB multi-document transactions are unavailable.');

  return {
    globalGate,
    transactionsReady,
    zapupiReady: zapupi.ready,
    webhookIngressVerified: zapupi.webhookIngressReady,
    liveCashierVerified: zapupi.liveCashierReady,
    publicBaseUrlReady: zapupi.publicBaseUrlReady,
    zapupiBlockers,
    withdrawalBlockers,
    canEnable: {
      walletDeposits: zapupiBlockers.length === 0,
      tournamentPayments: zapupiBlockers.length === 0,
      withdrawals: withdrawalBlockers.length === 0,
    },
  };
}

async function getPaymentSettings() {
  const document = await PaymentSettings.findOne({ key: 'main' }).lean();
  return normalizeSettings(document);
}

async function getPaymentAvailability() {
  const [settings, safety] = await Promise.all([
    getPaymentSettings(),
    getPaymentSafety(),
  ]);
  const capability = (setting, safe, message, blockers) => ({
    enabled: setting === true && safe === true,
    message: setting === true && safe === true
      ? 'Payments are available.'
      : message || PAYMENT_DISABLED_MESSAGE,
    blockers: setting === true && safe !== true ? blockers : [],
  });
  const capabilities = {
    walletDeposits: capability(
      settings.walletDepositsEnabled,
      safety.canEnable.walletDeposits,
      settings.maintenanceMessages.walletDeposits,
      safety.zapupiBlockers
    ),
    tournamentPayments: capability(
      settings.tournamentPaymentsEnabled,
      safety.canEnable.tournamentPayments,
      settings.maintenanceMessages.tournamentPayments,
      safety.zapupiBlockers
    ),
    withdrawals: capability(
      settings.withdrawalsEnabled,
      safety.canEnable.withdrawals,
      settings.maintenanceMessages.withdrawals,
      safety.withdrawalBlockers
    ),
  };

  return { settings, safety, capabilities };
}

async function getPublicPaymentConfig() {
  const { capabilities } = await getPaymentAvailability();
  const zapupi = getZapUpiConfig();
  const walletDepositsEnabled = capabilities.walletDeposits.enabled === true;
  return {
    success: true,
    enabled: walletDepositsEnabled,
    paymentEnabled: walletDepositsEnabled,
    zapupiReady: walletDepositsEnabled,
    capabilities,
    demoTopupsEnabled: allowDemoWalletCredit(),
    environment: zapupi.env,
    minAmount: zapupi.minAmount,
    maxAmount: zapupi.maxAmount,
    allowedTopupAmounts: zapupi.allowedTopupAmounts,
    currency: zapupi.currency,
    paymentMethod: 'zapupi',
    supportsTournamentPayJoin: capabilities.tournamentPayments.enabled === true,
    message: capabilities.walletDeposits.message,
  };
}

function requirePaymentCapability(name) {
  return async (req, res, next) => {
    try {
      const { capabilities } = await getPaymentAvailability();
      const capability = capabilities[name];
      if (!capability) {
        return res.status(500).json({
          success: false,
          enabled: false,
          code: 'PAYMENT_CAPABILITY_UNKNOWN',
          message: PAYMENT_DISABLED_MESSAGE,
        });
      }
      if (capability.enabled !== true) {
        return res.status(503).json({
          success: false,
          enabled: false,
          code: 'PAYMENT_DISABLED',
          message: capability.message,
        });
      }
      return next();
    } catch (error) {
      console.error('[payments] availability check failed:', error.message);
      return res.status(503).json({
        success: false,
        enabled: false,
        code: 'PAYMENT_CONFIG_UNAVAILABLE',
        message: 'Payment availability could not be verified. Please try again later.',
      });
    }
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeSettings,
  getPaymentSafety,
  getPaymentSettings,
  getPaymentAvailability,
  getPublicPaymentConfig,
  requirePaymentCapability,
};
