import test from 'node:test';
import assert from 'node:assert/strict';
import { dateInTimeZone, documentExpirySeverity, exceedsWeightThreshold, operationalAlertEventKey, reminderEventKey, reminderRunKey } from '../../backend/src/services/compliance-utils.js';

test('compliance date calculations use the configured business date', () => {
  assert.equal(dateInTimeZone(new Date('2026-12-09T19:00:00.000Z'), 'Asia/Kolkata'), '2026-12-10');
  assert.deepEqual(documentExpirySeverity('2026-12-10', '2026-12-10', 30), { daysRemaining: 0, severity: 'error' });
  assert.deepEqual(documentExpirySeverity('2026-12-15', '2026-12-10', 30), { daysRemaining: 5, severity: 'warning' });
  assert.equal(documentExpirySeverity('2027-02-01', '2026-12-10', 30), null);
  assert.equal(documentExpirySeverity('2026-02-30', '2026-12-10', 30), null);
});

test('a database DATE reaches the expiry check without changing calendar day', () => {
  assert.deepEqual(documentExpirySeverity(new Date('2026-12-14T00:00:00.000Z'),'2026-12-14',1),{daysRemaining:0,severity:'error'});
  assert.equal(documentExpirySeverity(new Date(NaN),'2026-12-14',1),null);
});

test('Form 3 threshold comparison keeps exact three-decimal kilogram precision', () => {
  assert.equal(exceedsWeightThreshold('12.501', '12.500'), true);
  assert.equal(exceedsWeightThreshold('12.500', '12.500'), false);
  assert.equal(exceedsWeightThreshold('12.499', '12.500'), false);
  assert.equal(exceedsWeightThreshold('12.5001', '12.500'), false);
  assert.equal(exceedsWeightThreshold('-1', '12'), false);
  assert.equal(exceedsWeightThreshold('12', '0'), false);
});

test('reminder event keys are stable in a repeat window and reject invalid identifiers', () => {
  const common = { ruleId: 3, kind: 'statutory_document', sourceId: 19, repeatEveryDays: 7, timeZone: 'Asia/Kolkata' };
  const start = reminderEventKey({ ...common, date: new Date('2026-12-10T06:00:00Z') });
  const end = reminderEventKey({ ...common, date: new Date('2026-12-16T06:00:00Z') });
  const nextInterval = reminderEventKey({ ...common, date: new Date('2026-12-17T06:00:00Z') });
  assert.equal(start, end);
  assert.notEqual(start, nextInterval);
  assert.match(reminderEventKey({ ...common, repeatEveryDays: null, date: new Date('2026-12-07T06:00:00Z') }), /:once$/);
  assert.throws(() => reminderEventKey({ ...common, ruleId: -1 }), /identifiers/);
});

test('scheduled alert checks deduplicate to a 15-minute bucket and operational alerts are one per recipient', () => {
  const first = new Date('2026-12-10T06:00:00.000Z');
  const sameWindow = new Date('2026-12-10T06:14:59.000Z');
  const nextWindow = new Date('2026-12-10T06:15:00.000Z');
  assert.equal(reminderRunKey(first), reminderRunKey(sameWindow));
  assert.notEqual(reminderRunKey(first), reminderRunKey(nextWindow));
  const event = operationalAlertEventKey({ kind: 'pickup_gps_stale', sourceId: 25, userId: 7 });
  assert.equal(event, 'operational:pickup_gps_stale:25:u7');
  assert.throws(() => operationalAlertEventKey({ kind: 'other', sourceId: 25, userId: 7 }), /identifiers/);
});
