import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import decode from 'jsqr';
import sharp from 'sharp';
import { validatePacking, verifyScans, packingSchema } from '../../backend/src/services/bags.js';
import { dailyWasteLogSchema } from '../../backend/src/validators/daily-waste-log.js';
import { collectionDueOn, collectionAlert } from '../../backend/src/services/compliance-utils.js';

const rule = { id: 3, capacity_kg: '5.000', supply_mode:'issued', issued:8, damaged:1, used:4 };
const packing = { typeId:3, weights:[2.501,2.499,5], reference:randomUUID() };

test('bag count is checked against both physical stock and individual net weights', () => {
  assert.deepEqual(validatePacking(rule,packing,10), {minimum:2, extra:1});
  assert.throws(() => validatePacking(rule,{...packing, weights:[4.999,5.001]},10), /exceed/);
  assert.throws(() => validatePacking(rule,packing,10.001), /add up/);
  assert.throws(() => validatePacking({...rule,damaged:2},packing,10), /Insufficient/);
  assert.throws(() => validatePacking(rule,{...packing,typeId:1},10), /active bag/);
  assert.deepEqual(validatePacking({...rule,supply_mode:'self',issued:0},packing,10), {minimum:2,extra:1});
});

test('clients cannot provide their own labels or fractional grams', () => {
  assert.equal(packingSchema.safeParse({...packing, label_code:'hi'}).success, false);
  for (const weights of [[],[0],[-1],[1.0001],new Array(101).fill(1)]) {
    assert.equal(packingSchema.safeParse({...packing,weights}).success, false);
  }
  assert.equal(dailyWasteLogSchema.safeParse({ disclosureId:2, measuredOn:'2026-12-01', measuredWeightKg:0.00001 }).success,false);
});

test('each handover requires a complete set without repeats, substitutions or cross-log weight swaps', () => {
  const rows = [{ label_code:'A',log_id:10,net_kg:'5.002' }, {label_code:'B',log_id:11,net_kg:'3.998'}];
  const amounts = (x,y) => new Map([[10,{collectedWeightKg:x}], [11,{collectedWeightKg:y}]]);
  verifyScans(rows,['B','A'],amounts(5.002,3.998));
  verifyScans([],[]);
  for (const codes of [[],['A'],['A','A'],['A','C'],['A','B','B']]) {
    assert.throws(() => verifyScans(rows,codes), {code:'BAG_SCAN_MISMATCH'});
  }
  assert.throws(() => verifyScans(rows,['B','A'],amounts(5,4)),{code:'BAG_WEIGHT_MISMATCH'});
});

test('opaque printable QR survives image encoding and local decoding', async () => {
  const code='AE3291C1BDF2221C23592D19';
  const file = await QRCode.toBuffer(code, {width:240,margin:4,errorCorrectionLevel:'Q'});
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject:true });
  assert.equal(decode(new Uint8ClampedArray(data),info.width,info.height)?.data,code);
});

test('collection due dates handle custom days, calendar months and leap years', () => {
  assert.equal(collectionDueOn('2026-01-31','monthly'),'2026-02-28');
  assert.equal(collectionDueOn('2024-02-29','yearly'),'2025-02-28');
  assert.equal(collectionDueOn('2025-12-31','quarterly'),'2026-03-31');
  assert.equal(collectionDueOn('2025-08-31','half_yearly'),'2026-02-28');
  assert.equal(collectionDueOn('2026-12-03','custom_days',2),'2026-12-05');
  assert.equal(collectionDueOn('2026-12-03','custom_days',null),null);
});

test('trigger once on reaching either limit, with no alert for fully collected waste', () => {
  const row = { measuredKg:'10.000', thresholdKg:'10.000', measuredOn:'2026-12-01', frequency:'weekly' };
  assert.equal(collectionAlert(row,'2026-12-01').reached,true);
  assert.equal(collectionAlert({...row, measuredKg:'9.999'},'2026-12-07'),null);
  assert.equal(collectionAlert({...row, thresholdKg:null},'2026-12-08').overdue,true);
  assert.equal(collectionAlert({...row, measuredKg:'0.000'},'2026-12-09'),null);
});
