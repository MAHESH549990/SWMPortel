import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPickupGeofence, hashTrackingToken, locationCapturedAt } from '../../backend/src/services/driver-location.js';
import { driverTrackingPointSchema, driverTrackingStartSchema } from '../../backend/src/validators/pickup.js';
import { fromLocation } from '../../mobile-driver/src/point.mjs';

test('native driver skips inaccurate or malformed samples and preserves actual accuracy', () => {
  const timestamp = Date.now();
  const coords = { latitude: 11, longitude: 23, accuracy: 0.6, heading: -1, speed: 160 };
  const point = fromLocation({ timestamp, coords });
  assert.deepEqual(point, { latitude: 11, longitude: 23, accuracy: 0.6, bearing: null, speed: null, time: timestamp });
  assert.ok(driverTrackingPointSchema.safeParse(point).success);
  for (const accuracy of [undefined, null, NaN, 0, -1, 5001]) {
    assert.equal(fromLocation({ timestamp, coords: { ...coords, accuracy } }), null);
  }
  assert.equal(fromLocation({ timestamp: NaN, coords }), null);
  assert.equal(fromLocation({ timestamp, coords: { ...coords, latitude: 91 } }), null);
});

test('tracking capability is stored as a one-way digest', () => {
  const token = 'a'.repeat(43);
  const digest = hashTrackingToken(token);
  assert.equal(digest.length, 32);
  assert.notDeepEqual(digest, Buffer.from(token));
  assert.deepEqual(hashTrackingToken(token), digest);
});

test('pickup geofence classifies interior, boundaries, exterior, and missing bounds', () => {
  const profile = { geofence_min_lat: 10, geofence_min_lng: 20, geofence_max_lat: 11, geofence_max_lng: 21 };
  assert.equal(classifyPickupGeofence(10.5, 20.5, profile), 'inside');
  assert.equal(classifyPickupGeofence(10, 20, profile), 'inside');
  assert.equal(classifyPickupGeofence(12, 20, profile), 'outside');
  assert.equal(classifyPickupGeofence(10.5, 20.5, null), 'no_geofence');
});

test('tracking start requires explicit consent and point validation rejects invalid coordinates', () => {
  assert.equal(driverTrackingStartSchema.safeParse({ consent: true }).success, true);
  assert.equal(driverTrackingStartSchema.safeParse({ consent: false }).success, false);
  const valid = { latitude: 22.5, longitude: 88.3, accuracy: 12, speed: null, bearing: null, time: Date.now() };
  assert.equal(driverTrackingPointSchema.safeParse(valid).success, true);
  assert.equal(driverTrackingPointSchema.safeParse({ ...valid, longitude: 181 }).success, false);
  assert.equal(driverTrackingPointSchema.safeParse({ ...valid, accuracy: 0 }).success, false);
});

test('location timestamps accept positive epoch milliseconds only', () => {
  assert.equal(locationCapturedAt(Date.now()) instanceof Date, true);
  assert.equal(locationCapturedAt(0), null);
  assert.equal(locationCapturedAt('not-a-time'), null);
});
