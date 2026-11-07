/**
 * Phase 7 — notifications API audit (inbox, filters, read state, deep links, admin send).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');

const BASE = process.env.PHASE7_API_BASE || process.env.PHASE6_API_BASE || 'http://127.0.0.1:5000/api';
const CUSTOMER_EMAIL = process.env.PHASE7_CUSTOMER_EMAIL || 'p6c_mw620mgm@test.local';
const CUSTOMER_PASSWORD = process.env.PHASE7_CUSTOMER_PASSWORD || 'Phase6Pass!23';
const ADMIN_EMAIL = process.env.PHASE7_ADMIN_EMAIL || 'p6admin_mw63ftuq@test.local';
const ADMIN_PASSWORD = process.env.PHASE7_ADMIN_PASSWORD || 'Phase6Pass!23';
const LIFE_TOURNAMENT_ID = process.env.PHASE7_LIFE_TOURNAMENT_ID || '6aeef3479bef495c463f3d0e';
const CANCEL_TOURNAMENT_ID = process.env.PHASE7_CANCEL_TOURNAMENT_ID || '6aeef5089bef495c463f40bc';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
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

function hasDeepLinkFields(n) {
  const screen = n.data?.screen || n.deepLink;
  return Boolean(screen && typeof screen === 'string');
}

function findLifeNotif(notifications, predicate) {
  return notifications.find(
    (n) =>
      String(n.tournamentId) === LIFE_TOURNAMENT_ID &&
      predicate(n)
  );
}

(async () => {
  const health = await fetch(`${BASE}/health`).then((r) => r.json());
  check('API health', health.status === 'OK', health.database);

  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sk-win');

  const unauth = await req('GET', '/notifications');
  check('GET /notifications requires auth', unauth.status === 401);

  const customerLogin = await req('POST', '/auth/login', {
    body: { email: CUSTOMER_EMAIL, password: CUSTOMER_PASSWORD },
  });
  check('Customer login', customerLogin.status === 200, CUSTOMER_EMAIL);
  const customerToken = customerLogin.data?.token;
  const customerId =
    customerLogin.data?.user?.id ||
    customerLogin.data?.user?._id ||
    (await User.findOne({ email: CUSTOMER_EMAIL }))?._id?.toString();

  const adminLogin = await req('POST', '/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  check('Admin login', adminLogin.status === 200, adminLogin.data?.user?.role);
  const adminToken = adminLogin.data?.token;

  // Empty inbox path (fresh user, no notifications)
  const stamp = `p7empty_${Date.now().toString(36)}`;
  const emptyUser = {
    firstName: 'P7',
    lastName: 'Empty',
    username: stamp,
    email: `${stamp}@test.local`,
    phone: `8${String(Date.now()).slice(-9)}`,
    password: CUSTOMER_PASSWORD,
    confirmPassword: CUSTOMER_PASSWORD,
  };
  const reg = await req('POST', '/auth/register', { body: emptyUser });
  check('Register empty-inbox user', reg.status === 201, reg.data?.user?.email);
  const emptyToken = reg.data?.token;
  const emptyUserId = reg.data?.user?.id || reg.data?.user?._id;
  const withWelcome = await req('GET', '/notifications', { token: emptyToken });
  check(
    'Registration seeds welcome system notification',
    withWelcome.status === 200 && (withWelcome.data?.notifications?.length || 0) >= 1,
    `count=${withWelcome.data?.notifications?.length}`
  );
  if (emptyUserId) {
    await Notification.deleteMany({ userId: emptyUserId });
  }
  const emptyList = await req('GET', '/notifications', { token: emptyToken });
  check(
    'Empty inbox returns zero notifications (UI empty-state path)',
    emptyList.status === 200 && Array.isArray(emptyList.data?.notifications) && emptyList.data.notifications.length === 0,
    `count=${emptyList.data?.notifications?.length}`
  );

  const listAll = await req('GET', '/notifications?filter=all', { token: customerToken });
  check('List notifications (all)', listAll.status === 200, `count=${listAll.data?.notifications?.length}`);

  const filters = ['unread', 'tournament', 'wallet', 'results', 'announcements'];
  for (const f of filters) {
    const r = await req('GET', `/notifications?filter=${f}`, { token: customerToken });
    check(`Filter ${f}`, r.status === 200, `count=${r.data?.notifications?.length}`);
  }

  const unreadBefore = await req('GET', '/notifications/unread/count', { token: customerToken });
  check('Unread count endpoint', unreadBefore.status === 200, String(unreadBefore.data?.unreadCount));

  const all = listAll.data?.notifications || [];
  const unreadOnly = all.filter((n) => n.isRead === false);
  const unreadList = await req('GET', '/notifications?filter=unread', { token: customerToken });
  const unreadApi = unreadList.data?.notifications || [];
  check(
    'Unread filter excludes read rows',
    unreadApi.every((n) => n.isRead === false),
    `bad=${unreadApi.filter((n) => n.isRead).length}`
  );

  const lifeJoined = findLifeNotif(all, (n) => n.type === 'tournament' && /joined/i.test(n.title));
  const lifeRoom = findLifeNotif(all, (n) => /room id/i.test(n.title));
  const lifeResults = findLifeNotif(all, (n) => n.type === 'result' && /results published/i.test(n.title));
  const lifePrize = findLifeNotif(all, (n) => n.type === 'wallet' && /winning amount credited/i.test(n.title));

  check('Lifecycle: tournament joined notification', Boolean(lifeJoined), lifeJoined?.title);
  check('Lifecycle: room credentials notification', Boolean(lifeRoom), lifeRoom?.title);
  check('Lifecycle: results published notification', Boolean(lifeResults), lifeResults?.title);
  check('Lifecycle: prize credited notification', Boolean(lifePrize), lifePrize?.title);

  for (const [label, n] of [
    ['joined', lifeJoined],
    ['room', lifeRoom],
    ['results', lifeResults],
    ['prize', lifePrize],
  ]) {
    if (n) {
      check(`Deep link fields (${label})`, hasDeepLinkFields(n), n.data?.screen || n.deepLink);
    }
  }

  if (lifeResults) {
    const expectResults =
      lifeResults.deepLink === 'TournamentResults' || lifeResults.data?.screen === 'TournamentResults';
    check('Results deep link -> TournamentResults', expectResults, lifeResults.data?.screen);
  }
  if (lifePrize) {
    const expectWallet = lifePrize.deepLink === 'MyWallet' || lifePrize.data?.screen === 'MyWallet';
    check('Prize deep link -> MyWallet', expectWallet, lifePrize.data?.screen);
  }

  const cancelRefs = all.filter((n) => String(n.tournamentId) === CANCEL_TOURNAMENT_ID);
  check('Cancel tournament has notifications', cancelRefs.length > 0, `count=${cancelRefs.length}`);

  const markTarget = unreadApi.find((n) => !n.isRead) || unreadOnly[0];
  if (markTarget) {
    const before = Number(unreadBefore.data?.unreadCount);
    const markOne = await req('PUT', `/notifications/${markTarget._id}/read`, { token: customerToken });
    check('Mark one read', markOne.status === 200 && markOne.data?.notification?.isRead === true, markOne.data?.notification?._id);
    const unreadMid = await req('GET', '/notifications/unread/count', { token: customerToken });
    check(
      'Unread count decreases after mark-one',
      Number(unreadMid.data?.unreadCount) === before - 1,
      `${before} -> ${unreadMid.data?.unreadCount}`
    );
  } else {
    check('Mark one read (skipped — no unread)', true, 'no unread in page');
  }

  const markAll = await req('PUT', '/notifications/read/all', { token: customerToken });
  check('Mark all read', markAll.status === 200 && markAll.data?.success === true);
  const unreadAfterAll = await req('GET', '/notifications/unread/count', { token: customerToken });
  check('Unread count zero after read-all', Number(unreadAfterAll.data?.unreadCount) === 0, String(unreadAfterAll.data?.unreadCount));

  const badId = await req('PUT', '/notifications/000000000000000000000000/read', { token: customerToken });
  check('Mark read unknown id -> 404', badId.status === 404);

  const customerAdminSend = await req('POST', '/notifications/admin/send', {
    token: customerToken,
    body: { title: 'Nope', message: 'Nope' },
  });
  check('Admin send blocked for customer', customerAdminSend.status === 403);

  const annTitle = `P7 audit ${Date.now()}`;
  const adminSend = await req('POST', '/notifications/admin/send', {
    token: adminToken,
    body: {
      title: annTitle,
      message: 'Phase 7 announcement test',
      target: 'users',
      userIds: [customerId],
      screen: 'ImportantUpdates',
    },
  });
  check('Admin send to customer', adminSend.status === 200, `sent=${adminSend.data?.sent}`);

  const afterAnn = await req('GET', '/notifications?filter=announcements', { token: customerToken });
  const foundAnn = (afterAnn.data?.notifications || []).find((n) => n.title === annTitle);
  check('Announcement appears in inbox', Boolean(foundAnn), annTitle);
  if (foundAnn) {
    check('Announcement deep link ImportantUpdates', foundAnn.data?.screen === 'ImportantUpdates' || foundAnn.deepLink === 'ImportantUpdates');
  }

  const dupSend = await req('POST', '/notifications/admin/send', {
    token: adminToken,
    body: {
      title: annTitle,
      message: 'second send (unique event key)',
      target: 'users',
      userIds: [customerId],
    },
  });
  check(
    'Admin send allows repeat title (unique eventKey per send)',
    dupSend.status === 200 && Number(dupSend.data?.sent) >= 1,
    `sent=${dupSend.data?.sent}`
  );

  // Restore customer unread state minimal cleanup: mark-all already done

  await mongoose.disconnect();
  console.log(`\nPhase 7 notifications audit: ${failures ? 'FAILED' : 'PASSED'} (${failures} failures)`);
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
