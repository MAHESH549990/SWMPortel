import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const { executeWithOptionalParams, pool } = await import('../../backend/src/db/pool.js');
after(() => pool.end());

test('uses the plain query path when no bound values are present', async () => {
  const calls = [];
  const executor = {
    execute(...args) { calls.push(['execute', ...args]); return Promise.resolve(['rows', []]); },
    query(...args) { calls.push(['query', ...args]); return Promise.resolve(['rows', []]); },
  };
  await executeWithOptionalParams(executor, 'SELECT 1', []);
  assert.deepEqual(calls, [['query', 'SELECT 1']]);
});

test('keeps bound values for filtered SQL', async () => {
  const calls = [];
  const executor = {
    execute(...args) { calls.push(['execute', ...args]); return Promise.resolve(['rows', []]); },
    query(...args) { calls.push(['query', ...args]); return Promise.resolve(['rows', []]); },
  };
  await executeWithOptionalParams(executor, 'SELECT * FROM users WHERE id=?', [17]);
  assert.deepEqual(calls, [['execute', 'SELECT * FROM users WHERE id=?', [17]]]);
});
