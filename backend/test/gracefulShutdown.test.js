const test = require('node:test');
const assert = require('node:assert/strict');
const {
  startMembershipReminderScheduler,
  stopMembershipReminderScheduler,
} = require('../src/services/membershipReminders');
const {
  startMembershipEmailRetryScheduler,
  stopMembershipEmailRetryScheduler,
} = require('../src/services/membershipEmail');

test('background schedulers can be stopped safely before starting', async () => {
  await stopMembershipReminderScheduler();
  await stopMembershipEmailRetryScheduler();
});

test('background scheduler start and stop are idempotent', async () => {
  startMembershipReminderScheduler();
  startMembershipReminderScheduler();
  startMembershipEmailRetryScheduler();
  startMembershipEmailRetryScheduler();
  await stopMembershipReminderScheduler();
  await stopMembershipReminderScheduler();
  await stopMembershipEmailRetryScheduler();
  await stopMembershipEmailRetryScheduler();
});
