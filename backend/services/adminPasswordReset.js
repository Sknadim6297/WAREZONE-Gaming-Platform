const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { isProductionRuntime } = require('../config/payments');
const { runInTransactionIfSupported } = require('./mongoTxn');
const AdminPasswordReset = require('../models/AdminPasswordReset');
const User = require('../models/User');
const { deliverOtp } = require('./otpDelivery');

const OTP_TTL_MS = 10 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function generateOtp() {
  return String(crypto.randomInt(100000, 999999));
}

function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function hashValue(value) {
  return bcrypt.hash(String(value), 10);
}

async function compareHash(value, hash) {
  return bcrypt.compare(String(value), hash);
}

function shouldExposeDebugOtp() {
  return !isProductionRuntime();
}

async function consumePasswordReset(record, user, password) {
  const hash = await bcrypt.hash(password, 10);
  const { result } = await runInTransactionIfSupported(async (session) => {
    const claim = await AdminPasswordReset.updateOne({
      _id: record._id, userId: user._id, used: false, verified: true,
      resetTokenExpiresAt: { $gt: new Date() },
    }, { $set: { used: true } }, { session });
    if (claim.modifiedCount !== 1) return false;
    const update = await User.updateOne({ _id: user._id, role: user.role }, {
      $set: { password: hash, authProvider: user.authProvider === 'google' ? 'google' : 'local' },
      $inc: { authVersion: 1 },
    }, { session });
    if (update.matchedCount !== 1) throw new Error('Password reset account changed');
    await AdminPasswordReset.updateMany({ email: record.email, used: false }, { $set: { used: true } }, { session });
    return true;
  });
  return result;
}

/** @deprecated use deliverOtp from otpDelivery — kept for older admin-only callers */
async function deliverAdminOtp(email, otp) {
  return deliverOtp({ email, otp, channel: 'email' });
}

module.exports = {
  OTP_TTL_MS,
  RESET_TOKEN_TTL_MS,
  MAX_ATTEMPTS,
  generateOtp,
  generateResetToken,
  hashValue,
  compareHash,
  deliverAdminOtp,
  shouldExposeDebugOtp,
  consumePasswordReset,
};
