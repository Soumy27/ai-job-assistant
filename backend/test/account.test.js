// Account deletion and Gmail disconnect — hermetic: in-memory DB, no Google.
process.env.JWT_SECRET = 'test_secret_for_ci';
process.env.DATABASE_URL = '';
process.env.GEMINI_API_KEY = '';

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const app = require('../app');
const { saveGoogleToken, getGoogleToken } = require('../db');

const email = `delete_${Date.now()}@example.com`;
let token;
let userId;

const auth = () => ({ Authorization: `Bearer ${token}` });

test('setup: register, sign in, add data', async () => {
  await request(app).post('/api/auth/register').send({ name: 'Del Tester', email, password: 'abcd' });
  const login = await request(app).post('/api/auth/login').send({ email, password: 'abcd' });
  token = login.body.token;
  userId = login.body.userid;
  const add = await request(app).post('/api/applications').set(auth()).send({ company: 'Acme', role: 'Engineer' });
  assert.strictEqual(add.status, 201);
});

test('moving an application to another stage persists', async () => {
  const list = await request(app).get('/api/applications').set(auth());
  const id = list.body.applications[0].id;
  const res = await request(app).patch(`/api/applications/${id}`).set(auth()).send({ status: 'Interviewing' });
  assert.strictEqual(res.status, 200);
  const after = await request(app).get('/api/applications').set(auth());
  assert.strictEqual(after.body.applications[0].status, 'Interviewing');
});

test('an unknown stage is rejected', async () => {
  const list = await request(app).get('/api/applications').set(auth());
  const id = list.body.applications[0].id;
  const res = await request(app).patch(`/api/applications/${id}`).set(auth()).send({ status: 'Ghosted' });
  assert.strictEqual(res.status, 400);
});

test('disconnecting Gmail forgets the stored token', async () => {
  // Not a real Google token: revoke is best-effort, and its failure must not
  // stop the local token from being cleared.
  await saveGoogleToken(userId, 'fake-refresh-token');
  const res = await request(app).post('/api/gmail/disconnect').set(auth());
  assert.strictEqual(res.status, 200);
  assert.strictEqual(await getGoogleToken(userId), null);
});

test('account deletion requires the password', async () => {
  const missing = await request(app).delete('/api/auth/account').set(auth()).send({});
  assert.strictEqual(missing.status, 400);
  const wrong = await request(app).delete('/api/auth/account').set(auth()).send({ password: 'nope' });
  assert.strictEqual(wrong.status, 403);
  const still = await request(app).post('/api/auth/login').send({ email, password: 'abcd' });
  assert.strictEqual(still.status, 200, 'a wrong password must not delete anything');
});

test('account deletion requires a session', async () => {
  const res = await request(app).delete('/api/auth/account').send({ password: 'abcd' });
  assert.strictEqual(res.status, 401);
});

test('deleting the account removes the user and their data', async () => {
  const res = await request(app).delete('/api/auth/account').set(auth()).send({ password: 'abcd' });
  assert.strictEqual(res.status, 200);

  const login = await request(app).post('/api/auth/login').send({ email, password: 'abcd' });
  assert.strictEqual(login.status, 404);
  assert.strictEqual(global.mockApps?.[userId], undefined);
  assert.strictEqual(global.mockDB?.[userId], undefined);
});
