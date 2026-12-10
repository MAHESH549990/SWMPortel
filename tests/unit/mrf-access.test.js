import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const [{ requireMrfFacilityScope }, { pool }] = await Promise.all([
  import('../../backend/src/middleware/mrf-access.js'), import('../../backend/src/db/pool.js'),
]);
const originalExecute = pool.execute;
after(() => { pool.execute = originalExecute; return pool.end(); });

function response() {
  return { statusCode: 200, body: null, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
}

test('MRF facility guard rejects non-supervisor staff and ungranted roles before querying scope', async () => {
  let queries = 0;
  pool.execute = async () => { queries += 1; throw new Error('database must not be queried for an ineligible role'); };
  const guard = requireMrfFacilityScope((req) => req.body.facilityId);
  for (const role of ['client', 'driver', 'nagar_nigam']) {
    const res = response();
    await guard({ user: { id: 9, role }, body: { facilityId: 15 } }, res, () => assert.fail(`${role} must not enter MRF operator routes`));
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error.code, 'MRF_ACCESS_DENIED');
  }
  assert.equal(queries, 0);
});

test('MRF facility guard requires the explicit MRF permission and hides facilities outside scope', async () => {
  const guard = requireMrfFacilityScope((req) => req.body.facilityId);
  pool.execute = async (sql) => String(sql).includes('user_tab_permissions') ? [[], []] : assert.fail('scope must not be checked without an explicit permission');
  const noPermission = response();
  await guard({ user: { id: 9, role: 'supervisor' }, body: { facilityId: 15 } }, noPermission, () => assert.fail('missing MRF permission must be denied'));
  assert.equal(noPermission.statusCode, 403);

  pool.execute = async (sql) => String(sql).includes('user_tab_permissions') ? [[{ user_id: 9 }], []] : [[], []];
  const noScope = response();
  await guard({ user: { id: 9, role: 'supervisor' }, body: { facilityId: 15 } }, noScope, () => assert.fail('unassigned facility must be hidden'));
  assert.equal(noScope.statusCode, 404);
  assert.equal(noScope.body.error.code, 'MRF_RECORD_NOT_FOUND');
});

test('MRF facility guard allows a supervisor only after both permission and facility scope checks', async () => {
  const guard = requireMrfFacilityScope((req) => req.body.facilityId);
  const seen = [];
  pool.execute = async (sql, params) => {
    seen.push(String(sql));
    if (String(sql).includes('user_tab_permissions')) return [[{ user_id: 9 }], []];
    assert.deepEqual(params, [9, 15]);
    return [[{ facility_id: 15 }], []];
  };
  const req = { user: { id: 9, role: 'supervisor' }, body: { facilityId: '15' } };
  const res = response();
  let called = false;
  await guard(req, res, () => { called = true; });
  assert.equal(called, true);
  assert.equal(req.mrfFacilityId, 15);
  assert.equal(seen.length, 2);
});

test('MRF pickup actions require the supervisor to have the linked client in scope too', async () => {
  const guard = requireMrfFacilityScope((req) => req.body.facilityId, { resolveClientUserId: (req) => req.body.clientUserId });
  pool.execute = async (sql) => {
    const statement = String(sql);
    if (statement.includes('user_tab_permissions')) return [[{ user_id: 9 }], []];
    if (statement.includes('user_facility_scopes')) return [[{ facility_id: 15 }], []];
    if (statement.includes('user_client_scopes')) return [[], []];
    assert.fail(`unexpected query: ${statement}`);
  };
  const res = response();
  await guard({ user: { id: 9, role: 'supervisor' }, body: { facilityId: 15, clientUserId: 80 } }, res, () => assert.fail('unassigned client must be hidden'));
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error.code, 'MRF_RECORD_NOT_FOUND');
});

test('administrator MRF access bypasses staff scopes', async () => {
  pool.execute = async () => assert.fail('administrator access does not depend on staff scope rows');
  const res = response();
  let called = false;
  await requireMrfFacilityScope(() => null)({ user: { id: 1, role: 'admin' } }, res, () => { called = true; });
  assert.equal(called, true);
});
