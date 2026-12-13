const request = require('supertest');
const {
  startTestDatabase,
  stopTestDatabase,
  clearDatabase,
  loadApp,
} = require('./helpers/testApp');
const { createUser, createAdmin, signToken } = require('./helpers/factories');
const User = require('../models/User');

describe('Auth security', () => {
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
  });

  test('register + login works', async () => {
    const email = `reg_${Date.now()}@example.com`;
    const username = `reg_${Date.now()}`;
    const reg = await request(app).post('/api/auth/register').send({
      username,
      email,
      password: 'Secret123',
      confirmPassword: 'Secret123',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();

    const login = await request(app).post('/api/auth/login').send({
      email,
      password: 'Secret123',
    });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
  });

  test('non-admin cannot access admin user list', async () => {
    const { token } = await createUser();
    const res = await request(app)
      .get('/api/admin/all')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  test('admin can access admin user list', async () => {
    const { token } = await createAdmin();
    const res = await request(app)
      .get('/api/admin/all?page=1&limit=5')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  test('admin/test requires admin auth', async () => {
    const open = await request(app).get('/api/tournaments/admin/test');
    expect(open.status).toBe(401);

    const { token } = await createUser();
    const userHit = await request(app)
      .get('/api/tournaments/admin/test')
      .set('Authorization', `Bearer ${token}`);
    expect(userHit.status).toBe(403);

    const admin = await createAdmin();
    const ok = await request(app)
      .get('/api/tournaments/admin/test')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(ok.status).toBe(200);
  });

  test('password authVersion invalidates old JWT', async () => {
    const { user, token } = await createUser();
    const oldToken = token;

    user.authVersion = 1;
    await user.save();

    const res = await request(app)
      .get('/api/users/profile')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(res.status).toBe(401);

    const fresh = await User.findById(user._id);
    const newToken = signToken(fresh);
    const ok = await request(app)
      .get('/api/users/profile')
      .set('Authorization', `Bearer ${newToken}`);
    expect(ok.status).toBe(200);
  });
});
