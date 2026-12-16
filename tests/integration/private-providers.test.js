import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
Object.assign(process.env, {
  ENABLE_COMPLIANCE_REMINDERS: 'true',
  STORAGE_PROVIDER: 's3', STORAGE_BUCKET: 'synthetic', STORAGE_REGION: 'auto',
  STORAGE_ENDPOINT: 'https://objects.example.invalid', STORAGE_ACCESS_KEY: 'test-only', STORAGE_SECRET_KEY: 'test-only',
  ENABLE_EMAIL: 'true', EMAIL_PROVIDER: 'resend', MAIL_FROM: 'portal@example.invalid', EMAIL_API_KEY: 'test-only',
});
const storage = await import('../../backend/src/storage/private-objects.js');
const { pool } = await import('../../backend/src/db/pool.js');
const { drainEmailOutbox } = await import('../../backend/src/services/notifications.js');
after(() => pool.end());

test('scheduled pass skips a completed reminder window and still checks the mail queue', async t => {
  const events = [];
  t.mock.method(console, 'log', line => events.push(JSON.parse(line)));
  t.mock.method(pool, 'getConnection', async () => ({
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql) {
      if (sql.startsWith('INSERT INTO reminder_runs')) return [{ affectedRows: 0 }];
      assert.match(sql, /FROM reminder_runs WHERE run_key=/);
      return [[{ id: 1, status: 'completed' }]];
    },
  }));
  t.mock.method(pool, 'execute', async sql => {
    if (sql.startsWith('UPDATE email_outbox')) return [{ affectedRows: 0 }];
    assert.match(sql, /FROM email_outbox .* LIMIT 50$/);
    return [[]];
  });
  const close = t.mock.method(pool, 'end', async () => {});
  await import('../../bin/run-jobs.mjs');
  assert.equal(close.mock.callCount(), 1);
  assert.deepEqual(events, [
    { event: 'reminders', skipped: true, examined: 0, notificationsCreated: 0 },
    { event: 'outbox', examined: 0, sent: 0, failed: 0 },
  ]);
});

test('private object adapter round-trips binary evidence and rejects storage failures', async t => {
  const key = '123e4567-e89b-12d3-a456-426614174000.pdf';
  const bytes = Buffer.from('%PDF-synthetic');
  const calls = [];
  let stored;
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    calls.push({ url: url.href, request });
    if (request.method === 'PUT') stored = Buffer.from(request.body);
    if (request.method === 'DELETE') stored = null;
    return new Response(stored, { status: stored || request.method === 'DELETE' ? 200 : 404 });
  });
  assert.equal(await storage.savePrivateObject(bytes, key, 'application/pdf'), key);
  assert.deepEqual(await storage.readPrivateObject(key), bytes);
  await storage.removePrivateObject(key);
  assert.equal(stored, null);
  await assert.rejects(storage.readPrivateObject(key), { code: 'OBJECT_STORAGE_UNAVAILABLE' });
  assert.deepEqual(calls.map(call => call.request.method), ['PUT', 'GET', 'DELETE', 'GET']);
  for (const { url, request } of calls) {
    assert.equal(url, 'https://objects.example.invalid/synthetic/' + key);
    assert.equal(request.redirect, 'error');
    assert.match(request.headers.authorization, /^AWS4-HMAC-SHA256 /);
  }
  globalThis.fetch.mock.mockImplementation(async () => { throw new Error('unavailable'); });
  await assert.rejects(storage.savePrivateObject(bytes, key, 'application/pdf'), { code: 'OBJECT_STORAGE_UNAVAILABLE' });
});

test('outbox retries delivery failures with the same key and caps attempts', async t => {
  const updates = [];
  const keys = [];
  const row = { id: 3, event_key: 'test-event-3', recipient_email: 'person@example.invalid',
    subject: 'Test', text_body: 'Synthetic text', attempts: 1 };
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.startsWith('SELECT id FROM')) return [[{ id: row.id }]];
    if (params) updates.push({ sql, params });
    return [{ affectedRows: 1 }];
  });
  t.mock.method(pool, 'getConnection', async () => ({
    async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
    async execute(sql) { return sql.startsWith('UPDATE') ? [{ affectedRows: 1 }] : [[row]]; },
  }));
  t.mock.method(globalThis, 'fetch', async (_url, { headers }) => {
    keys.push(headers['Idempotency-Key']);
    if (row.attempts === 1) throw new Error('simulated network timeout');
    return row.attempts === 2 ? Response.json({id: 'mock-message'}) : new Response(null, {status: 503});
  });
  const start = Date.now();
  assert.deepEqual(await drainEmailOutbox(), { examined: 1, sent: 0, failed: 1 });
  assert.equal(updates[0].params[0], 'queued');
  assert.ok(updates[0].params[1].getTime() >= start + 30000);
  assert.equal(updates[0].params[2], 'EMAIL_PROVIDER_UNAVAILABLE');
  row.attempts = 2;
  assert.deepEqual(await drainEmailOutbox(), { examined: 1, sent: 1, failed: 0 });
  assert.match(updates[1].sql, /status='sent'/);
  assert.deepEqual(keys, [row.event_key, row.event_key]);
  row.attempts = 5;
  row.event_key = 'another-test-event';
  assert.deepEqual(await drainEmailOutbox(), { examined: 1, sent: 0, failed: 1 });
  assert.equal(updates[2].params[0], 'failed');
});
