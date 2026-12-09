import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../worker/index.js';
import { openDatabase, privateFiles } from '../server/storage.mjs';
import { png, upload, request } from './helpers.mjs';

test('independent email OTP is single-use and preserves a private wardrobe across service restarts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'weatherfit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const delivery = new Map();
  const storage = () => ({ DB: openDatabase(join(root, 'weatherfit.sqlite')), BUCKET: privateFiles(join(root, 'objects')) });
  const env = {
    ...storage(), AUTH_LEGACY_ENABLED: '0', AUTH_EMAIL_ENABLED: '1',
    AUTH_CODE_SECRET: 'test-only-' + 'a'.repeat(32),
    async SEND_LOGIN_CODE(contact, code) { delivery.set(contact, code); }
  };
  let app = createApp();
  let cookie;
  const call = (path, init = {}) => {
    const req = request(path, { ...init, user: init.user ?? null });
    if (init.cookie) req.headers.set('Cookie', init.cookie);
    return app.fetch(req, env);
  };
  const otp = (operation, email, extra = {}) => call('/api/auth/' + operation, {
    method: 'POST', json: { channel: 'email', identifier: email, ...extra }
  });
  assert.deepEqual(await (await call('/api/auth/status')).json(), {
    channels: { email: true, phone: false }, legacy: false, platformSignedIn: false
  });
  assert.equal((await call('/api/me', { user: 'spoofed' })).status, 401);
  const alice = 'alice@example.test';
  assert.equal((await otp('start', alice)).status, 200);
  const code = delivery.get(alice);
  assert.match(code, /^\d{6}$/);
  const wrong = code === '000000' ? '000001' : '000000';
  assert.equal((await otp('verify', alice, { code: wrong })).status, 400);
  const responses = await Promise.all([otp('verify', alice, { code }), otp('verify', alice, { code })]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 400]);
  const setCookie = responses.find(response => response.ok).headers.get('Set-Cookie');
  assert.match(setCookie, /HttpOnly; Secure; SameSite=Lax/);
  cookie = setCookie.split(';')[0];
  assert.equal((await call('/api/profile', { method: 'POST', cookie,
    json: { displayName: '验收用户', city: 'hangzhou', style: '简约自然' } })).status, 200);
  const created = await call('/api/garments', { method: 'POST', cookie, body: upload() });
  assert.equal(created.status, 201);
  const { garment } = await created.json();
  env.DB.close();
  Object.assign(env, storage());
  app = createApp();
  const downloaded = await call(garment.image, { cookie });
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png);

  const bob = 'bob@example.test';
  await otp('start', bob);
  const bobSession = await otp('verify', bob, { code: delivery.get(bob) });
  const bobCookie = bobSession.headers.get('Set-Cookie').split(';')[0];
  await call('/api/profile', { method: 'POST', cookie: bobCookie,
    json: { displayName: '其他用户', city: 'hangzhou', style: '简约自然' } });
  assert.equal((await call(garment.image, { cookie: bobCookie })).status, 404);
  const uploadKey = crypto.randomUUID();
  const retryUpload = (session) => {
    const req = request('/api/garments', { method: 'POST', user: null, body: upload('弱网重试上衣') });
    req.headers.set('Cookie', session);
    req.headers.set('X-WeatherFit-Upload', uploadKey);
    return app.fetch(req, env);
  };
  const attempts = await Promise.all([retryUpload(cookie), retryUpload(cookie)]);
  assert.deepEqual(attempts.map(item => item.status).sort(), [200, 201]);
  const results = await Promise.all(attempts.map(item => item.json()));
  assert.equal(results[0].garment.id, results[1].garment.id);
  const bobRetry = await retryUpload(bobCookie);
  assert.equal(bobRetry.status, 201);
  assert.notEqual((await bobRetry.json()).garment.id, results[0].garment.id);
  assert.equal((await (await call('/api/garments', { cookie })).json()).garments.length, 2);
  assert.equal((await call('/api/auth/signout', { method: 'POST', cookie })).status, 200);
  assert.equal((await call('/api/me', { cookie })).status, 401);
  env.DB.close();
});

test('guest mode replaces login with isolated browser sessions', async (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const env = { DB: db, BUCKET: privateFiles('unused'), WEATHERFIT_GUEST_MODE: '1', AUTH_LEGACY_ENABLED: '0' };
  const app = createApp();
  function call(path, { cookie, ...options } = {}) {
    const req = request(path, { user: null, ...options });
    if (cookie) req.headers.set('Cookie', cookie);
    return app.fetch(req, env);
  }
  const guestPath = '/api/auth/guest';
  assert.equal((await (await call('/api/auth/status')).json()).guestMode, true);
  assert.equal((await call('/api/auth/start', { method: 'POST' })).status, 404);
  assert.equal((await call(guestPath, { method: 'POST', origin: 'https://other.test' })).status, 403);
  assert.equal((await call('/api/me', { cookie: '__Host-weatherfit_guest=' + 'a'.repeat(64) })).status, 401);
  async function openGuest() {
    const response = await call(guestPath, { method: 'POST' });
    assert.equal(response.status, 201);
    const setCookie = response.headers.get('Set-Cookie');
    assert.match(setCookie, /^__Host-weatherfit_guest=[a-f0-9]{64}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
    return setCookie.split(';')[0];
  }
  const alice = await openGuest();
  const bob = await openGuest();
  const me = async cookie => (await (await call('/api/me', { cookie })).json()).user;
  const aliceId = (await me(alice)).id;
  assert.notEqual(aliceId, (await me(bob)).id);
  const repeated = await call(guestPath, { method: 'POST', cookie: alice });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.headers.get('Set-Cookie'), null);
  assert.equal((await call('/api/profile', { method: 'POST', cookie: alice,
    json: { displayName: '访客甲', city: 'hangzhou', style: '简约自然' } })).status, 200);
  assert.equal((await me(alice)).displayName, '访客甲');
  assert.equal((await me(bob)).created, false);
  assert.equal((await me(alice)).id, aliceId);
});
