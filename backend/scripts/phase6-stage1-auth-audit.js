/**
 * Phase 6 Stage 1 — isolated auth API audit (no production balance changes).
 * Creates a unique customer, validates error paths, verifies DB fields.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../models/User');

const BASE = process.env.PHASE6_API_BASE || 'http://127.0.0.1:5000/api';
const stamp = Date.now().toString(36);
const customer = {
  firstName: 'Phase6',
  lastName: 'Customer',
  username: `p6c_${stamp}`,
  email: `p6c_${stamp}@test.local`,
  phone: `9${String(Date.now()).slice(-9)}`,
  password: 'Phase6Pass!23',
};

async function req(path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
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

  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  check('API health', health.status === 'OK', health.database);

  // Validation: missing fields
  let r = await req('/auth/register', { email: 'x@y.com' });
  check('Register rejects missing username/password', r.status === 400);

  r = await req('/auth/register', {
    ...customer,
    username: 'ab',
  });
  check('Register rejects short username', r.status === 400, r.data?.error);

  r = await req('/auth/register', {
    ...customer,
    email: 'not-an-email',
  });
  check('Register rejects invalid email', r.status === 400, r.data?.error);

  r = await req('/auth/register', {
    ...customer,
    phone: '12345',
  });
  check('Register rejects invalid mobile', r.status === 400, r.data?.error);

  r = await req('/auth/register', {
    ...customer,
    password: '123',
  });
  check('Register rejects weak password', r.status === 400, r.data?.error);

  r = await req('/auth/register', {
    ...customer,
    confirmPassword: 'different',
  });
  check('Register rejects password mismatch when confirm sent', r.status === 400, r.data?.error);

  // Success
  r = await req('/auth/register', customer);
  check('Register success', r.status === 201, r.data?.user?.email);
  const token = r.data?.token;
  check('Register returns JWT', Boolean(token));
  check('Default role is user', r.data?.user?.role === 'user', r.data?.user?.role);
  check(
    'Initial wallet balance 0',
    Number(r.data?.user?.wallet?.balance) === 0,
    String(r.data?.user?.wallet?.balance)
  );

  // Duplicate
  const dup = await req('/auth/register', customer);
  check('Duplicate email blocked', dup.status === 400, dup.data?.error);

  // Login wrong password
  r = await req('/auth/login', { email: customer.email, password: 'WrongPass!' });
  check('Login rejects wrong password', r.status === 401 || r.status === 400, String(r.status));

  // Unknown account
  r = await req('/auth/login', { email: `missing_${stamp}@test.local`, password: customer.password });
  check('Login rejects unknown account', r.status === 401 || r.status === 400 || r.status === 404);

  // Correct login
  r = await req('/auth/login', { email: customer.email, password: customer.password });
  check('Login success', r.status === 200, r.data?.user?.username);
  const loginToken = r.data?.token;

  // Suspended
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');
  const dbUser = await User.findOne({ email: customer.email });
  check('DB user created', Boolean(dbUser), dbUser?._id?.toString());
  check('DB role user', dbUser?.role === 'user');
  check('DB wallet 0', Number(dbUser?.wallet?.balance) === 0);

  dbUser.status = 'suspended';
  await dbUser.save();
  r = await req('/auth/login', { email: customer.email, password: customer.password });
  check('Login blocks suspended', r.status === 403 || r.status === 401, `${r.status} ${r.data?.error || ''}`);

  dbUser.status = 'banned';
  await dbUser.save();
  r = await req('/auth/login', { email: customer.email, password: customer.password });
  check('Login blocks banned', r.status === 403 || r.status === 401, `${r.status} ${r.data?.error || ''}`);
  check(
    'Banned message has no undefined',
    !String(r.data?.error || '').includes('undefined'),
    r.data?.error
  );

  dbUser.status = 'active';
  await dbUser.save();
  r = await req('/auth/login', { email: customer.email, password: customer.password });
  check('Login works after reactivation', r.status === 200);

  // Expired JWT: craft token with past exp
  const jwt = require('jsonwebtoken');
  const expired = jwt.sign(
    { userId: dbUser._id.toString(), v: dbUser.authVersion || 0 },
    process.env.JWT_SECRET || 'your-secret-key',
    { expiresIn: -10 }
  );
  const profileRes = await fetch(`${BASE}/users/profile`, {
    headers: { Authorization: `Bearer ${expired}` },
  });
  check('Expired JWT rejected on profile', profileRes.status === 401 || profileRes.status === 403);

  // Valid token profile
  const okProfile = await fetch(`${BASE}/users/profile`, {
    headers: { Authorization: `Bearer ${loginToken || token}` },
  });
  check('Valid JWT can load profile', okProfile.status === 200, String(okProfile.status));

  console.log('\nCUSTOMER_EMAIL=' + customer.email);
  console.log('CUSTOMER_PASSWORD=' + customer.password);
  console.log('CUSTOMER_USERNAME=' + customer.username);
  console.log(`STAGE1_API_FAILURES=${failures}`);
  await mongoose.disconnect();
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
