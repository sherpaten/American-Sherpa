/* global require, process */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { MongoClient, ObjectId } = require('mongodb');

test('email/password-only login: signup, one-time migration, expiry, roles, sessions and private hashes', {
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
    const signup = { fullName: 'Test Member', email: 'member@example.test', phone: '2125550100', planId: 'discount_monthly' };
    const setup = (status, fields) => call('POST', portal + '/setup-password', status, fields);
    const me = (status, token) => call('GET', portal + '/me', status, undefined, token);
    const pause = () => new Promise(resolve => setTimeout(resolve, 1100));
    await call('POST', '/members/register', 400, signup);
    await call('POST', '/members/register', 400, { ...signup, password: 'short' });
    const registered = (await call('POST', '/members/register', 201, { ...signup, password })).member;
    assert.equal(registered.hasPassword, true);
    assert.equal(registered.password, undefined);
    assert.equal(registered.accessCode, undefined);
    assert.equal(registered.setupCode, undefined);
    const record = await members.findOne({ email: signup.email });
    assert.equal(await bcrypt.compare(password, record.memberPasswordHash), true);
    assert.equal(record.accessCodeHash, undefined);
    assert.ok(!JSON.stringify(emails).includes(password));
    const login1 = await login(200, { email: signup.email, password });
    assert.equal(login1.member.membershipId, registered.membershipId);
    await login(400, { identifier: signup.phone, password });
    await login(400, { email: signup.email, accessCode: '123456' });
    await change(401, undefined, { password, newPassword: replacement });
    const changed = await change(200, login1.token, { password, newPassword: replacement });
    await me(401, login1.token);
    await me(200, changed.token);
    await login(401, { email: signup.email, password });
    await login(429, { email: signup.email.toUpperCase(), password: replacement });
    await pause();
    await login(200, { email: signup.email, password: replacement });

    // A legacy account can exchange its old PIN exactly once, not sign in.
    const legacyPin = '4926';
    const legacy = { _id: new ObjectId(), membershipId: 'CI-LEGACY', fullName: 'Existing Member', email: 'legacy@example.test', phone: '2125550101', accessCodeHash: await bcrypt.hash(legacyPin, 12), status: 'active', payments: [{ amount: 30, status: 'confirmed' }] };
    await members.insertOne(legacy);
    const legacySession = jwt.sign({ type: 'member', accessCodeUpdatedAt: null }, env.JWT_SECRET, { subject: legacy._id.toString(), issuer: 'riptides-membership-api', audience: 'riptides-member-portal', expiresIn: '1h' });
    await me(401, legacySession);
    await login(400, { email: legacy.email, accessCode: legacyPin });
    await setup(401, { email: legacy.email, code: '0000', newPassword: password });
    await pause();
    await setup(200, { email: legacy.email, code: legacyPin, newPassword: password });
    const previous = await members.findOne({ _id: legacy._id });
    assert.equal(previous.accessCodeHash, undefined);
    assert.equal(previous.membershipId, legacy.membershipId);
    assert.deepEqual(previous.payments, legacy.payments);
    await setup(401, { email: legacy.email, code: legacyPin, newPassword: replacement });
    await pause();
    assert.equal((await login(200, { email: legacy.email, password })).member.membershipId, legacy.membershipId);

    // A PIN from the former dual-login system must not overwrite an existing password.
    const stalePin = '492617';
    await members.updateOne({ _id: record._id }, { $set: { accessCodeHash: await bcrypt.hash(stalePin, 12) } });
    await setup(401, { email: signup.email, code: stalePin, newPassword: password });
    await pause();
    await login(200, { email: signup.email, password: replacement });
    const admin = { _id: new ObjectId(), role: 'admin', isActive: true, name: 'Test Admin' };
    const staff = { _id: new ObjectId(), role: 'staff', isActive: true, name: 'Test Staff' };
    await db.collection('users').insertMany([admin, staff]);
    function dashboardToken(actor) {
      return jwt.sign({}, env.JWT_SECRET, { subject: actor._id.toString(), issuer: 'riptides-membership-api', audience: 'riptides-membership-dashboard', expiresIn: '1h' });
    }
    const staffToken = dashboardToken(staff);
    const adminToken = dashboardToken(admin);
    for (const token of [adminToken, staffToken]) {
      await call('GET', '/members', 200, undefined, token);
      await call('GET', '/members/' + record._id, 200, undefined, token);
    }
    await call('PATCH', '/members/' + record._id, 403, { email: 'changed@example.test' }, staffToken);
    await call('PATCH', '/members/' + record._id, 200, { phone: '2125550199', email: signup.email }, staffToken);
    const offline = { ...signup, email: 'offline@example.test', phone: '2125550102' };
    await call('POST', '/members/register-staff', 401, offline);
    const invited = (await call('POST', '/members/register-staff', 201, offline, staffToken)).member;
    assert.match(invited.setupCode, /^[0-9]{6}$/);
    assert.equal(invited.hasPassword, false);
    const invitedRecord = await members.findOne({ email: offline.email });
    assert.ok(invitedRecord.accessCodeExpiresAt > new Date());
    assert.ok(!emails.filter(mail => mail.subject.includes('New RipTides')).some(mail => mail.textContent.includes(invited.setupCode)));
    await members.updateOne({ _id: invitedRecord._id }, { $set: { accessCodeExpiresAt: new Date(Date.now() - 1000) } });
    await setup(401, { email: offline.email, code: invited.setupCode, newPassword: password });
    await call('POST', '/members/' + record._id + '/access-code', 403, {}, staffToken);
    const reset = await call('POST', '/members/' + record._id + '/access-code', 200, {}, adminToken);
    assert.match(reset.setupCode, /^[0-9]{6}$/);
    const resetRecord = await members.findOne({ _id: record._id });
    assert.equal(resetRecord.memberPasswordHash, undefined);
    assert.ok(resetRecord.accessCodeExpiresAt > new Date());
    await me(401, changed.token);
    await setup(200, { email: signup.email, code: reset.setupCode, newPassword: password });
    await setup(401, { email: signup.email, code: reset.setupCode, newPassword: replacement });
    await pause();
    const latest = await login(200, { email: signup.email, password });
    await call('PATCH', '/members/' + record._id, 200, { email: 'newlogin@example.test' }, adminToken);
    await me(401, latest.token);
    await login(200, { email: 'newlogin@example.test', password });

  } finally {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await db.dropDatabase().catch(() => {});
    await client.close();
    for (const [key, val] of Object.entries(saved)) {
      if (val === undefined) delete process.env[key]; else process.env[key] = val;
    }
  }
});
