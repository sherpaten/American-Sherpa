/* global require, process */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { ObjectId, MongoClient } = require('mongodb');

test('Password recovery: verified email, request limits, attempts, expiry, concurrent reset and session invalidation', {
  skip: process.env.RUN_MONGO_INTEGRATION !== '1', timeout: 120000,
}, async (t) => {
  const client = new MongoClient('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  const db = client.db('riptides_password_recovery_' + crypto.randomBytes(8).toString('hex'));
  let server;
  const saved = {};
  const env = { JWT_SECRET: 'ci-only-membership-secret-at-least-32-bytes', BREVO_API_KEY: 'fake-key', MEMBERSHIP_EMAIL_FROM: 'RipTides Test <sender@example.test>' };
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  const httpFetch = globalThis.fetch;
  const emails = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    emails.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: 'ci-pin-' + emails.length }) };
  });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(fn) {
    for (let i = 0; i < 100; i++) { const result = await fn(); if (result) return result; await sleep(50); }
    throw new Error('Timed out waiting for test email');
  }
  try {
    await client.connect();
    const database = require('../src/config/database');
    t.mock.method(database, 'getDatabase', () => db);
    const { issuePasswordChallenge } = require('../src/utils/passwordRecovery');
    const app = express(); app.use(express.json());
    require('../src/membership').mountMembershipRoutes(app);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/api/member-portal';
    async function call(method, path, body, token) {
      const response = await httpFetch(base + path, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, data: await response.json() };
    }
    async function expect(method, path, status, body, token) {
      const result = await call(method, path, body, token);
      assert.equal(result.status, status, method + ' ' + path + ': ' + JSON.stringify(result.data));
      return result.data;
    }
    const members = db.collection('members');
    const recovery = db.collection('member_password_recovery');
    const initialPin = '492617';
    const newPassword = 'A different long member passphrase';
    const hash = await bcrypt.hash(initialPin, 12);
    const password = 'A separate backup passphrase';
    const memberPasswordHash = await bcrypt.hash(password, 12);
    const member = { _id: new ObjectId(), membershipId: 'CI-PIN-1', fullName: 'Test Member', email: 'member@example.test', accessCodeHash: hash, memberPasswordHash,
      accessCodeUpdatedAt: new Date('2026-01-01T00:00:00Z'), status: 'active', payments: [{ amount: 30, currency: 'USD', status: 'confirmed' }] };
    const other = { ...member, _id: new ObjectId(), membershipId: 'CI-PIN-2', email: 'other@example.test' };
    await members.insertMany([member, other]);
    const oldSession = (await expect('POST', '/access', 200, { email: member.email, password })).token;
    delete process.env.BREVO_API_KEY;
    await expect('POST', '/recover-password/request', 503, { email: member.email });
    await expect('POST', '/recover-pin/request', 410, { email: member.email });
    process.env.BREVO_API_KEY = env.BREVO_API_KEY;
    const unmatched = await expect('POST', '/recover-password/request', 200, { email: 'unknown@example.test' });
    const requested = await expect('POST', '/recover-password/request', 200, { email: ' MEMBER@EXAMPLE.TEST ' });
    assert.deepEqual(requested, unmatched);
    const mail = await until(() => emails.find((entry) => entry.subject.includes('password reset')));
    await until(() => db.collection('membership_email_outbox').findOne({ subject: mail.subject, status: 'sent' }));
    const code = mail.textContent.match(/code is: (\d{6})/)[1];
    assert.equal(mail.to[0].email, member.email);
    assert.equal((await recovery.findOne({ _id: member._id })).codeHash.length, 64);
    await expect('POST', '/recover-password/request', 200, { email: member.email });
    await sleep(80);
    assert.equal(emails.length, 1, 'resend cooldown prevented a second email');
    const wrong = code === '000000' ? '111111' : '000000';
    await expect('POST', '/recover-password/reset', 400, { email: member.email, code: wrong, newPassword });
    await expect('POST', '/recover-password/reset', 400, { email: member.email, code, newPassword: 'short' });
    const attempts = await recovery.findOne({ _id: member._id });
    assert.equal(attempts.attempts, 1);
    const outcomes = await Promise.all([
      call('POST', '/recover-password/reset', { email: member.email, code, newPassword }),
      call('POST', '/recover-password/reset', { email: member.email, code, newPassword }),
    ]);
    assert.deepEqual(outcomes.map((x) => x.status).sort(), [200, 400]);
    const updated = await members.findOne({ _id: member._id });
    assert.equal(await bcrypt.compare(newPassword, updated.memberPasswordHash), true);
    assert.equal(await bcrypt.compare(password, updated.memberPasswordHash), false);
    assert.equal(updated.accessCodeHash, undefined);
    assert.equal(updated.membershipId, member.membershipId);
    assert.deepEqual(updated.payments, member.payments);
    assert.equal((await recovery.findOne({ _id: member._id })).codeHash, undefined);
    await expect('GET', '/me', 401, undefined, oldSession);
    const newSession = (await expect('POST', '/access', 200, { email: member.email, password: newPassword })).token;
    assert.equal((await expect('GET', '/me', 200, undefined, newSession)).member.membershipId, member.membershipId);
    await expect('POST', '/access', 401, { email: member.email, password });
    await expect('POST', '/recover-password/reset', 400, { email: member.email, code, newPassword });

    // Only one concurrent request may create the next challenge for a member.
    const issued = await Promise.all([issuePasswordChallenge(recovery, other, env.JWT_SECRET), issuePasswordChallenge(recovery, other, env.JWT_SECRET)]);
    const challenge = issued.find(Boolean);
    assert.equal(issued.filter(Boolean).length, 1);
    const different = challenge.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await expect('POST', '/recover-password/reset', 400, { email: other.email, code: different, newPassword });
    await expect('POST', '/recover-password/reset', 400, { email: other.email, code: challenge.code, newPassword });
    assert.equal((await recovery.findOne({ _id: other._id })).attempts, 5);
    await recovery.deleteOne({ _id: other._id });
    const expired = await issuePasswordChallenge(recovery, other, env.JWT_SECRET, new Date(Date.now() - 11 * 60_000));
    await expect('POST', '/recover-password/reset', 400, { email: other.email, code: expired.code, newPassword });
    await recovery.deleteOne({ _id: other._id });
    const stale = await issuePasswordChallenge(recovery, other, env.JWT_SECRET);
    await members.updateOne({ _id: other._id }, { $set: { accessCodeUpdatedAt: new Date() } });
    await expect('POST', '/recover-password/reset', 400, { email: other.email, code: stale.code, newPassword });
    assert.equal(await bcrypt.compare(password, (await members.findOne({ _id: other._id })).memberPasswordHash), true);
    // Persist the three-per-window request limit even after a consumed code.
    await recovery.deleteOne({ _id: other._id });
    const now = Date.now();
    for (let i = 0; i < 3; i++) assert.ok(await issuePasswordChallenge(recovery, other, env.JWT_SECRET, new Date(now + i * 61_000)));
    assert.equal(await issuePasswordChallenge(recovery, other, env.JWT_SECRET, new Date(now + 3 * 61_000)), null);
  } finally {
    if (server) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); });
    await db.dropDatabase().catch(() => {}); await client.close();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
