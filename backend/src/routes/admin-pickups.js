import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { pickupAssignmentSchema } from '../validators/pickup.js';

const router = Router();
router.use(requireUser, requireRole('admin'));

router.get('/', async (_req, res, next) => {
  try {
    const [rows, drivers] = await Promise.all([
      pool.execute(
        `SELECT p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at, p.requested_at, p.assigned_at,
          c.id AS client_user_id, c.name AS client_name,
          d.id AS driver_user_id, d.name AS driver_name,
          a.daily_waste_log_id, a.requested_weight_kg, a.collected_weight_kg, l.measured_on,
          wc.name AS category_name
         FROM pickups p JOIN users c ON c.id=p.client_user_id
         LEFT JOIN users d ON d.id=p.driver_user_id
         JOIN pickup_log_allocations a ON a.pickup_id=p.id
         JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
         JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
         JOIN waste_categories wc ON wc.id=wd.category_id
         ORDER BY p.id DESC, a.id ASC LIMIT 300`,
      ),
      pool.execute("SELECT id, name FROM users WHERE role='driver' AND status='active' ORDER BY name ASC LIMIT 200"),
    ]);
    const [items] = rows;
    const [activeDrivers] = drivers;
    const byId = new Map();
    for (const row of items) {
      let pickup = byId.get(Number(row.id));
      if (!pickup) {
        pickup = { id: Number(row.id), status: row.status, desiredDate: row.desired_date, scheduledAt: row.scheduled_at, vehicleNumber: row.vehicle_number, requestedAt: row.requested_at, assignedAt: row.assigned_at, clientUserId: Number(row.client_user_id), clientName: row.client_name, driverUserId: row.driver_user_id == null ? null : Number(row.driver_user_id), driverName: row.driver_name, allocations: [] };
        byId.set(pickup.id, pickup);
      }
      pickup.allocations.push({ dailyLogId: Number(row.daily_waste_log_id), measuredOn: row.measured_on, categoryName: row.category_name, requestedWeightKg: Number(row.requested_weight_kg), collectedWeightKg: row.collected_weight_kg == null ? null : Number(row.collected_weight_kg) });
    }
    res.json({ data: { pickups: [...byId.values()], drivers: activeDrivers.map((d) => ({ id: Number(d.id), name: d.name })) } });
  } catch (error) { next(error); }
});

router.patch('/:pickupId/assign', requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = pickupAssignmentSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the assignment details.' } });
  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (!Number.isFinite(scheduledAt.valueOf()) || scheduledAt.valueOf() <= Date.now()) return res.status(422).json({ error: { code: 'INVALID_SCHEDULE', message: 'Choose a future scheduled pickup time.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute('SELECT id, client_user_id, status FROM pickups WHERE id=? FOR UPDATE', [pickupId]);
    if (!pickup) { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_FOUND', message: 'Pickup request was not found.' } }); }
    if (pickup.status !== 'requested') { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NOT_ASSIGNABLE', message: 'Only a new pickup request can be assigned.' } }); }
    const [[driver]] = await connection.execute("SELECT id FROM users WHERE id=? AND role='driver' AND status='active' FOR UPDATE", [parsed.data.driverUserId]);
    if (!driver) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_DRIVER', message: 'Select an active driver account.' } }); }
    await connection.execute(
      `UPDATE pickups SET status='assigned', driver_user_id=?, vehicle_number=?, scheduled_at=?, assigned_at=UTC_TIMESTAMP(), assigned_by=? WHERE id=?`,
      [driver.id, parsed.data.vehicleNumber, scheduledAt.toISOString().slice(0, 19).replace('T', ' '), req.user.id, pickupId],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, 'pickup.assigned', JSON.stringify({ pickupId, driverUserId: Number(driver.id), vehicleNumber: parsed.data.vehicleNumber }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { id: pickupId }, message: 'Driver and collection schedule assigned.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
