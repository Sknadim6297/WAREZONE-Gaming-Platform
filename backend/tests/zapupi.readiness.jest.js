const request = require('supertest');
const PaymentOrder = require('../models/PaymentOrder');
const WalletTransaction = require('../models/WalletTransaction');
const User = require('../models/User');
const { createUser } = require('./helpers/factories');
const { startTestDatabase, stopTestDatabase, clearDatabase, loadApp } = require('./helpers/testApp');

const originalEnv = { ...process.env };
let app;
let user;
let token;
let order;
let gateway;

beforeAll(async () => {
  await startTestDatabase();
  app = loadApp();
  await Promise.all([PaymentOrder.init(), WalletTransaction.init()]);
});

beforeEach(async () => {
  await clearDatabase();
  Object.assign(process.env, {
    PAYMENT_ENABLED: 'true', ZAPUPI_ENABLED: 'true', ZAPUPI_ENV: 'cashier',
    ZAPUPI_KEY: 'fixture-only', ZAPUPI_WEBHOOK_SECRET: 'fixture-edge',
    PUBLIC_BASE_URL: 'https://api.example.test',
  });
  ({ user, token } = await createUser({ balance: 25 }));
  order = await PaymentOrder.create({ orderId: 'FIXTURE1', userId: user._id, amount: 100, status: 'PENDING' });
  gateway = jest.spyOn(global, 'fetch').mockImplementation(async () => {
    throw new Error('Unexpected fixture network call');
  });
});

afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  process.env = originalEnv;
  await stopTestDatabase();
});

const status = (auth = token) => request(app).get('/api/payments/zapupi/status/' + order.orderId)
  .set('Authorization', 'Bearer ' + auth);

function provider(fields = {}) {
  gateway.mockImplementation(async (url, options) => {
    expect(url).toBe('https://pay.zapupi.com/api/order-status');
    expect(JSON.parse(options.body)).toEqual({ zap_key: 'fixture-only', order_id: order.orderId });
    return new Response(JSON.stringify({ status: 'success', data: {
      order_id: order.orderId, status: 'Success', amount: '100.00', pay_amount: '100.00',
      txn_id: 'PROVIDER_FIXTURE1', environment: 'cashier', ...fields,
    } }));
  });
}

test('concurrent callbacks and polls create one ledger and apply one credit', async () => {
  provider();
  const callback = () => request(app).post('/api/payments/zapupi/webhook')
    .set('x-zapupi-webhook-secret', 'fixture-edge')
    .send({ order_id: order.orderId, status: 'Failed', amount: '50.00' });
  const responses = await Promise.all([status(), status(), callback(), callback()]);
  expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200]);
  expect((await User.findById(user._id)).wallet.balance).toBe(125);
  expect(await WalletTransaction.countDocuments({ paymentOrderId: order._id })).toBe(1);
  expect((await PaymentOrder.findById(order._id)).walletCredited).toBe(true);
});

test('provider order creation persists ownership and uses documented request fields', async () => {
  process.env.ZAPUPI_CASHIER_ID = 'fixture-cashier';
  gateway.mockImplementation(async (url, options) => {
    expect(url).toBe('https://pay.zapupi.com/api/create-order');
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ zap_key: 'fixture-only', amount: '100', cashier_id: 'fixture-cashier',
      webhook_url: 'https://api.example.test/api/payments/zapupi/webhook' });
    expect((await PaymentOrder.findOne({ orderId: body.order_id })).userId.toString()).toBe(user.id);
    return new Response(JSON.stringify({ status: 'success', order_id: body.order_id,
      payment_url: 'https://pay.zapupi.com/pay/fixture' }));
  });
  await request(app).post('/api/payments/zapupi/create-qr').set('Authorization', 'Bearer ' + token)
    .send({ amount: 100 }).expect(200);
});

