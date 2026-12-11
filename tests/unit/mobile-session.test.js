import test from 'node:test';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { mobileSessionId } from '../../backend/src/auth/mobile-session.js';
import { env } from '../../backend/src/config/env.js';
import { pool } from '../../backend/src/db/pool.js';
import { requireUser } from '../../backend/src/middleware/auth.js';

after(() => pool.end());

const token = 'A'.repeat(43);

test('mobile session identifiers are keyed, opaque, and reject malformed tokens', () => {
  const sid = mobileSessionId(token, env.session.secret);
  assert.match(sid, /^mobile_[a-f0-9]{64}$/);
  assert.equal(sid.includes(token), false);
  assert.notEqual(sid, mobileSessionId(token, `${env.session.secret}x`));
  assert.equal(mobileSessionId('short', env.session.secret), null);
  assert.equal(mobileSessionId(token, 'short'), null);
});

test('bearer authentication loads only an unexpired mobile session and rechecks active driver status', async () => {
  const originalExecute = pool.execute;
  const calls = [];
  pool.execute = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('FROM web_sessions')) return [[{ data: JSON.stringify({ userId: 73, mobile: true }) }], []];
    if (sql.includes('FROM users')) return [[{ id: 73, name: 'Test Driver', email: 'driver@example.test', role: 'driver', status: 'active', email_verified_at: null }], []];
    throw new Error('Unexpected database query in unit test.');
  };
  const req = {
    get(name) { return name === 'authorization' ? `Bearer ${token}` : undefined; },
    session: {},
  };
  const result = { statusCode: null, body: null, clearedCookie: false };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
    clearCookie() { result.clearedCookie = true; },
  };
  let nextCalled = false;
  try {
    await requireUser(req, res, () => { nextCalled = true; });
  } finally { pool.execute = originalExecute; }
  assert.equal(nextCalled, true);
  assert.equal(req.user.id, 73);
  assert.equal(req.deviceAuth, true);
  assert.equal(req.mobileSessionId, mobileSessionId(token, env.session.secret));
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /expires_at>\?/);
  assert.equal(calls[0].values[1] > 0, true);
  assert.equal(result.statusCode, null);
});

test('bearer authentication rejects non-mobile or expired session rows before loading a user', async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async () => { callCount += 1; return [[], []]; };
  const req = {
    get(name) { return name === 'authorization' ? `Bearer ${token}` : undefined; },
    session: {},
  };
  const result = { statusCode: null, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  try {
    await requireUser(req, res, () => assert.fail('Invalid mobile session must not continue.'));
  } finally { pool.execute = originalExecute; }
  assert.equal(result.statusCode, 401);
  assert.equal(result.body.error.code, 'AUTH_REQUIRED');
  assert.equal(callCount, 1);
});
