const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseSender,
  encryptPayload,
  decryptPayload,
  getRetryDelayMs,
  MAX_ATTEMPTS,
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
