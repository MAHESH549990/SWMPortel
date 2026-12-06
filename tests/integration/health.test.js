import test from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

test('liveness endpoint responds without opening a database session', async () => {
  configureTestEnvironment();
  const [{ createApp }, { pool }] = await Promise.all([
    import('../../backend/src/app.js'), import('../../backend/src/db/pool.js'),
  ]);
  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body, { status: 'ok' });
    assert.ok(response.headers.get('x-request-id'));
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  }
});
