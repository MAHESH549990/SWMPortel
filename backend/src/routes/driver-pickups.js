import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';

const router = Router();
router.use(requireUser, requireRole('driver'));

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at,
        u.name AS client_name, a.daily_waste_log_id, a.requested_weight_kg, wc.name AS category_name, l.measured_on
       FROM pickups p JOIN users u ON u.id=p.client_user_id
       JOIN pickup_log_allocations a ON a.pickup_id=p.id
       JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
       JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
       JOIN waste_categories wc ON wc.id=wd.category_id
       WHERE p.driver_user_id=? AND p.status='assigned'
       ORDER BY p.scheduled_at ASC, p.id ASC, a.id ASC LIMIT 200`,
      [req.user.id],
    );
    const pickups = new Map();
    for (const row of rows) {
      let item = pickups.get(Number(row.id));
      if (!item) {
        item = { id: Number(row.id), status: row.status, desiredDate: row.desired_date, vehicleNumber: row.vehicle_number, scheduledAt: row.scheduled_at, clientName: row.client_name, allocations: [] };
        pickups.set(item.id, item);
      }
      item.allocations.push({ dailyLogId: Number(row.daily_waste_log_id), categoryName: row.category_name, measuredOn: row.measured_on, requestedWeightKg: Number(row.requested_weight_kg) });
    }
    res.json({ data: { pickups: [...pickups.values()] } });
  } catch (error) { next(error); }
});

export default router;