test.each([
  [{ status: 'Failed' }, 'FAILED'],
  [{ status: 'Pending' }, 'PENDING'],
  [{ status: 'Timeout' }, 'EXPIRED'],
  [{ pay_amount: '99.99' }, 'PENDING'],
  [{ pay_amount: null }, 'PENDING'],
  [{ currency: 'USD' }, 'PENDING'],
  [{ order_id: 'OTHER_ORDER' }, 'PENDING'],
  [{ environment: 'test', txn_id: 'DUMMY1' }, 'PENDING'],
])('provider response %j yields %s without credit', async (fields, expected) => {
  provider(fields);
  const res = await status();
  expect(res.body.status).toBe(expected);
  expect((await User.findById(user._id)).wallet.balance).toBe(25);
});

test('untrusted callback, another user, and disabled cancellation cannot mutate orders', async () => {
  await request(app).post('/api/payments/zapupi/webhook')
    .send({ order_id: order.orderId, status: 'Success' }).expect(200);
  const other = await createUser();
  await status(other.token).expect(404);
  process.env.PAYMENT_ENABLED = 'false';
  await request(app).post('/api/payments/zapupi/cancel/' + order.orderId)
    .set('Authorization', 'Bearer ' + token).expect(503);
  expect(gateway).not.toHaveBeenCalled();
  expect((await PaymentOrder.findById(order._id)).status).toBe('PENDING');
});

test('provider outage retries webhook without accepting payload success', async () => {
  await request(app).post('/api/payments/zapupi/webhook')
    .set('x-zapupi-webhook-secret', 'fixture-edge')
    .send({ order_id: order.orderId, status: 'Success' }).expect(503);
  expect(await WalletTransaction.countDocuments()).toBe(0);
});

test('wallet write failure rolls back ledger and credited flag', async () => {
  provider();
  jest.spyOn(User, 'findByIdAndUpdate').mockRejectedValueOnce(new Error('fixture failure'));
  await status().expect(502);
  expect(await WalletTransaction.countDocuments({ paymentOrderId: order._id })).toBe(0);
  expect((await PaymentOrder.findById(order._id)).walletCredited).toBe(false);
  expect((await User.findById(user._id)).wallet.balance).toBe(25);
  await status().expect(200);
  expect((await User.findById(user._id)).wallet.balance).toBe(125);
});

test('paid solo tournament fulfillment commits one seat and ledger without debiting wallet', async () => {
  const { createBrTournament } = require('./helpers/factories');
  const Participant = require('../models/TournamentParticipant');
  const Tournament = require('../models/Tournament');
  const { tournament } = await createBrTournament({ entryFee: 100 });
  await PaymentOrder.updateOne({ _id: order._id }, { $set: {
    purpose: 'tournament_entry', tournamentId: tournament._id,
    metadata: { joinKind: 'solo', slotNumber: 1, gamingUsername: 'Fixture Player', gamingUID: '12345' },
  } });
  provider();
  const results = await Promise.all([status(), status()]);
  expect(results.map((res) => res.status)).toEqual([200, 200]);
  expect((await PaymentOrder.findById(order._id)).tournamentJoined).toBe(true);
  expect((await Tournament.findById(tournament._id)).currentParticipants).toBe(1);
  expect(await Participant.countDocuments({ tournamentId: tournament._id, userId: user._id })).toBe(1);
  expect(await WalletTransaction.countDocuments({ paymentOrderId: order._id, type: 'tournament_entry' })).toBe(1);
  expect((await User.findById(user._id)).wallet.balance).toBe(25);
});

test('concurrent withdrawals cannot reserve the same balance twice', async () => {
  const withdraw = () => request(app).post('/api/wallet/withdraw')
    .set('Authorization', 'Bearer ' + token).send({ amount: 25 });
  const responses = await Promise.all([withdraw(), withdraw()]);
  expect(responses.map((res) => res.status).sort()).toEqual([200, 400]);
  expect(await WalletTransaction.countDocuments({ userId: user._id, type: 'withdraw' })).toBe(1);
  expect((await User.findById(user._id)).wallet.balance).toBe(0);
});
