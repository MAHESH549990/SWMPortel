import test from 'node:test';
import assert from 'node:assert/strict';
import { driverPickupSubmissionSchema, pickupAssignmentSchema, pickupRequestSchema, pickupReviewSchema } from '../../backend/src/validators/pickup.js';

test('pickup request accepts unique positive source allocations', () => {
  assert.equal(pickupRequestSchema.safeParse({ desiredDate: '2026-12-10', allocations: [{ dailyLogId: 5, requestedWeightKg: 12.25 }] }).success, true);
});

test('pickup request rejects duplicate, empty, and invalid allocations', () => {
  assert.equal(pickupRequestSchema.safeParse({ allocations: [] }).success, false);
  assert.equal(pickupRequestSchema.safeParse({ allocations: [{ dailyLogId: 5, requestedWeightKg: 2 }, { dailyLogId: 5, requestedWeightKg: 1 }] }).success, false);
  assert.equal(pickupRequestSchema.safeParse({ allocations: [{ dailyLogId: 5, requestedWeightKg: 0 }] }).success, false);
});

test('pickup assignment requires driver, vehicle, and an offset-aware date-time', () => {
  assert.equal(pickupAssignmentSchema.safeParse({ driverUserId: 7, vehicleNumber: 'UK 01 AB 1234', scheduledAt: '2026-12-12T10:30:00+05:30' }).success, true);
  assert.equal(pickupAssignmentSchema.safeParse({ driverUserId: 7, vehicleNumber: 'T', scheduledAt: '2026-12-12 10:30' }).success, false);
});

test('driver submission validates source weights and location fields', () => {
  const valid = { allocations: [{ dailyLogId: 5, collectedWeightKg: 11.5 }], gpsLat: 29.85, gpsLng: 77.89, gpsAccuracyM: 12, gpsCapturedAt: '2026-12-08T10:30:00+05:30' };
  assert.equal(driverPickupSubmissionSchema.safeParse(valid).success, true);
  assert.equal(driverPickupSubmissionSchema.safeParse({ ...valid, gpsLat: 190 }).success, false);
  assert.equal(driverPickupSubmissionSchema.safeParse({ ...valid, allocations: [{ dailyLogId: 5, collectedWeightKg: 0 }] }).success, false);
});

test('pickup exception reviews require a reason', () => {
  assert.equal(pickupReviewSchema.safeParse({ decision: 'reviewed', remarks: '' }).success, true);
  assert.equal(pickupReviewSchema.safeParse({ decision: 'exception', remarks: '' }).success, false);
  assert.equal(pickupReviewSchema.safeParse({ decision: 'exception', remarks: 'Location was outside approved bounds.' }).success, true);
});
