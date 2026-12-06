const test = require('node:test');
const assert = require('node:assert/strict');
const { generateAccessCode, isValidAccessCode } = require('../src/utils/accessCodes');

test('generates six-digit numeric codes and preserves leading zeroes', () => {
  assert.equal(generateAccessCode(() => 7), '000007');
  assert.equal(generateAccessCode(() => 999999), '999999');
});

test('only accepts legacy four-digit or new six-digit numeric codes', () => {
  for (const value of ['0000', '1234', '000000', '123456']) {
    assert.equal(isValidAccessCode(value), true);
  }

  for (const value of ['', '123', '12345', '1234567', '12a4', ' 1234', 123456, null]) {
    assert.equal(isValidAccessCode(value), false);
  }
});
