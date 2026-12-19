/* global require */
const test = require('node:test');
const assert = require('node:assert/strict');
const { passwordRecoveryHash, hashesMatch } = require('../src/utils/passwordRecovery');

test('verification code hashes are keyed and bound to the account, email and challenge', () => {
  const secret = 'test-secret-for-hmac';
  const hash = passwordRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044202');
  assert.equal(hashesMatch(hash, passwordRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044202')), true);
  for (const changed of [
    passwordRecoveryHash(secret, 'member-b', 'challenge-a', 'a@example.test', '044202'),
    passwordRecoveryHash(secret, 'member-a', 'challenge-b', 'a@example.test', '044202'),
    passwordRecoveryHash(secret, 'member-a', 'challenge-a', 'b@example.test', '044202'),
    passwordRecoveryHash(secret, 'member-a', 'challenge-a', 'a@example.test', '044203'),
    passwordRecoveryHash('other-secret', 'member-a', 'challenge-a', 'a@example.test', '044202'),
  ]) assert.equal(hashesMatch(hash, changed), false);
  assert.equal(hashesMatch(null, hash), false);
});
