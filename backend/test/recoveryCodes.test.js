const test = require('node:test');
const assert = require('node:assert/strict');
const { consumeRecoveryCode } = require('../src/utils/recoveryCodes');

function createRecoveryCollection(initialRecord) {
  let record = initialRecord ? { ...initialRecord } : null;

  return {
    async deleteOne(filter) {
      // Mimic MongoDB's atomic conditional delete for this focused unit test.
      const matches = record
        && record.email === filter.email
        && record.codeHash === filter.codeHash
        && record.expiresAt > filter.expiresAt.$gt
        && record.attempts < filter.attempts.$lt;

      if (!matches) return { deletedCount: 0 };
      record = null;
      return { deletedCount: 1 };
    },
    getRecord() {
      return record;
    },
  };
}

test('consumes a valid recovery code exactly once', async () => {
  const now = new Date('2026-12-06T12:00:00.000Z');
  const collection = createRecoveryCollection({
    email: 'member@example.com',
    codeHash: 'correct-hash',
    expiresAt: new Date(now.getTime() + 60_000),
    attempts: 0,
  });

  assert.equal(
    await consumeRecoveryCode(collection, {
      email: 'member@example.com',
      codeHash: 'correct-hash',
      now,
    }),
    true
  );
  assert.equal(collection.getRecord(), null);
});

test('rejects expired, incorrect and exhausted recovery records', async () => {
  const now = new Date('2026-12-06T12:00:00.000Z');
  const expired = createRecoveryCollection({
    email: 'member@example.com',
    codeHash: 'correct-hash',
    expiresAt: new Date(now.getTime() - 1),
    attempts: 0,
  });
  const incorrect = createRecoveryCollection({
    email: 'member@example.com',
    codeHash: 'correct-hash',
    expiresAt: new Date(now.getTime() + 60_000),
    attempts: 0,
  });
  const exhausted = createRecoveryCollection({
    email: 'member@example.com',
    codeHash: 'correct-hash',
    expiresAt: new Date(now.getTime() + 60_000),
    attempts: 5,
  });

  assert.equal(await consumeRecoveryCode(expired, {
    email: 'member@example.com', codeHash: 'correct-hash', now,
  }), false);
  assert.equal(await consumeRecoveryCode(incorrect, {
    email: 'member@example.com', codeHash: 'wrong-hash', now,
  }), false);
  assert.equal(incorrect.getRecord() !== null, true);
  assert.equal(await consumeRecoveryCode(exhausted, {
    email: 'member@example.com', codeHash: 'correct-hash', now,
  }), false);
});

test('only one concurrent request can consume the same code', async () => {
  const now = new Date('2026-12-06T12:00:00.000Z');
  const collection = createRecoveryCollection({
    email: 'member@example.com',
    codeHash: 'correct-hash',
    expiresAt: new Date(now.getTime() + 60_000),
    attempts: 0,
  });

  const results = await Promise.all([
    consumeRecoveryCode(collection, { email: 'member@example.com', codeHash: 'correct-hash', now }),
    consumeRecoveryCode(collection, { email: 'member@example.com', codeHash: 'correct-hash', now }),
  ]);

  assert.deepEqual(results.sort(), [false, true]);
});
