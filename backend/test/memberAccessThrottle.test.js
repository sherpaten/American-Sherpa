const test = require('node:test');
const assert = require('node:assert/strict');
const { createIdentifierKey, createMemberAccessKey, getBackoffMs, getRetryAfterSeconds,
  reserveAccessAttempt, finishAccessAttempt, MAX_BACKOFF_MS } = require('../src/utils/memberAccessThrottle');
const secret = 'a'.repeat(32);
const now = new Date('2026-12-07T00:00:00Z');

test('identifier hashes are private and account identity is independent of email or phone', () => {
  assert.equal(createIdentifierKey('Member@Example.com', secret), createIdentifierKey('member@example.com', secret));
  const member = { _id: 'member-one' };
  assert.equal(createMemberAccessKey(member, 'member@example.com', secret), createMemberAccessKey(member, '123456789', secret));
  assert.notEqual(createMemberAccessKey(member, 'member@example.com', secret), createMemberAccessKey(null, 'member@example.com', secret));
  assert.notEqual(createMemberAccessKey(member, 'member@example.com', secret), createMemberAccessKey({_id:'member-two'}, 'member@example.com', secret));
  assert.match(createMemberAccessKey(member, 'member@example.com', secret), /^[a-f0-9]{64}$/);
});

test('backoff is bounded and retry-after rounded up', () => {
  assert.equal(getBackoffMs(1), 1000);
  assert.equal(getBackoffMs(3), 4000);
  assert.equal(getBackoffMs(100), MAX_BACKOFF_MS);
  assert.equal(getRetryAfterSeconds(new Date(now.getTime()+1001), now), 2);
});

test('reservation is conditional, atomic and precedes credential checks', async () => {
  const collection = { async findOneAndUpdate(filter, update, options) {
    assert.equal(filter._id, 'key');
    assert.equal(filter.$and.length, 2);
    assert.equal(options.upsert, true);
    assert.equal(options.returnDocument, 'after');
    assert.equal(update[0].$set.inFlightUntil.getTime(), now.getTime()+30000);
    assert.equal(update[0].$set.expiresAt.getTime(), now.getTime()+86400000);
    return { failures: 2 };
  } };
  const result = await reserveAccessAttempt(collection, 'key', now);
  assert.equal(result.allowed, true);
  assert.equal(result.failures, 2);
  assert.ok(result.token);
});

test('concurrent blocked upsert fails closed with lease retry time', async () => {
  const collection = {
    async findOneAndUpdate() { const e = new Error('duplicate'); e.code=11000; throw e; },
    async findOne() { return { inFlightUntil: new Date(now.getTime()+30000) }; },
  };
  assert.deepEqual(await reserveAccessAttempt(collection,'key',now), { allowed:false, retryAfterSeconds:30 });
});

test('successful completion and failure updates are scoped to lease ownership', async () => {
  const attempt = { token:'token', failures:3 };
  const collection = {
    async deleteOne(filter) { assert.deepEqual(filter,{_id:'key',attemptToken:'token'}); return {deletedCount:1}; },
    async updateOne(filter, update) {
      assert.deepEqual(filter,{_id:'key',attemptToken:'token'});
      assert.equal(update.$set.nextAllowedAt.getTime(),now.getTime()+4000);
      assert.equal(update.$unset.inFlightUntil,'');
      return {modifiedCount:1};
    },
  };
  assert.equal(await finishAccessAttempt(collection,'key',attempt,true,now),true);
  assert.equal(await finishAccessAttempt(collection,'key',attempt,false,now),true);
  assert.equal(await finishAccessAttempt({deleteOne:async()=>({deletedCount:0})},'key',attempt,true,now),false);
});
