import test from 'node:test';
import assert from 'node:assert/strict';
import { requireCsrf } from '../../backend/src/middleware/csrf.js';
import { requireRole } from '../../backend/src/middleware/authorization.js';

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

test('role middleware denies by default and allows only explicitly named roles', async () => {
  const onlyAdmin = requireRole('admin');
  const denied = response();
  onlyAdmin({ user: { role: 'client' } }, denied, () => assert.fail('client passed the admin check'));
  assert.equal(denied.statusCode, 403);

  let nextCalled = false;
  onlyAdmin({ user: { role: 'admin' } }, response(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('CSRF validation rejects missing/mismatched values and accepts a session token', () => {
  const reject = (token) => {
    const res = response();
    requireCsrf({ get: () => token, session: { csrfToken: 'expected-token' } }, res, () => assert.fail('invalid token passed'));
    assert.equal(res.statusCode, 419);
  };
  reject(undefined);
  reject('another-token');

  let nextCalled = false;
  requireCsrf({ get: () => 'expected-token', session: { csrfToken: 'expected-token' } }, response(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});
