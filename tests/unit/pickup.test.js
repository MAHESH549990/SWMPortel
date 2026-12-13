import test from 'node:test';
import assert from 'node:assert/strict';
import { driverPickupSubmissionSchema, pickupAssignmentSchema, pickupConfirmationSchema, pickupRequestSchema, pickupReviewSchema } from '../../backend/src/validators/pickup.js';
import { detectPrivateImage } from '../../backend/src/storage/image-validation.js';
import { createPickupConfirmationCode, digestPickupConfirmationCode, isPickupConfirmationCodeValid, matchesPickupConfirmationCode } from '../../backend/src/auth/pickup-challenges.js';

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

test('pickup receipt confirmation validates optional development code and rejects malformed codes', () => {
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'confirmed' }).success, true);
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'confirmed', code: '12345' }).success, false);
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'confirmed', code: '123456' }).success, true);
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'disputed', remarks: 'Short quantity.' }).success, true);
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'disputed', remarks: '' }).success, false);
  assert.equal(pickupConfirmationSchema.safeParse({ decision: 'confirmed', code: '123456', pickupId: 3 }).success, false);
});

test('private photo validation accepts supported signatures and rejects MIME spoofing', () => {
  const jpeg = Buffer.alloc(12); jpeg.set([0xff, 0xd8, 0xff]);
  assert.equal(detectPrivateImage(jpeg, 'image/jpeg')?.extension, 'jpg');
  assert.equal(detectPrivateImage(jpeg, 'image/png'), null);
  assert.equal(detectPrivateImage(Buffer.from('<svg></svg>'), 'image/svg+xml'), null);
});

test('pickup confirmation codes are six digits, keyed, and compared safely', () => {
  const code = createPickupConfirmationCode();
  const context = { userId: 7, pickupId: 42, contactId: 9, email: 'verified@example.invalid' };
  const digest = digestPickupConfirmationCode(code, 'unit-test-secret', context);
  assert.equal(isPickupConfirmationCodeValid(code), true);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(matchesPickupConfirmationCode(code, digest, 'unit-test-secret', context), true);
  assert.equal(matchesPickupConfirmationCode('000000', digest, 'unit-test-secret', context), code === '000000');
  assert.equal(matchesPickupConfirmationCode(code, digest, 'different-secret', context), false);
  for (const changed of [{ userId: 8 }, { pickupId: 43 }, { contactId: 10 }, { email: 'other@example.invalid' }]) {
    assert.equal(matchesPickupConfirmationCode(code, digest, 'unit-test-secret', { ...context, ...changed }), false);
  }
  assert.equal(isPickupConfirmationCodeValid('12345'), false);
  assert.equal(isPickupConfirmationCodeValid('12345x'), false);
});
