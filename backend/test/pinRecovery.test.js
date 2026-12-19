/* global require */
const test = require('node:test');
const assert = require('node:assert/strict');
const { isNewPin, pinRecoveryHash, hashesMatch } = require('../src/utils/pinRecovery');

test('new PIN accepts six numeric digits, including leading zeros, but rejects obvious patterns', () => {
  assert.equal(isNewPin('043726'), true);
  assert.equal(isNewPin('739182'), true);
  for (const value of ['1234', '123456', '654321', '111111', '121212', '123123', 'abc123', 739182, '739182 ', null]) {
    assert.equal(isNewPin(value), false);
  }
});

test('verification code hashes are keyed and bound to the account, email and challenge', () => {
  const secret = 'test-secret-for-hmac';
  const hash = pinRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044202');
  assert.equal(hashesMatch(hash, pinRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044202')), true);
  for (const changed of [
    pinRecoveryHash(secret, 'member-b', 'challenge-a', 'a@example.test', '044202'),
    pinRecoveryHash(secret, 'member-a', 'challenge-b', 'a@example.test', '044202'),
    pinRecoveryHash(secret, 'member-a', 'challenge-a', 'b@example.test', '044202'),
    pinRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044203'),
    pinRecoveryHash('other-secret', 'member-a', 'challenge-a', 'a@example.test', '044202'),
  ]) assert.equal(hashesMatch(hash, changed), false);
  assert.equal(hashesMatch(null, hash), false);
});
