/* global require, process */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { MongoClient, ObjectId } = require('mongodb');

test('member passwords: signup, authentication, verified setup, sessions, admin revocation and private hashes', {
  skip: process.env.RUN_MONGO_INTEGRATION !== '1', timeout: 120000,
}, async (t) => {
  const client = new MongoClient('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  const db = client.db('riptides_password_' + crypto.randomBytes(8).toString('hex'));
  let server;
  const saved = {};
  const env = { JWT_SECRET: 'ci-only-member-password-secret-32-bytes-minimum', BREVO_API_KEY: 'fake-key', MEMBERSHIP_EMAIL_FROM: 'RipTides Test <sender@example.test>' };
  for (const [key, val] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = val; }
  const httpFetch = globalThis.fetch;
  const emails = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    emails.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: 'ci-password-' + emails.length }) };
  });
  try {
    await client.connect();
    const members = db.collection('members');
    await members.createIndex({ email: 1 }, { unique: true });
    const database = require('../src/config/database');
    t.mock.method(database, 'getDatabase', () => db);
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    require('../src/membership').mountMembershipRoutes(app);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    // Vary only the synthetic test proxy IP to exercise the shared persistent
    // account throttle independently of the IP limit.
    let ip = 1;
    async function call(method, path, status, body, token) {
      const response = await httpFetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '192.0.2.' + ip++, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json();
      assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(data));
      assert.ok(!JSON.stringify(data).includes('memberPasswordHash'), 'no credential hash returned');
      return data;
    }
    const portal = '/member-portal';
    const login = (status, fields) => call('POST', portal + '/access', status, fields);
    const change = (status, token, fields) => call('POST', portal + '/password', status, fields, token);
    const password = 'A separate long passphrase';
    const replacement = 'A different private passphrase';
    const signup = { fullName: 'Test Backup Member', email: 'member@example.test', phone: '2125550100', planId: 'discount_monthly' };
    await call('POST', '/members/register', 400, { ...signup, password: 'short' });
    const registered = (await call('POST', '/members/register', 201, { ...signup, password })).member;
    assert.equal(registered.hasPassword, true);
    assert.equal(registered.password, undefined);
    const record = await members.findOne({ email: signup.email });
    assert.equal(await bcrypt.compare(password, record.memberPasswordHash), true);
    assert.ok(!JSON.stringify(emails).includes(password));
    const passwordLogin = await login(200, { identifier: signup.email, password });
    const pinLogin = await login(200, { identifier: signup.phone, accessCode: registered.accessCode });
    assert.equal(passwordLogin.member.membershipId, pinLogin.member.membershipId);
    await login(400, { identifier: signup.email, password, accessCode: registered.accessCode });
    await change(401, undefined, { accessCode: registered.accessCode, newPassword: replacement });
    // Password change with current PIN works when the password is forgotten.
    const changed = await change(200, pinLogin.token, { accessCode: registered.accessCode, newPassword: replacement });
    await call('GET', portal + '/me', 401, undefined, passwordLogin.token);
    await call('GET', portal + '/me', 401, undefined, pinLogin.token);
    await call('GET', portal + '/me', 200, undefined, changed.token);
    await login(401, { identifier: signup.email, password });
    // Changing credential type or phone/email does not bypass account backoff.
    await login(429, { identifier: signup.phone, accessCode: registered.accessCode });
    await new Promise(resolve => setTimeout(resolve, 1100));
    await login(200, { identifier: signup.phone, password: replacement });
    // Legacy PIN-only registrations are unchanged, and setup needs the PIN.
    const legacy = { ...signup, email: 'legacy@example.test', phone: '2125550101' };
    const old = (await call('POST', '/members/register', 201, legacy)).member;
    assert.equal(old.hasPassword, false);
    const oldLogin = await login(200, { identifier: legacy.email, accessCode: old.accessCode });
    const wrong = old.accessCode === '000000' ? '111111' : '000000';
    await change(401, oldLogin.token, { accessCode: wrong, newPassword: password });
    await new Promise(resolve => setTimeout(resolve, 1100));
    const enrolled = await change(200, oldLogin.token, { accessCode: old.accessCode, newPassword: password });
    assert.equal(enrolled.member.hasPassword, true);
    await login(200, { identifier: legacy.email, password });
    const admin = { _id: new ObjectId(), role: 'admin', isActive: true, name: 'Test Admin' };
    const staff = { _id: new ObjectId(), role: 'staff', isActive: true, name: 'Test Staff' };
    await db.collection('users').insertMany([admin, staff]);
    function dashboardToken(actor) {
      return jwt.sign({}, env.JWT_SECRET, { subject: actor._id.toString(), issuer: 'riptides-membership-api', audience: 'riptides-membership-dashboard', expiresIn: '1h' });
    }
    for (const actor of [admin, staff]) {
      const token = dashboardToken(actor);
      await call('GET', '/members', 200, undefined, token);
      await call('GET', '/members/' + record._id, 200, undefined, token);
    }
    await call('POST', '/members/' + record._id + '/access-code', 403, {}, dashboardToken(staff));
    const reset = await call('POST', '/members/' + record._id + '/access-code', 200, {}, dashboardToken(admin));
    assert.equal((await members.findOne({ _id: record._id })).memberPasswordHash, undefined);
    await call('GET', portal + '/me', 401, undefined, changed.token);
    assert.equal((await login(200, { identifier: signup.email, accessCode: reset.accessCode })).member.hasPassword, false);
    await login(401, { identifier: signup.email, password: replacement });
  } finally {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await db.dropDatabase().catch(() => {});
    await client.close();
    for (const [key, val] of Object.entries(saved)) {
      if (val === undefined) delete process.env[key]; else process.env[key] = val;
    }
  }
});
