import test from 'node:test';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../../backend/src/db/pool.js';
import { hashTrackingToken } from '../../backend/src/services/driver-location.js';
import { stopTrackingCapability } from '../../backend/src/routes/driver-location-ingest.js';

after(() => pool.end());

test('pickup capability stops GPS sharing and appends an audit event with a mocked database', async () => {
  const originalGetConnection = pool.getConnection;
  const token = 'B'.repeat(43);
  const queries = [];
  let committed = false;
  let released = false;
  const connection = {
    async beginTransaction() {},
    async rollback() {},
    async commit() { committed = true; },
    release() { released = true; },
    async execute(sql, values) {
      queries.push({ sql, values });
      if (sql.includes('SELECT s.id,s.pickup_id')) {
        assert.equal(values[0], 91);
        assert.deepEqual(values[1], hashTrackingToken(token));
        return [[{ id: 91, pickup_id: 38, driver_user_id: 73, client_user_id: 24 }], []];
      }
      if (sql.includes('UPDATE pickup_location_tracking_sessions')) return [{ affectedRows: 1 }, []];
      if (sql.includes('INSERT INTO audit_events')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected SQL in unit test: ${sql}`);
    },
  };
  pool.getConnection = async () => connection;
  const result = { statusCode: null, body: null };
  const req = { params: { sessionId: '91' }, requestId: 'mobile-stop-unit-test', get: () => token };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  let nextError = null;
  try { await stopTrackingCapability(req, res, (error) => { nextError = error || null; }); }
  finally { pool.getConnection = originalGetConnection; }
  assert.equal(nextError, null);
  assert.equal(result.statusCode, null);
  assert.equal(result.body.data.sessionId, 91);
  assert.equal(result.body.data.pickupId, 38);
  assert.equal(result.body.data.trackingStatus, 'paused');
  assert.equal(committed, true);
  assert.equal(released, true);
  assert.equal(queries.length, 3);
  assert.match(queries[1].sql, /status='paused',token_hash=NULL/);
  assert.equal(queries[2].values[2], 'pickup.location_tracking_paused');
  assert.equal(JSON.parse(queries[2].values[3]).source, 'mobile_capability');
});

test('location capability stop rejects malformed tokens before opening a database connection', async () => {
  const originalGetConnection = pool.getConnection;
  let opened = false;
  pool.getConnection = async () => { opened = true; throw new Error('Database must not be used for malformed token.'); };
  const result = { statusCode: null, body: null };
  const req = { params: { sessionId: '91' }, get: () => 'too-short' };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; },
  };
  try { await stopTrackingCapability(req, res, () => assert.fail('Invalid capability must not continue.')); }
  finally { pool.getConnection = originalGetConnection; }
  assert.equal(result.statusCode, 401);
  assert.equal(result.body.error.code, 'TRACKING_TOKEN_INVALID');
  assert.equal(opened, false);
});
