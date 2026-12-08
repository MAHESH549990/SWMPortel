import test from 'node:test';
import assert from 'node:assert/strict';
import { pickupAssignmentSchema, pickupRequestSchema } from '../../backend/src/validators/pickup.js';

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
