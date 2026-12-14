const CAPABILITY_NAMES = [
  'walletDeposits',
  'tournamentPayments',
  'withdrawals',
];

export const PAYMENT_DISABLED_MESSAGE =
  'Payments are temporarily unavailable. Please try again later.';

export const WITHDRAW_DISABLED_MESSAGE =
  'Withdrawals are temporarily unavailable. Please try again later.';

export const TESTING_ADD_HINT =
  'Demo wallet credits are enabled for this environment.';

export function createUnavailablePaymentConfig(message = PAYMENT_DISABLED_MESSAGE) {
  const capabilities = {};
  for (const name of CAPABILITY_NAMES) {
    capabilities[name] = { enabled: false, message };
  }
  return {
    success: false,
    loaded: false,
    enabled: false,
    paymentEnabled: false,
    zapupiReady: false,
    demoTopupsEnabled: false,
    capabilities,
    message,
  };
}

export function normalizePaymentConfig(config) {
  if (!config || config.success !== true || !config.capabilities) {
    return createUnavailablePaymentConfig();
  }
  const capabilities = {};
  for (const name of CAPABILITY_NAMES) {
    const item = config.capabilities[name];
    capabilities[name] = {
      enabled: item?.enabled === true,
      message: typeof item?.message === 'string' && item.message.trim()
        ? item.message
        : PAYMENT_DISABLED_MESSAGE,
    };
  }
  return {
    ...config,
    loaded: true,
    enabled: capabilities.walletDeposits.enabled,
    paymentEnabled: capabilities.walletDeposits.enabled,
    zapupiReady: capabilities.walletDeposits.enabled,
    demoTopupsEnabled: config.demoTopupsEnabled === true,
    capabilities,
    message: capabilities.walletDeposits.message,
  };
}

let runtimePaymentConfig = createUnavailablePaymentConfig();

export function setPaymentConfiguration(config) {
  runtimePaymentConfig = normalizePaymentConfig(config);
  return runtimePaymentConfig;
}

export function getPaymentConfiguration() {
  return runtimePaymentConfig;
}

export function isPaymentEnabled(capability = 'walletDeposits', config = runtimePaymentConfig) {
  return config?.capabilities?.[capability]?.enabled === true;
}

export function isDemoTopupsEnabled(config = runtimePaymentConfig) {
  return config?.demoTopupsEnabled === true;
}

export function getPaymentMessage(capability = 'walletDeposits', config = runtimePaymentConfig) {
  const message = config?.capabilities?.[capability]?.message;
  return typeof message === 'string' && message.trim()
    ? message
    : PAYMENT_DISABLED_MESSAGE;
}

export function getPaymentDisabledError(kind = 'walletDeposits') {
  const capability = kind === 'withdraw' ? 'withdrawals' : kind;
  const err = new Error(getPaymentMessage(capability));
  err.code = 'PAYMENT_DISABLED';
  return err;
}
