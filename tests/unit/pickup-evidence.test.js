import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { matchesOriginal, pickupCaption, stampedPickupPhoto, validPickupImage } from '../../backend/src/services/pickup-photo.js';
import { canAcceptPickup } from '../../backend/src/services/pickup-review.js';
import { pickupRequestSchema } from '../../backend/src/validators/pickup.js';

test('stamped copy retains the original and shows client, recorded GPS, accuracy and IST date rollover', async () => {
  const png = await sharp({ create: { width: 1024, height: 600, channels: 3, background: '#adcbae' } }).png().toBuffer();
  const record = {
    client_user_id: 12, gps_lat: '10.5910281', gps_lng: '76.2', gps_accuracy_m: '4.10',
    gps_captured_at: new Date('2026-01-01T18:31:04Z'), byte_size: png.length,
    sha256: createHash('sha256').update(png).digest('hex'),
  };
  assert.equal(await validPickupImage(png, 'image/png'), true);
  assert.equal(await validPickupImage(png.subarray(0, 20), 'image/png'), false);
  const lines = pickupCaption(8, record);
  assert.match(lines[0], /Pickup #8.*Client #12/);
  assert.match(lines[1], /10.591028, 76.200000.*4.1 m/);
  assert.match(lines[2], /02 Jan 2026.*00:01:04 IST/);
  const copy = await stampedPickupPhoto(png, 8, record);
  assert.equal(matchesOriginal(png, record), true);
  assert.equal(matchesOriginal(copy, record), false);
  assert.equal(matchesOriginal(png, { ...record, sha256: '0'.repeat(64) }), false);
  const meta = await sharp(copy).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.height, 738);
  const pixels = await sharp(copy).extract({ left: 0, top: 600, width: 1024, height: 138 }).greyscale().raw().toBuffer();
  assert.ok(pixels.filter(n => n > 200).length > 500, 'caption text must be visible');
});

test('pickup acceptance requires the assigned photo and an exact match on every source and the reported total', async () => {
  const pickup = { id: 8, driver_user_id: 5, gps_check: 'inside', photo_status: 'uploaded', actual_weight_kg: '10.000' };
  const check = overrides => canAcceptPickup({
    async execute(sql, values) {
      assert.deepEqual(values, [8, 5, 8]);
      assert.match(sql, /a.requested_weight_kg <> a.collected_weight_kg/);
      return [[{ sources: 2, collected: 10, photos: 1, mismatches: 0, ...overrides }]];
    },
  }, pickup);
  assert.equal(await check({}), true);
  for (const invalid of [{ sources: 0 }, { photos: 0 }, { collected: 9 }, { mismatches: 2 }]) {
    assert.equal(await check(invalid), false);
  }
});

test('pickup dates and weights must survive storage without silent rounding or calendar overflow', () => {
  const schema = (requestedWeightKg, desiredDate) => pickupRequestSchema.safeParse({
    allocations: [{ dailyLogId: 1, requestedWeightKg }], desiredDate,
  }).success;
  assert.ok(schema(0.001, '2028-02-29'));
  assert.equal(schema(0.0001), false);
  assert.equal(schema(1.0005), false);
  assert.equal(schema(1, '2026-02-29'), false);
});
