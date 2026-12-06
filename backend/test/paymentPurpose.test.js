const test = require('node:test');
const assert = require('node:assert/strict');
const { hasExpectedPaymentPurpose } = require('../src/utils/paymentPurpose');

test('accepts only a payment whose purpose matches the requested operation', () => {
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'initial' }, 'initial'), true);
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'renewal' }, 'renewal'), true);
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'initial' }, 'renewal'), false);
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'renewal' }, 'initial'), false);
});

test('rejects missing, malformed and unsupported payment purposes', () => {
  assert.equal(hasExpectedPaymentPurpose(null, 'initial'), false);
  assert.equal(hasExpectedPaymentPurpose({}, 'initial'), false);
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'refund' }, 'initial'), false);
  assert.equal(hasExpectedPaymentPurpose({ purpose: 'initial' }, 'refund'), false);
});
