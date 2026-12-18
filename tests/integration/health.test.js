import test from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

test('liveness and protected role routes work without opening an unauthenticated database session', async () => {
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
    for (const path of ['/api/v1/clients/me/documentary-evidence', '/api/v1/admin/documentary-evidence', '/api/v1/admin/documents', '/api/v1/admin/documents/1/ai-analysis', '/api/v1/admin/compliance/rules', '/api/v1/admin/compliance/findings', '/api/v1/admin/mrf/quality-assessments', '/api/v1/admin/mrf/recycler-receipts', '/api/v1/admin/pickups/tracking', '/api/v1/staff/pickup-tracking', '/api/v1/staff/clients', '/api/v1/driver/pickups']) {
      const denied = await fetch(`http://127.0.0.1:${address.port}${path}`);
      const payload = await denied.json();
      assert.equal(denied.status, 401, `${path} must require a session`);
      assert.equal(payload.error.code, 'AUTH_REQUIRED');
    }
    const ingest = await fetch(`http://127.0.0.1:${address.port}/api/v1/location-ingest/1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    assert.equal(ingest.status, 401, 'native location ingestion must reject an absent capability before database access');
    assert.equal((await ingest.json()).error.code, 'TRACKING_TOKEN_INVALID');
    const auth = `http://127.0.0.1:${address.port}/api/v1/auth`;
    for (let i = 0; i < 32; i++) {
      const me = await fetch(auth + '/me');
      assert.equal(me.status, 401);
      await me.text();
    }
    const contact = await fetch(auth + '/contact-verification/request', { method: 'POST' });
    assert.equal(contact.status, 401, 'session checks must not consume the sign-in budget');
    assert.equal((await contact.json()).error.code, 'AUTH_REQUIRED');
    for (let i=0;i<30;i++) {
      const denied = await fetch(auth + '/contact-verification/request',{method:'POST'});
      assert.equal(denied.status,i===29?429:401);
      await denied.text();
    }
    for (const path of ['/mobile/logout','/logout']) {
      const response = await fetch(auth+path,{method:'POST'});
      assert.notEqual(response.status,429,'An exhausted sign-in budget must not prevent sign-out');
      await response.text();
    }
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  }
});

test('readiness reports the first missing workflow migration and accepts the complete MRF schema', async () => {
  configureTestEnvironment();
  const [{ createApp }, { pool }] = await Promise.all([
    import('../../backend/src/app.js'), import('../../backend/src/db/pool.js'),
  ]);
  const originalQuery = pool.query;
  let missingMigration = null;
  let failedReadinessCode = null;
  pool.query = async (sql) => {
    const statement = String(sql);
    if (failedReadinessCode && statement.includes('mrf_quality_assessments')) throw Object.assign(new Error('simulated readiness failure'), { code: failedReadinessCode });
    if (missingMigration === '011_remaining_workflows.sql' && statement.includes('email_verified_at')) throw Object.assign(new Error('simulated missing 011 column'), { code: 'ER_BAD_FIELD_ERROR' });
    if (missingMigration === '013_mrf_quality_and_recycler_receipts.sql' && statement.includes('mrf_quality_assessments')) throw Object.assign(new Error('simulated missing 013 table'), { code: 'ER_NO_SUCH_TABLE' });
    if (missingMigration === '014_driver_live_location.sql' && statement.includes('pickup_location_tracking_sessions')) throw Object.assign(new Error('simulated missing 014 table'), { code: 'ER_NO_SUCH_TABLE' });
    if (missingMigration === '015_statutory_document_ai_analysis.sql' && statement.includes('statutory_document_ai_analyses')) throw Object.assign(new Error('simulated missing 015 table'), { code: 'ER_NO_SUCH_TABLE' });
    for (const [version,table] of [['016_', 'waste_bag_stamps'],['017_','pickup_corrections'],['018_','mrf_dispatch_evidence'],['019_','statutory_renewals']]) {
      if (missingMigration?.startsWith(version) && statement.includes(table)) throw Object.assign(new Error('simulated missing table'),{code:'ER_NO_SUCH_TABLE'});
    }
    if (statement.includes('INFORMATION_SCHEMA.COLUMNS')) {
      const operationType = missingMigration === '012_mrf_dispatch_corrections.sql'
        ? "enum('receipt','processing')"
        : "enum('receipt','processing','dispatch')";
      const allocationType = missingMigration === '012_mrf_dispatch_corrections.sql'
        ? "enum('outflow')"
        : "enum('outflow','correction')";
      return [[
        { TABLE_NAME: 'mrf_operations', COLUMN_NAME: 'transaction_type', COLUMN_TYPE: operationType },
        { TABLE_NAME: 'mrf_dispatch_allocations', COLUMN_NAME: 'allocation_type', COLUMN_TYPE: allocationType },
      ], []];
    }
    return [[], []];
  };

  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const address = server.address();
    for (const migration of ['011_remaining_workflows.sql', '012_mrf_dispatch_corrections.sql', '013_mrf_quality_and_recycler_receipts.sql', '014_driver_live_location.sql', '015_statutory_document_ai_analysis.sql', '016_bag_custody.sql','017_pickup_corrections.sql','018_dispatch_evidence.sql','019_statutory_renewals.sql']) {
      missingMigration = migration;
      const response = await fetch(`http://127.0.0.1:${address.port}/ready`);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: 'not_ready', code: 'MIGRATION_REQUIRED', requiredMigration: migration });
    }
    missingMigration = null;
    const ready = await fetch(`http://127.0.0.1:${address.port}/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: 'ready' });

    failedReadinessCode = 'ER_TABLEACCESS_DENIED_ERROR';
    const denied = await fetch(`http://127.0.0.1:${address.port}/ready`);
    assert.equal(denied.status, 503);
    assert.deepEqual(await denied.json(), { status: 'not_ready', code: 'DATABASE_ACCESS_DENIED' });

    failedReadinessCode = 'ETIMEDOUT';
    const unavailable = await fetch(`http://127.0.0.1:${address.port}/ready`);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { status: 'not_ready', code: 'DATABASE_UNAVAILABLE' });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    pool.query = originalQuery;
  }
});
