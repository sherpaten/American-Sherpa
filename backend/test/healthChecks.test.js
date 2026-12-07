const test = require('node:test');
const assert = require('node:assert/strict');
const { isDatabaseReady } = require('../src/utils/healthChecks');

test('database readiness is false when no database connection is available', async () => {
  assert.equal(await isDatabaseReady(null), false);
  assert.equal(await isDatabaseReady({}), false);
});

test('database readiness is true only when MongoDB ping succeeds', async () => {
  assert.equal(await isDatabaseReady({ command: async (command) => {
    assert.deepEqual(command, { ping: 1 });
    return { ok: 1 };
  } }), true);
});

test('database readiness fails closed when MongoDB ping rejects', async () => {
  assert.equal(await isDatabaseReady({ command: async () => { throw new Error('database unavailable'); } }), false);
});
