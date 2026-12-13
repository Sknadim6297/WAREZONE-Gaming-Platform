const request = require('supertest');
const sharp = require('sharp');
const UploadedFile = require('../models/UploadedFile');
const { MAX_BYTES } = require('../services/imageUpload');
const { app: mediaApp } = require('../mediaServer');
const { startTestDatabase, stopTestDatabase, clearDatabase, loadApp } = require('./helpers/testApp');
const { createAdmin } = require('./helpers/factories');

const apiOrigin = 'https://api.example.test';
const mediaOrigin = 'https://media.example.test';
const originalEnv = { ...process.env };
const marker = Buffer.from('phase-one-test-marker');
const pixels = { width: 12, height: 8, channels: 3, background: '#30b060' };
let app;
let token;
let png;

function upload(data, filename = 'photo.png', contentType = 'image/png') {
  return request(app).post('/api/upload').set('Authorization', `Bearer ${token}`)
    .attach('image', data, { filename, contentType });
}

async function seedLegacy(filename, data, mimetype = 'image/png') {
  return UploadedFile.create({ filename, data, mimetype, size: data.length });
}

beforeAll(async () => {
  await startTestDatabase();
  app = loadApp();
  png = await sharp({ create: pixels }).png().toBuffer();
});

beforeEach(async () => {
  process.env.NODE_ENV = 'production';
  process.env.PUBLIC_BASE_URL = apiOrigin;
  process.env.MEDIA_PUBLIC_ORIGIN = mediaOrigin;
  await clearDatabase();
  ({ token } = await createAdmin());
});

afterAll(async () => {
  process.env = originalEnv;
  await stopTestDatabase();
});

test.each([
  ['jpeg', 'jpg'], ['png', 'png'], ['webp', 'webp'], ['gif', 'gif'],
])('re-encodes %s based on content and serves the existing response contract', async (format, ext) => {
  const original = await sharp({ create: pixels }).toFormat(format).toBuffer();
  const { body } = await upload(original, 'picked-photo.bin', 'application/octet-stream').expect(201);
  expect(body.filename).toMatch(new RegExp(`^img_[0-9a-f-]{36}\\.${ext}$`));
  expect(body.path).toBe(`/uploads/${body.filename}`);
  expect(body.url).toBe(`${mediaOrigin}${body.path}`);

  await request(app).get(body.path).expect(302).expect('Location', body.url)
    .expect('Cache-Control', 'no-store').expect('');
  const response = await request(mediaApp).get(body.path).set('Origin', apiOrigin)
    .expect(200).expect('Content-Type', `image/${format}`)
    .expect('X-Content-Type-Options', 'nosniff')
    .expect('X-Frame-Options', 'DENY')
    .expect('Cross-Origin-Resource-Policy', 'cross-origin')
    .expect('Access-Control-Allow-Origin', '*')
    .expect('Cache-Control', 'public, max-age=31536000, immutable')
    .expect('Content-Security-Policy', /sandbox/);
  expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(await sharp(response.body).metadata()).toMatchObject({ format, width: 12, height: 8 });
  await request(mediaApp).head(body.path).expect(200).expect('Content-Type', `image/${format}`);
  const record = await UploadedFile.findOne({ filename: body.filename });
  expect(record.sanitized).toBe(true);
  expect(record.data.equals(response.body)).toBe(true);
});

test.each(['gif', 'webp'])('preserves animation in a supported %s', async (format) => {
  const frames = Buffer.concat([Buffer.alloc(4 * 4 * 3, 20), Buffer.alloc(4 * 4 * 3, 230)]);
  const animated = await sharp(frames, { raw: { width: 4, height: 8, pageHeight: 4, channels: 3 } })
    .toFormat(format, { delay: [120, 230], loop: 2 }).toBuffer();
  const { body } = await upload(animated).expect(201);
  const { body: stored } = await request(mediaApp).get(body.path).expect(200);
  expect(await sharp(stored).metadata()).toMatchObject({ pages: 2, delay: [120, 230], loop: 2 });
});

