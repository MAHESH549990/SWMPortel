import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDynamicFieldValues } from '../../backend/src/services/dynamic-fields.js';
import { documentaryEvidenceSchema, isCalendarDate } from '../../backend/src/validators/documentary-evidence.js';

const base = {
  evidenceDate: '2026-12-09', categoryId: 4, quantityKg: '12.500', recyclerName: 'Authorized Recycler',
};

test('Form 5 accepts a valid evidence record and normalizes omitted optional values', () => {
  const result = documentaryEvidenceSchema.safeParse(base);
  assert.equal(result.success, true);
  assert.equal(result.data.weighbridgeSlipNumber, '');
  assert.deepEqual(result.data.customFields, {});
});

test('Form 5 rejects impossible dates, zero or malformed quantities, and unexpected ownership fields', () => {
  for (const invalid of [
    { ...base, evidenceDate: '2026-02-30' },
    { ...base, quantityKg: '0' },
    { ...base, quantityKg: '-1' },
    { ...base, quantityKg: '1.1234' },
    { ...base, clientUserId: 900 },
  ]) assert.equal(documentaryEvidenceSchema.safeParse(invalid).success, false);
  assert.equal(isCalendarDate('2026-02-30'), false);
  assert.equal(isCalendarDate('2026-12-09'), true);
});

test('dynamic Form 5 fields enforce required values, option lists, and private file uploads', () => {
  const fields = [
    { field_key: 'recovery_route', label: 'Recovery route', field_type: 'select', is_required: 1, options: '["reuse","recycle"]', schema_version: 2 },
    { field_key: 'quantity_note', label: 'Quantity note', field_type: 'text', is_required: 0, schema_version: 2 },
    { field_key: 'recycler_certificate', label: 'Recycler certificate', field_type: 'file', is_required: 1, schema_version: 2 },
  ];
  assert.match(validateDynamicFieldValues(fields, {}).error, /Recovery route/);
  assert.match(validateDynamicFieldValues(fields, { recovery_route: 'burn' }).error, /listed options/);
  assert.match(validateDynamicFieldValues(fields, { recovery_route: 'recycle', recycler_certificate: 'fake-path.pdf' }).error, /private attachment/);
  const accepted = validateDynamicFieldValues(fields, { recovery_route: 'recycle', quantity_note: 'verified' });
  assert.equal(accepted.error, undefined);
  assert.equal(accepted.schemaVersion, 2);
  assert.deepEqual(accepted.requiredFiles, [{ key: 'recycler_certificate', required: true }]);
});

test('versioned dynamic definitions preserve archived values while requiring current fields only on submission', () => {
  const definitions = [
    { field_key: 'old_site_code', label: 'Old site code', field_type: 'text', is_required: 1, schema_version: 1, active: 0 },
    { field_key: 'new_site_code', label: 'Current site code', field_type: 'text', is_required: 1, schema_version: 1, active: 1 },
  ];
  const draft = validateDynamicFieldValues(definitions, { old_site_code: 'PLANT-7' }, { requireRequired: false });
  assert.equal(draft.error, undefined);
  assert.deepEqual(draft.values, { old_site_code: 'PLANT-7' });
  assert.match(validateDynamicFieldValues(definitions, { old_site_code: 'PLANT-7' }).error, /Current site code/);
  assert.match(validateDynamicFieldValues(definitions, { unknown_old_key: 'x' }).error, /not in the active form definition/);
});
