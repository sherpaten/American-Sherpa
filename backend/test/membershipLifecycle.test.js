const test = require('node:test');
const assert = require('node:assert/strict');
const { isMembershipActive } = require('../src/utils/membershipLifecycle');

const now = new Date('2026-12-06T12:00:00.000Z');
function member(status, subscriptionStatus, fields = {}) {
  return { status, subscription: {
    status: subscriptionStatus,
    currentPeriodEnd: new Date('2026-12-07T12:00:00.000Z'),
    cancellationEffectiveAt: null,
    ...fields,
  } };
}

test('active paid membership is eligible before paid-through date', () => {
  assert.equal(isMembershipActive(member('active', 'active'), now), true);
});
test('active membership is not eligible at or after paid-through date', () => {
  assert.equal(isMembershipActive(member('active', 'active', { currentPeriodEnd: now }), now), false);
});
test('scheduled cancellation remains eligible until its effective date', () => {
  assert.equal(isMembershipActive(member('cancellation_scheduled', 'cancellation_scheduled', {
    currentPeriodEnd: new Date('2026-11-01T00:00:00.000Z'),
    cancellationEffectiveAt: new Date('2026-12-07T12:00:00.000Z'),
  }), now), true);
});
test('scheduled cancellation is not eligible at its effective date', () => {
  assert.equal(isMembershipActive(member('cancellation_scheduled', 'cancellation_scheduled', {
    cancellationEffectiveAt: now,
  }), now), false);
});
test('deactivated and suspended records never pass, even with future dates', () => {
  assert.equal(isMembershipActive(member('deactivated', 'deactivated'), now), false);
  assert.equal(isMembershipActive(member('suspended', 'active'), now), false);
});
test('inconsistent status pairs and missing or invalid dates fail closed', () => {
  assert.equal(isMembershipActive(member('active', 'cancellation_scheduled', {
    cancellationEffectiveAt: new Date('2026-12-07T12:00:00.000Z'),
  }), now), false);
  assert.equal(isMembershipActive(member('active', 'active', { currentPeriodEnd: null }), now), false);
  assert.equal(isMembershipActive(member('active', 'active', { currentPeriodEnd: 'not-a-date' }), now), false);
  assert.equal(isMembershipActive(null, now), false);
});
