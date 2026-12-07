import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword, passwordNeedsRehash, verifyPassword,
} from '../../backend/src/auth/passwords.js';

test('verifies a synthetic PHP-style $2y$ bcrypt hash without changing the stored value', async () => {
  const password = 'Synthetic-Password-123!';
  const nodeHash = await hashPassword(password);
  const phpStyleHash = `$2y$${nodeHash.slice(4)}`;
  assert.equal(await verifyPassword(password, phpStyleHash), true);
  assert.equal(await verifyPassword('incorrect-password', phpStyleHash), false);
  assert.equal(passwordNeedsRehash(phpStyleHash), true);
});

test('rejects malformed password hashes and rehashes old bcrypt costs', async () => {
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(passwordNeedsRehash('$2b$10$C6UzMDM.H6dfI/f/IKcEe.4eS0O1gB2lL8ZB4B4w1e3Ol8OWujCz6'), true);
});
