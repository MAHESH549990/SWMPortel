import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateFifoLots, kilogramsToMilli, milliToKilograms } from '../../backend/src/services/mrf-ledger.js';

test('MRF kilogram conversion uses exact thousandths', () => {
  assert.equal(kilogramsToMilli('1000000000000.001'), 1000000000000001n);
  assert.equal(milliToKilograms(1234567n), '1234.567');
  assert.throws(() => kilogramsToMilli('0.0001'), /Invalid kilogram decimal/);
  assert.throws(() => kilogramsToMilli('-1'), /Invalid kilogram decimal/);
});

test('FIFO allocation draws across source lots in order and leaves source data intact', () => {
  const lots = [
    { movementId: 10, quantityKg: '5.000', allocatedKg: '1.250' },
    { movementId: 11, quantityKg: '7.000', allocatedKg: '0.000' },
  ];
  const plan = allocateFifoLots(lots, kilogramsToMilli('8.000'));
  assert.deepEqual(plan.allocations, [
    { movementId: 10, quantityKg: '3.750' },
    { movementId: 11, quantityKg: '4.250' },
  ]);
  assert.equal(plan.remainingMilliKg, 0n);
  assert.equal(lots[0].allocatedKg, '1.250');
});

test('FIFO reports an insufficient balance without inventing a partial success', () => {
  const plan = allocateFifoLots([{ movementId: 1, quantityKg: '2.000', allocatedKg: '1.500' }], kilogramsToMilli('1.000'));
  assert.deepEqual(plan.allocations, [{ movementId: 1, quantityKg: '0.500' }]);
  assert.equal(milliToKilograms(plan.remainingMilliKg), '0.500');
  assert.throws(() => allocateFifoLots([], 0n), /greater than zero/);
});
