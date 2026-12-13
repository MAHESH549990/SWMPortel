import { randomBytes } from 'node:crypto';
import { z } from 'zod';

export const grams = kg => Math.round(Number(kg) * 1000);
export const preciseWeight = z.number().positive().max(1e9).refine(
  kg => grams(kg) / 1000 === kg, 'Use at most three decimal places in kilograms.',
);
export const labelList = z.array(z.string().trim().toUpperCase().regex(/^[0-9A-F]{24}$/)).max(2000).default([]);
export const packingSchema = z.object({
  typeId: z.number().int().positive(),
  weights: z.array(preciseWeight).min(1).max(100),
  reference: z.uuid(),
}).strict();

export class BagError extends Error {
  constructor(message, status = 422, code = 'BAG_VALIDATION') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function validatePacking(rule, packing, measured) {
  if (!rule || !packing || Number(rule.id) !== packing.typeId) throw new BagError('Choose an active bag for this stream.');
  const capacity = grams(rule.capacity_kg);
  const total = grams(measured);
  const weights = packing.weights.map(grams);
  if (weights.some(g => g <= 0 || g > capacity)) throw new BagError('One or more bags exceed the weight limit or are empty.');
  if (weights.reduce((sum, g) => sum + g, 0) !== total) throw new BagError('Bag weights must add up to the measured net waste.');
  if (rule.supply_mode === 'issued' && weights.length > rule.issued - rule.damaged - rule.used) {
    throw new BagError('Insufficient empty bags. Record a supply before packing.', 409, 'INSUFFICIENT_BAGS');
  }
  const minimum = Math.ceil(total / capacity);
  return { minimum, extra: weights.length - minimum };
}

export async function alertAdmins(db, key, title, message, link) {
  await db.execute(
    `INSERT INTO notifications (user_id,event_key,severity,title,message,href)
     SELECT id,?,'warning',?,?,? FROM users WHERE role='admin' AND status='active'
     ON DUPLICATE KEY UPDATE event_key=VALUES(event_key)`, [key,title,message,link]);
}

export async function checkStockLevel(db, rule, amount) {
  const before = rule.issued - rule.used - rule.damaged;
  if (rule.supply_mode !== 'issued' || before <= rule.reorder_at || before - amount > rule.reorder_at) return;
  await alertAdmins(db, 'bag.stock:' + rule.id + ':' + rule.issued, 'Empty bags running low',
    'Client #' + rule.client_user_id + ' has ' + (before-amount) + ' empty ' + rule.colour +
    ' bags left for rule #' + rule.id + '.', '/admin/bags');
}

export async function packLog(db, userId, categoryId, logId, data) {
  const [rules] = await db.execute(
    'SELECT * FROM waste_bag_types WHERE client_user_id=? AND category_id=? AND active=1 ORDER BY id FOR UPDATE',
    [userId, categoryId],
  );
  if (!rules.length && !data.packing) return null;
  const rule = rules.find(row => Number(row.id) === data.packing?.typeId);
  const result = validatePacking(rule, data.packing, data.measuredWeightKg);
  const { weights, reference } = data.packing;
  await db.execute('UPDATE waste_bag_types SET used=used+? WHERE id=?', [weights.length, rule.id]);
  try {
    await db.execute(
      "INSERT INTO waste_bag_events (type_id,actor_id,action,quantity,log_id,reference_code) VALUES (?,?,'packed',?,?,?)",
      [rule.id, userId, weights.length, logId, reference],
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new BagError('This packing record was already saved. Reload your daily log.', 409);
    throw error;
  }
  await checkStockLevel(db, rule, weights.length);
  if (result.extra > 0) {
    await alertAdmins(db, 'bag.quantity:' + logId, 'Review bag count',
      'Daily record #' + logId + ' used ' + weights.length + ' bags. The minimum by weight is ' + result.minimum + '. Check the volume and notes.',
      '/admin/bags');
  }
  const values = weights.flatMap(kg => [randomBytes(12).toString('hex').toUpperCase(), rule.id, logId, kg]);
  await db.execute('INSERT INTO waste_bags (label_code,type_id,log_id,net_kg) VALUES ' +
    weights.map(() => '(?,?,?,?)').join(','), values);
  await db.execute("INSERT INTO waste_bag_stamps (bag_id,actor_id,stage) SELECT id,?,'packed' FROM waste_bags WHERE log_id=?", [userId, logId]);
  return { ...result, count: weights.length };
}

export async function stampBags(db, pickupId, actorId, stage) {
  await db.execute(
    'INSERT INTO waste_bag_stamps (bag_id,pickup_id,actor_id,stage) SELECT id,pickup_id,?,? FROM waste_bags WHERE pickup_id=?',
    [actorId, stage, pickupId],
  );
}

// Hold the source log lock until the pickup and its complete bag selection commit.
export async function reserveBags(db, pickupId, allocations, actorId) {
  for (const item of allocations) {
    const [rows] = await db.execute('SELECT id,net_kg,pickup_id FROM waste_bags WHERE log_id=? FOR UPDATE', [item.dailyLogId]);
    const ids = item.bagIds ?? [];
    if (!rows.length && !ids.length) continue;
    const selected = rows.filter(row => row.pickup_id == null && ids.includes(Number(row.id)));
    if (selected.length !== ids.length || selected.reduce((total, row) => total + grams(row.net_kg), 0) !== grams(item.requestedWeightKg)) {
      throw new BagError('Select available whole bags matching each requested weight.', 409, 'BAG_SELECTION_MISMATCH');
    }
    const [updated] = await db.execute('UPDATE waste_bags SET pickup_id=? WHERE log_id=? AND pickup_id IS NULL AND id IN (' +
      ids.map(() => '?').join(',') + ')', [pickupId, item.dailyLogId, ...ids]);
    if (updated.affectedRows !== ids.length) throw new BagError('Bag availability changed. Refresh and retry.', 409);
  }
  await stampBags(db, pickupId, actorId, 'requested');
}

export function verifyScans(rows, labels, allocations) {
  const scans = new Set(labels);
  if (scans.size !== labels.length || scans.size !== rows.length || rows.some(row => !scans.has(row.label_code))) {
    throw new BagError('Scan each assigned bag exactly once. Check for missing or unexpected labels.', 409, 'BAG_SCAN_MISMATCH');
  }
  if (!allocations) return;
  const expected = new Map();
  for (const row of rows) expected.set(Number(row.log_id), (expected.get(Number(row.log_id)) || 0) + grams(row.net_kg));
  for (const [id, weight] of expected) {
    if (grams(allocations.get(id)?.collectedWeightKg) !== weight) {
      throw new BagError('The collected weight differs from the scanned bags. Record the discrepancy for review.', 409, 'BAG_WEIGHT_MISMATCH');
    }
  }
}

export async function checkHandover(db, pickupId, labels, allocations) {
  const [rows] = await db.execute('SELECT log_id,label_code,net_kg FROM waste_bags WHERE pickup_id=? FOR UPDATE', [pickupId]);
  verifyScans(rows, labels, allocations);
}
