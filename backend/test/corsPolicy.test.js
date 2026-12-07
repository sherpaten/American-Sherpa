const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createCorsPolicy, normalizeOrigin } = require('../src/utils/corsPolicy');

test('origin normalization rejects non-origin URLs', () => {
  assert.equal(normalizeOrigin(' https://example.com/ '), 'https://example.com');
  for (const input of ['*', 'null', 'https://example.com/path', 'https://user@example.com', 'https://example.com?q=1', 'ftp://example.com']) {
    assert.equal(normalizeOrigin(input), null);
  }
});

test('CORS allows only configured origins and handles preflight and direct requests', async () => {
  const app = express();
  app.use(createCorsPolicy(['https://app.example.com/', 'https://restaurant.example.com']));
  app.get('/test', (req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/test';
    const response = await fetch(url, { headers: { Origin: 'https://app.example.com' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://app.example.com');
    assert.match(response.headers.get('vary'), /Origin/i);
    const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://restaurant.example.com', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://restaurant.example.com');
    assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/i);
    for (const origin of ['https://app.example.com.evil.example', 'https://evil.example', 'null']) {
      const denied = await fetch(url, { headers: { Origin: origin } });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
      assert.deepEqual(await denied.json(), { success: false, message: 'Request origin is not permitted.' });
    }
    assert.equal((await fetch(url)).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
