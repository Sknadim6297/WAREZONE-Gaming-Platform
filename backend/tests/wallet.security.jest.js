const request = require('supertest');
const {
  startTestDatabase,
  stopTestDatabase,
  clearDatabase,
  loadApp,
} = require('./helpers/testApp');
const { createUser, createCoinPack } = require('./helpers/factories');
const User = require('../models/User');
const {
  allowDemoWalletCredit,
  isProductionRuntime,
} = require('../config/payments');

describe('Wallet security containment', () => {
  let app;

  beforeAll(async () => {
    await startTestDatabase();
    app = loadApp();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DUMMY_TOPUP = 'false';
    process.env.PAYMENT_ENABLED = 'false';
    delete process.env.RENDER;
  });

  test('buy-pack never credits wallet without payment', async () => {
    const { user, token } = await createUser({ balance: 10 });
    const pack = await createCoinPack({ coins: 500, priceInr: 99 });

    const res = await request(app)
      .post('/api/wallet/buy-pack')
      .set('Authorization', `Bearer ${token}`)
      .send({ packId: pack._id.toString() });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('PAYMENT_DISABLED');
    expect(res.body.success).toBe(false);

    const fresh = await User.findById(user._id);
    expect(fresh.wallet.balance).toBe(10);
  });

  test('dummy topup blocked when ALLOW_DUMMY_TOPUP is false', async () => {
    const { user, token } = await createUser({ balance: 10 });
    const res = await request(app)
      .post('/api/wallet/topup')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 100 });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEMO_TOPUP_DISABLED');
    const fresh = await User.findById(user._id);
    expect(fresh.wallet.balance).toBe(10);
  });

  test('dummy topup blocked in production even if ALLOW_DUMMY_TOPUP=true', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_DUMMY_TOPUP = 'true';
    expect(isProductionRuntime()).toBe(true);
    expect(allowDemoWalletCredit()).toBe(false);

    const { user, token } = await createUser({ balance: 10 });
    const res = await request(app)
      .post('/api/wallet/topup')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 100 });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEMO_TOPUP_DISABLED');
    const fresh = await User.findById(user._id);
    expect(fresh.wallet.balance).toBe(10);
  });

  test('dummy topup allowed only with explicit non-prod opt-in', async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DUMMY_TOPUP = 'true';
    process.env.PAYMENT_ENABLED = 'false';

    const { user, token } = await createUser({ balance: 10 });
    const res = await request(app)
      .post('/api/wallet/topup')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 100 });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const fresh = await User.findById(user._id);
    expect(fresh.wallet.balance).toBe(110);
  });
});
