const test = require('node:test');
const assert = require('node:assert/strict');
const { MongoClient } = require('mongodb');
const crypto = require('node:crypto');
const { reserveAccessAttempt, finishAccessAttempt, createMemberAccessKey } = require('../src/utils/memberAccessThrottle');

// Never read MONGODB_URI or connect to a deployed database. The GitHub Actions
// Mongo service is local and disposable; local runs opt in explicitly.
test('MongoDB atomically permits one account attempt across concurrent aliases', {
  skip: process.env.RUN_MONGO_INTEGRATION !== '1',
  timeout: 30000,
}, async () => {
  const client = new MongoClient('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  const dbName = 'riptides_ci_' + crypto.randomBytes(8).toString('hex');
  try {
    await client.connect();
    const collection = client.db(dbName).collection('access_attempts');
    const member = { _id: 'test-member' };
    const key = createMemberAccessKey(member, 'member@example.test', 'test-secret');
    const phoneKey = createMemberAccessKey(member, '2125550100', 'test-secret');
    assert.equal(key, phoneKey);
    const now = new Date();
    const claims = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      reserveAccessAttempt(collection, i % 2 ? key : phoneKey, now)));
    assert.equal(claims.filter(x => x.allowed).length, 1);
    assert.equal(claims.filter(x => !x.allowed).length, 7);
    const first = claims.find(x => x.allowed);
    assert.equal(first.failures, 1);
    assert.equal(await collection.countDocuments(), 1);
    assert.equal(await finishAccessAttempt(collection, key, first, false, now), true);
    const blocked = await reserveAccessAttempt(collection, phoneKey, now);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterSeconds, 1);
    const later = new Date(now.getTime() + 1001);
    const second = await reserveAccessAttempt(collection, phoneKey, later);
    assert.equal(second.allowed, true);
    assert.equal(second.failures, 2);
    assert.equal(await finishAccessAttempt(collection, key, first, true, later), false);
    assert.equal(await finishAccessAttempt(collection, phoneKey, second, true, later), true);
    assert.equal(await collection.countDocuments(), 0);
    const third = await reserveAccessAttempt(collection, key, later);
    assert.equal(third.allowed, true);
    assert.equal(third.failures, 1);
  } finally {
    await client.db(dbName).dropDatabase().catch(() => {});
    await client.close();
  }
});
