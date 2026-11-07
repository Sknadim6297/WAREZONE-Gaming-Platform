/**
 * Phase 7 — customer forgot-password / OTP / reset / login audit (API only).
 * Re-runnable: registers a unique p7otp_* user unless PHASE7_OTP_EMAIL is set.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const AdminPasswordReset = require('../models/AdminPasswordReset');
const adminReset = require('../services/adminPasswordReset');

const BASE = process.env.PHASE7_API_BASE || 'http://127.0.0.1:5000/api';
const stamp = Date.now().toString(36);
const START_PASSWORD = process.env.PHASE7_OTP_START_PASSWORD || 'P7Start!Pass99';
const NEW_PASSWORD = process.env.PHASE7_OTP_NEW_PASSWORD || 'P7Reset!NewPass44';

const fixedEmail = String(process.env.PHASE7_OTP_EMAIL || '').trim().toLowerCase();
const testUser = {
  firstName: 'P7',
  lastName: 'OTP',
  username: fixedEmail ? `p7otp_reuse_${stamp}` : `p7otp_${stamp}`,
  email: fixedEmail || `p7otp_${stamp}@test.local`,
  password: fixedEmail ? NEW_PASSWORD : START_PASSWORD,
};

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function post(path, body, token) {
  return jsonFetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function pass(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  return ok;
}

(async () => {
  let failures = 0;
  const check = (name, ok, detail) => {
    if (!pass(name, ok, detail)) failures += 1;
  };

  const health = await jsonFetch(`${BASE}/health`);
  check('API health', health.data?.status === 'OK', health.data?.database);

  if (!fixedEmail) {
    const reg = await post('/auth/register', testUser);
    check('Register isolated p7otp user', reg.status === 201, reg.data?.user?.email);
    check('Register returns JWT', Boolean(reg.data?.token));
  } else {
    const loginProbe = await post('/auth/login', { email: testUser.email, password: testUser.password });
    check('Reuse existing p7otp user login', loginProbe.status === 200, testUser.email);
  }

  const email = testUser.email;
  const startPass = fixedEmail ? testUser.password : START_PASSWORD;

  const missing = await post('/auth/forgot-password', { identifier: `missing_${stamp}@test.local`, channel: 'email' });
  check('Forgot-password unknown account 404', missing.status === 404, missing.data?.error);

  const forgot = await post('/auth/forgot-password', { identifier: email, channel: 'email' });
  check('Forgot-password returns 200', forgot.status === 200);
  const debugOtp = forgot.data?.debugOtp ? String(forgot.data.debugOtp) : '';
  check(
    'debugOtp exposed when SMTP unset / non-production',
    debugOtp.length === 6,
    debugOtp || forgot.data?.message
  );

  const badOtp = await post('/auth/verify-otp', { email, otp: '000000' });
  check('Invalid OTP rejected', badOtp.status === 400, badOtp.data?.error);

  const verify = await post('/auth/verify-otp', { email, otp: debugOtp });
  check('Valid OTP verifies', verify.status === 200, verify.data?.message);
  check('Reset token issued', Boolean(verify.data?.resetToken));

  const reset = await post('/auth/reset-password', {
    email,
    resetToken: verify.data.resetToken,
    password: NEW_PASSWORD,
    confirmPassword: NEW_PASSWORD,
  });
  check('Reset password success', reset.status === 200, reset.data?.message);

  const oldLogin = await post('/auth/login', { email, password: startPass });
  check('Login rejects old password', oldLogin.status === 400, oldLogin.data?.error);

  const newLogin = await post('/auth/login', { email, password: NEW_PASSWORD });
  check('Login with new password', newLogin.status === 200);
  const sessionToken = newLogin.data?.token;
  check('Login returns JWT', Boolean(sessionToken));

  const profile = await jsonFetch(`${BASE}/users/profile`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  check('Profile with session JWT', profile.status === 200, profile.data?.email);

  const fpA = await post('/auth/forgot-password', { identifier: email, channel: 'email' });
  const otpA = String(fpA.data?.debugOtp || '');
  const fpB = await post('/auth/forgot-password', { identifier: email, channel: 'email' });
  const otpB = String(fpB.data?.debugOtp || '');
  check('Resend issues new OTP', fpB.status === 200 && otpB.length === 6 && otpB !== otpA, `A=${otpA} B=${otpB}`);

  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');

  const activeResets = await AdminPasswordReset.countDocuments({ email, used: false });
  check('Resend replaces prior reset row', activeResets === 1, String(activeResets));
  const latestReset = await AdminPasswordReset.findOne({ email, used: false }).sort({ createdAt: -1 });
  const staleOk = latestReset
    ? !(await adminReset.compareHash(otpA, latestReset.otpHash))
    : false;
  check('Previous OTP hash not active after resend (DB)', staleOk);

  const dbUserPre = await User.findOne({ email });
  const otpExpired = adminReset.generateOtp();
  await AdminPasswordReset.deleteMany({ email, used: false });
  await AdminPasswordReset.create({
    email,
    userId: dbUserPre._id,
    otpHash: await adminReset.hashValue(otpExpired),
    otpExpiresAt: new Date(Date.now() - 60_000),
    channel: 'email',
  });
  const expiredOtp = await post('/auth/verify-otp', { email, otp: otpExpired });
  check('Expired OTP rejected', expiredOtp.status === 400, expiredOtp.data?.error);

  const dbUser = await User.findOne({ email });
  check('DB user still exists after reset flow', Boolean(dbUser));
  const hashOk = dbUser ? await bcrypt.compare(NEW_PASSWORD, dbUser.password) : false;
  check('DB password hash matches new password', hashOk);

  console.log('\nOTP_TEST_EMAIL=' + email);
  console.log('OTP_TEST_PASSWORD=' + NEW_PASSWORD);
  console.log('UI_FORGOT_PASSWORD=AuthScreen → Forgot Password link → ForgotPasswordModal');
  console.log('UI_LOGOUT=AccountScreen → Logout (AuthContext clears AsyncStorage token/user/userRole)');
  console.log(`PHASE7_OTP_FAILURES=${failures}`);

  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
