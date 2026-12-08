import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyWasteLogSchema } from '../../backend/src/validators/daily-waste-log.js';

const validLog = () => ({
  disclosureId: 8,
  measuredOn: '2026-12-08',
  measuredWeightKg: 25.375,
  moisturePercent: 12.5,
  notes: 'Measured at the weigh station.',
});

test('accepts a valid measured daily waste record', () => {
  const parsed = dailyWasteLogSchema.safeParse(validLog());
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.measuredWeightKg, 25.375);
});

test('rejects impossible dates, nonpositive weights, and moisture outside 0 to 100', () => {
  assert.equal(dailyWasteLogSchema.safeParse({ ...validLog(), measuredOn: '2026-02-30' }).success, false);
  assert.equal(dailyWasteLogSchema.safeParse({ ...validLog(), measuredWeightKg: 0 }).success, false);
  assert.equal(dailyWasteLogSchema.safeParse({ ...validLog(), moisturePercent: 100.01 }).success, false);
});

test('rejects fields that could let a client set ownership or workflow state', () => {
  assert.equal(dailyWasteLogSchema.safeParse({ ...validLog(), clientUserId: 1 }).success, false);
  assert.equal(dailyWasteLogSchema.safeParse({ ...validLog(), status: 'approved' }).success, false);
});
