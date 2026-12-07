const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone } = require('../src/utils/phoneNumbers');

test('normalizes common US formats to one E.164 value', () => {
  assert.equal(normalizePhone('(212) 555-0100'), '+12125550100');
  assert.equal(normalizePhone('212-555-0100'), '+12125550100');
  assert.equal(normalizePhone('1 212 555 0100'), '+12125550100');
  assert.equal(normalizePhone('+1 (212) 555-0100'), '+12125550100');
});

test('normalizes international numbers with explicit country codes', () => {
  assert.equal(normalizePhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('0044 20 7946 0958'), '+442079460958');
});

test('rejects ambiguous local international numbers and malformed input', () => {
  for (const value of ['', '1234567', '020 7946 0958', '1234567890123456', '+0123456789', 'call-me', 1234567890, null]) {
    assert.throws(() => normalizePhone(value));
  }
});
