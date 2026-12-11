import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const [{ requireStaffTab }, { pool }] = await Promise.all([
  import('../../backend/src/routes/staff.js'), import('../../backend/src/db/pool.js'),
]);
after(() => pool.end());

function response() {
  return { statusCode: 200, body: null, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
}

test('staff scope guard denies client, driver, and admin roles before data access', async () => {
  const guard = requireStaffTab('client_records');
  for (const role of ['client', 'driver', 'admin']) {
    const res = response();
    await guard({ user: { id: 1, role } }, res, () => assert.fail(`${role} must not pass staff scope middleware`));
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  }
});

test('supervisor review and municipal reports are denied to the other staff role before database access', async () => {
  const supervisorReview = requireStaffTab('pickup_review', ['supervisor']);
  const supervisorAssignment = requireStaffTab('pickup_assignments', ['supervisor']);
  const municipalReports = requireStaffTab('municipal_reports', ['nagar_nigam']);
  for (const [guard, role] of [[supervisorReview, 'nagar_nigam'], [supervisorAssignment, 'nagar_nigam'], [municipalReports, 'supervisor']]) {
    const res = response();
    await guard({ user: { id: 7, role } }, res, () => assert.fail(`${role} must not pass role-specific section guard`));
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  }
});
