/* global require */
const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidMemberPassword, normalizeMemberEmail } = require('../src/utils/memberPasswords');

test('validates backup passwords without silently truncating UTF-8 or whitespace', () => {
  assert.equal(isValidMemberPassword('A unique long passphrase'), true);
  assert.equal(isValidMemberPassword('  Keep spaces in my phrase  '), true);
  assert.equal(isValidMemberPassword('a'.repeat(72)), true);
  assert.equal(isValidMemberPassword('漢'.repeat(24)), true);
  for (const value of [undefined, null, {}, 123, '', 'short password', ' '.repeat(20), 'a'.repeat(73), '漢'.repeat(25), '😀'.repeat(14)]) {
    assert.equal(isValidMemberPassword(value), false);
  }
});

test('normalizes only valid bounded email addresses for member login', () => {
  assert.equal(normalizeMemberEmail(' MEMBER@EXAMPLE.TEST '), 'member@example.test');
  for (const value of [null, [], '2125550100', 'a@b', 'a b@example.com', 'a'.repeat(250) + '@example.com']) {
    assert.equal(normalizeMemberEmail(value), '');
  }
});
