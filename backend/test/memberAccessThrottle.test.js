const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createIdentifierKey,
  getBackoffMs,
  getRetryAfterSeconds,
  getActiveThrottle,
  recordFailedAttempt,
  clearFailedAttempts,
  MAX_BACKOFF_MS,
} = require('../src/utils/memberAccessThrottle');

test('identifier keys are HMACs and email identifiers are case-insensitive', () => {
  const key = createIdentifierKey(' Member@Example.com ', 'a'.repeat(32));
  assert.equal(key, createIdentifierKey('member@example.com', 'a'.repeat(32)));
  assert.notEqual(key, createIdentifierKey('member@example.com', 'b'.repeat(32)));
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.notEqual(key, 'member@example.com');
});

test('progressive backoff grows exponentially and is capped', () => {
  assert.equal(getBackoffMs(1), 1000);
  assert.equal(getBackoffMs(2), 2000);
  assert.equal(getBackoffMs(3), 4000);
  assert.equal(getBackoffMs(7), MAX_BACKOFF_MS);
  assert.equal(getBackoffMs(100), MAX_BACKOFF_MS);
});

test('retry-after is rounded up and never returns less than one second', () => {
  const now = new Date('2026-12-07T00:00:00.000Z');
  assert.equal(getRetryAfterSeconds(new Date(now.getTime() + 1001), now), 2);
  assert.equal(getRetryAfterSeconds(new Date(now.getTime() - 1), now), 1);
});

test('active throttle lookup is scoped to an identifier hash and future deadline', async () => {
  let query;
  const collection = { findOne: async (value) => { query = value; return { nextAllowedAt: new Date('2026-12-07T00:00:05Z') }; } };
  const now = new Date('2026-12-07T00:00:00Z');
  const result = await getActiveThrottle(collection, 'hashed-id', now);
  assert.ok(result);
  assert.deepEqual(query, { _id: 'hashed-id', nextAllowedAt: { $gt: now } });
});

test('failed-attempt updates use an atomic MongoDB pipeline and expire stale records', async () => {
  let args;
  const collection = {
    findOneAndUpdate: async (...values) => { args = values; return { failures: 2 }; },
  };
  const now = new Date('2026-12-07T00:00:00Z');
  const result = await recordFailedAttempt(collection, 'hashed-id', now);
  assert.equal(result.failures, 2);
  assert.equal(args[0]._id, 'hashed-id');
  assert.equal(Array.isArray(args[1]), true);
  assert.equal(args[2].upsert, true);
  assert.equal(args[2].returnDocument, 'after');
  assert.equal(args[1][0].$set.expiresAt.toISOString(), '2026-12-08T00:00:00.000Z');
  assert.ok(args[1][1].$set.nextAllowedAt.$dateAdd);
});

test('successful authentication clears only the matching identifier record', async () => {
  let query;
  const collection = { deleteOne: async (value) => { query = value; } };
  await clearFailedAttempts(collection, 'hashed-id');
  assert.deepEqual(query, { _id: 'hashed-id' });
});