test('strips EXIF metadata and auto-orients JPEG pixels', async () => {
  const jpeg = await sharp({ create: pixels }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const { body } = await upload(jpeg).expect(201);
  const { body: stored } = await request(mediaApp).get(body.path).expect(200);
  const metadata = await sharp(stored).metadata();
  expect(metadata).toMatchObject({ format: 'jpeg', width: 8, height: 12 });
  expect(metadata.exif).toBeUndefined();
  expect(metadata.orientation).toBeUndefined();
});

test('rejects disguised text, SVG, unsupported images, corruption and appended data', async () => {
  const tiff = await sharp({ create: pixels }).tiff().toBuffer();
  const corrupted = Buffer.from(png);
  corrupted[44] ^= 0xff;
  for (const invalid of [marker, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    tiff, corrupted, png.subarray(0, 32), Buffer.concat([png, marker])]) {
    await upload(invalid).expect(415);
  }
  expect(await UploadedFile.countDocuments()).toBe(0);
});

test('rejects excessive input bytes, dimensions and animation frames', async () => {
  const wide = await sharp({ create: { ...pixels, width: 8193 } }).png().toBuffer();
  const large = await sharp({ create: { ...pixels, width: 4000, height: 3200 } }).png().toBuffer();
  const raw = Buffer.alloc(101 * 3);
  for (let i = 0; i < 101; i += 1) raw[i * 3] = i * 2;
  const animated = await sharp(raw, { raw: { width: 1, height: 101, pageHeight: 1, channels: 3 } })
    .gif({ keepDuplicateFrames: true }).toBuffer();
  expect((await sharp(animated).metadata()).pages).toBe(101);
  for (const oversized of [Buffer.alloc(MAX_BYTES + 1), wide, large, animated]) {
    await upload(oversized).expect(413);
  }
  expect(await UploadedFile.countDocuments()).toBe(0);
});

test('requires auth and exactly one well-formed image part', async () => {
  await request(app).post('/api/upload').attach('image', png, 'photo.png').expect(401);
  const post = () => request(app).post('/api/upload').set('Authorization', `Bearer ${token}`);
  await post().expect(400);
  await post().attach('other', png, 'photo.png').expect(400);
  await post().attach('image', png, 'first.png').attach('image', png, 'second.png').expect(400);
  await post().field('unexpected', 'value').attach('image', png, 'photo.png').expect(400);
  await post().set('Content-Type', 'multipart/form-data').send('bad form').expect(400);
  expect(await UploadedFile.countDocuments()).toBe(0);
  await upload(png).expect(201);
});

test('keeps simultaneous successful uploads unique', async () => {
  const results = await Promise.all([upload(png).expect(201), upload(png).expect(201)]);
  expect(new Set(results.map(({ body }) => body.filename)).size).toBe(2);
  expect(await UploadedFile.countDocuments()).toBe(2);
});

test('re-encodes legacy database and repository images with verified content types', async () => {
  const filename = 'img_123456789.jpeg';
  await seedLegacy(filename, Buffer.concat([png, marker]), 'text/plain');
  const { body } = await request(mediaApp).get(`/uploads/${filename}`).expect(200)
    .expect('Cache-Control', 'public, max-age=300').expect('Content-Type', 'image/png');
  expect(body.includes(marker)).toBe(false);
  expect((await sharp(body).metadata()).format).toBe('png');
  await request(mediaApp).get('/uploads/img_1788529041424.jpeg').expect(200)
    .expect('Content-Type', 'image/jpeg');
});

test('blocks unsafe legacy content, unexpected paths and all API calls on the media origin', async () => {
  await seedLegacy('img_12345.png', marker);
  await seedLegacy('img_12345.html', marker, 'text/html');
  for (const path of ['/uploads/img_12345.png', '/uploads/img_12345.html',
    '/uploads/%2e%2e%2fimg_12345.png', '/uploads/img_99999.png', '/uploads/deep/img_12345.png']) {
    await request(mediaApp).get(path).expect(404).expect('X-Content-Type-Options', 'nosniff').expect('');
  }
  await request(app).get('/uploads/img_12345.html').expect(404).expect('');
  await request(mediaApp).post('/api/upload').expect(404);
  await request(mediaApp).get('/admin').expect(404);
});

test.each([apiOrigin, 'http://media.example.test', 'https://media.example.test/path'])(
  'fails closed in production with invalid media origin (%s)', async (origin) => {
    process.env.MEDIA_PUBLIC_ORIGIN = origin;
    await upload(png).expect(503);
    await request(app).get('/uploads/img_12345.png').expect(503).expect('');
  }
);

test('serves uploads same-origin when MEDIA_PUBLIC_ORIGIN is unset (Hostinger)', async () => {
  delete process.env.MEDIA_PUBLIC_ORIGIN;
  const { body } = await upload(png).expect(201);
  expect(body.url).toBe(`${apiOrigin}${body.path}`);
  await request(app).get(body.path).expect(200)
    .expect('Content-Type', 'image/png').expect('X-Content-Type-Options', 'nosniff');
});

test('retains safe same-origin preview for unconfigured local development', async () => {
  process.env.NODE_ENV = 'development';
  delete process.env.RENDER;
  delete process.env.MEDIA_PUBLIC_ORIGIN;
  const { body } = await upload(png).expect(201);
  expect(body.url).toBe(`${apiOrigin}${body.path}`);
  await request(app).get(body.path).expect(200)
    .expect('Content-Type', 'image/png').expect('X-Content-Type-Options', 'nosniff');
});
