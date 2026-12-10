import test from 'node:test';
import assert from 'node:assert/strict';
import { kilogramsToMilliExact, mrfEvidenceMetadataSchema, qualityAssessmentSchema, recyclerReceiptSchema } from '../../backend/src/validators/mrf-quality.js';

test('MRF quality assessment validates grade, exact weights and bounded moisture values', () => {
  const base = { sourceMovementId: 4, grade: 'B', sampledKg: '4.250', contaminatedKg: '0.125', moisturePercent: 8.25 };
  assert.equal(qualityAssessmentSchema.safeParse(base).success, true);
  for (const invalid of [
    { ...base, grade: 'F' },
    { ...base, sampledKg: '0' },
    { ...base, sampledKg: '2.000', contaminatedKg: '2.001' },
    { ...base, moisturePercent: 100.01 },
    { ...base, sourceMovementId: -2 },
    { ...base, extra: 'client controlled' },
  ]) assert.equal(qualityAssessmentSchema.safeParse(invalid).success, false);
});

test('recycler receipts require a real date, nonnegative received quantity and a receipt reference', () => {
  const base = { dispatchMovementId: 13, recyclerName: 'Authorized Recycler', receiptReference: 'RR-2026-009', receivedOn: '2026-12-10', receivedKg: '42.500' };
  assert.equal(recyclerReceiptSchema.safeParse(base).success, true);
  assert.equal(recyclerReceiptSchema.safeParse({ ...base, receivedOn: '2026-02-30' }).success, false);
  assert.equal(recyclerReceiptSchema.safeParse({ ...base, receivedKg: '-1' }).success, false);
  assert.equal(recyclerReceiptSchema.safeParse({ ...base, receiptReference: '' }).success, false);
});

test('MRF evidence metadata accepts only private evidence record types', () => {
  const base = { entityType: 'mrf_recycler_receipt', originalName: 'Receipt scan.pdf', documentType: 'recycler_receipt' };
  assert.equal(mrfEvidenceMetadataSchema.safeParse(base).success, true);
  assert.equal(mrfEvidenceMetadataSchema.safeParse({ ...base, entityType: 'user' }).success, false);
  assert.equal(kilogramsToMilliExact('1234567890123.999'), 1234567890123999n);
  assert.equal(kilogramsToMilliExact('1.1234'), null);
});
