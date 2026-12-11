import test from 'node:test';
import assert from 'node:assert/strict';
import { emailVerificationRequired } from '../../backend/src/auth/login-policy.js';

test('production email verification gates public clients and provisioned staff but permits trusted CLI bootstrap admin', () => {
  assert.equal(emailVerificationRequired({ role: 'client', email_verified_at: null }, true), true);
  assert.equal(emailVerificationRequired({ role: 'driver', email_verified_at: null }, true), true);
  assert.equal(emailVerificationRequired({ role: 'supervisor', email_verified_at: null }, true), true);
  assert.equal(emailVerificationRequired({ role: 'admin', email_verified_at: null }, true), false);
  assert.equal(emailVerificationRequired({ role: 'driver', email_verified_at: null }, false), false);
  assert.equal(emailVerificationRequired({ role: 'driver', email_verified_at: '2026-12-11' }, true), false);
});
