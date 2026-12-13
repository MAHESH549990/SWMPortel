import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const { getLatestPickupPoints } = await import('../../backend/src/services/pickup-location.js');
const { pool } = await import('../../backend/src/db/pool.js');
after(() => pool.end());

test('loads latest points with a bound session filter and no subquery in JOIN ON', async () => {
  const calls = [];
  const executor = {
    async execute(...args) {
      calls.push(args);
      return [[{ tracking_session_id: 17, latitude: '28.6123000', longitude: '77.2311000', accuracy_m: '12.50', captured_at: '2026-12-10 10:00:00', geofence_status: 'inside' }], []];
    },
  };

  const points = await getLatestPickupPoints([17, '17', 0, -1, 'invalid'], executor);

  assert.deepEqual(calls[0][1], [17]);
  assert.match(calls[0][0], /ORDER BY p.captured_at DESC,p.id DESC/);
  assert.match(calls[0][0], /p.captured_at >= s.consented_at/);
  assert.doesNotMatch(calls[0][0], /ON[^\n]*\(SELECT/i);
  assert.equal(points.get(17).latitude, '28.6123000');
});

test('does not query the database when there are no valid session IDs', async () => {
  let called = false;
  const executor = { execute: async () => { called = true; return [[], []]; } };

  const points = await getLatestPickupPoints([0, -3, 'invalid'], executor);

  assert.equal(called, false);
  assert.equal(points.size, 0);
});
