const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseSender,
  encryptPayload,
  decryptPayload,
  getRetryDelayMs,
  MAX_ATTEMPTS,
  deliverOutboxRecord,
  retryFilter,
  manualRetryFilter,
} = require('../src/services/membershipEmail');

const previousSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = 'test-jwt-secret-that-is-at-least-32-bytes-long';

test('parses a named sender and a plain sender address', () => {
  assert.deepEqual(parseSender('RipTides <mail@example.com>'), {
    name: 'RipTides', email: 'mail@example.com',
  });
  assert.deepEqual(parseSender('mail@example.com'), {
    name: 'RipTides Membership', email: 'mail@example.com',
  });
});

test('encrypts email content at rest and decrypts it for delivery', () => {
  const payload = {
    to: ['member@example.com'],
    subject: 'Your membership update',
    text: 'Private membership information',
  };
  const encrypted = encryptPayload(payload);
  assert.equal(JSON.stringify(encrypted).includes('Private membership information'), false);
  assert.deepEqual(decryptPayload(encrypted), payload);
});

test('authenticated encryption rejects tampered payloads', () => {
  const encrypted = encryptPayload({ to: ['member@example.com'], subject: 'Hello', text: 'secret' });
  encrypted.data = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptPayload(encrypted));
});

test('email retry delays are bounded by the configured attempt sequence', () => {
  assert.equal(getRetryDelayMs(1), 5 * 60 * 1000);
  assert.equal(getRetryDelayMs(2), 30 * 60 * 1000);
  assert.equal(MAX_ATTEMPTS, 3);
});

test.after(() => {
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});

test('single-attempt recovery email really reaches the provider and is marked sent', async (t) => {
  const now = new Date();
  const payload = { to: ['member@example.com'], subject: 'Verification', text: 'Test code' };
  let calls = 0;
  const oldKey = process.env.BREVO_API_KEY;
  const oldFrom = process.env.MEMBERSHIP_EMAIL_FROM;
  process.env.BREVO_API_KEY = 'fake-test-key';
  process.env.MEMBERSHIP_EMAIL_FROM = 'sender@example.com';
  t.after(() => {
    if (oldKey === undefined) delete process.env.BREVO_API_KEY; else process.env.BREVO_API_KEY = oldKey;
    if (oldFrom === undefined) delete process.env.MEMBERSHIP_EMAIL_FROM; else process.env.MEMBERSHIP_EMAIL_FROM = oldFrom;
  });
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return { ok: true, json: async () => ({ messageId: 'test-provider-id' }) };
  });
  const collection = {
    async findOneAndUpdate(filter, update, options) {
      assert.deepEqual(filter, { _id: 'id', status: 'queued', attempts: 0 });
      assert.equal(options.returnDocument, 'after');
      return { _id: 'id', attempts: 1, allowRetry: false, retryable: false, encryptedPayload: encryptPayload(payload) };
    },
    async updateOne(filter, update) {
      assert.equal(filter.status, 'sending');
      assert.equal(update.$set.status, 'sent');
      assert.equal(update.$set.providerMessageId, 'test-provider-id');
      assert.equal(update.$unset.encryptedPayload, '');
      return { modifiedCount: 1 };
    },
  };
  const result = await deliverOutboxRecord(collection, 'id', true);
  assert.equal(calls, 1);
  assert.equal(result.messageId, 'test-provider-id');
  assert.equal(retryFilter(now).allowRetry, true);
  assert.equal(manualRetryFilter('id', now).allowRetry, true);
});

test('initial claim failure cannot be reported as successful email delivery', async () => {
  const collection = { findOneAndUpdate: async () => null };
  await assert.rejects(deliverOutboxRecord(collection, 'id', true), /could not be claimed/);
  assert.equal(await deliverOutboxRecord(collection, 'id'), null);
});
