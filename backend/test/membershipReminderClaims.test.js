const test = require('node:test');
const assert = require('node:assert/strict');
const {
  claimReminder,
  markReminderSent,
  markReminderFailed,
  getReminderClaimId,
  MAX_ATTEMPTS,
} = require('../src/services/membershipReminderClaims');

function createMemoryCollection() {
  const records = new Map();
  return {
    records,
    async updateOne(filter, update) {
      const record = records.get(filter._id);
      if (!record) return { matchedCount: 0, modifiedCount: 0 };
      if (filter.attempts) {
        const isExpiredSending = record.status === 'sending' && record.leaseUntil <= filter.$or[0].leaseUntil.$lte;
        const isRetryableFailure = record.status === 'failed' && record.retryAfter <= filter.$or[1].retryAfter.$lte;
        if (record.attempts >= filter.attempts.$lt || !(isExpiredSending || isRetryableFailure)) {
          return { matchedCount: 0, modifiedCount: 0 };
        }
      } else {
        for (const [key, value] of Object.entries(filter)) {
          if (record[key] !== value) return { matchedCount: 0, modifiedCount: 0 };
        }
      }
      Object.assign(record, update.$set);
      if (update.$inc) record.attempts += update.$inc.attempts;
      if (update.$unset) for (const key of Object.keys(update.$unset)) delete record[key];
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async insertOne(record) {
      if (records.has(record._id)) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      records.set(record._id, record);
      return { insertedId: record._id };
    },
  };
}

const fixedNow = new Date('2026-12-07T00:00:00.000Z');
const input = { memberId: 'member-123', reminderKey: '2026-12-14', now: fixedNow };

test('only one concurrent worker can claim a member/date reminder', async () => {
  const collection = createMemoryCollection();
  const results = await Promise.all([
    claimReminder(collection, input),
    claimReminder(collection, input),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(collection.records.size, 1);
  assert.equal([...collection.records.values()][0].attempts, 1);
});

test('a sent reminder cannot be claimed again', async () => {
  const collection = createMemoryCollection();
  const token = await claimReminder(collection, input);
  assert.ok(token);
  assert.equal(await markReminderSent(collection, {
    ...input, claimToken: token, messageId: '<provider-message-id>',
  }), true);
  assert.equal([...collection.records.values()][0].status, 'sent');
  assert.equal(await claimReminder(collection, input), null);
});

test('expired worker leases can be reclaimed with a new ownership token', async () => {
  const collection = createMemoryCollection();
  const firstToken = await claimReminder(collection, input);
  const record = [...collection.records.values()][0];
  record.leaseUntil = new Date(fixedNow.getTime() - 1);
  const secondToken = await claimReminder(collection, {
    ...input, now: new Date(fixedNow.getTime() + 1000),
  });
  assert.ok(secondToken);
  assert.notEqual(secondToken, firstToken);
  assert.equal(record.attempts, 2);
  assert.equal(await markReminderSent(collection, {
    ...input, claimToken: firstToken,
  }), false);
});

test('failed sends are delayed before retry and attempts are capped', async () => {
  const collection = createMemoryCollection();
  const token = await claimReminder(collection, input);
  assert.equal(await markReminderFailed(collection, {
    ...input, claimToken: token, error: new Error('provider unavailable'),
  }), true);
  assert.equal(await claimReminder(collection, {
    ...input, now: new Date(fixedNow.getTime() + 1000),
  }), null);
  const retryToken = await claimReminder(collection, {
    ...input, now: new Date(fixedNow.getTime() + 16 * 60 * 1000),
  });
  assert.ok(retryToken);
  const record = [...collection.records.values()][0];
  record.attempts = MAX_ATTEMPTS;
  record.status = 'failed';
  record.retryAfter = new Date(fixedNow.getTime());
  assert.equal(await claimReminder(collection, {
    ...input, now: new Date(fixedNow.getTime() + 20 * 60 * 1000),
  }), null);
});

test('claim IDs are stable per member and billing date', () => {
  assert.equal(getReminderClaimId('m1', '2026-12-14'), 'm1:2026-12-14');
  assert.notEqual(getReminderClaimId('m1', '2026-12-14'), getReminderClaimId('m2', '2026-12-14'));
});
