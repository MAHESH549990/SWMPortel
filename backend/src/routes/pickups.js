import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { pickupRequestSchema } from '../validators/pickup.js';

const router = Router();
const pickupConfirmationSchema = z.object({
  decision: z.enum(['confirmed', 'disputed']),
  remarks: z.string().trim().max(1000).default(''),
}).strict().superRefine((value, context) => {
  if (value.decision === 'disputed' && !value.remarks) context.addIssue({ code: 'custom', path: ['remarks'], message: 'Explain what needs to be reviewed.' });
});

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

router.get('/me/pickups', requireUser, requireRole('client'), async (req, res, next) => {
  try {
    const [logs] = await pool.execute(
      `SELECT l.id, l.disclosure_id, l.measured_on, l.measured_weight_kg, c.name AS category_name,
        COALESCE(SUM(CASE WHEN p.status <> 'cancelled' THEN a.requested_weight_kg ELSE 0 END), 0) AS allocated_kg
       FROM client_daily_waste_logs l
       JOIN client_waste_disclosures d ON d.id=l.disclosure_id AND d.status='approved'
       JOIN waste_categories c ON c.id=d.category_id
       LEFT JOIN pickup_log_allocations a ON a.daily_waste_log_id=l.id
       LEFT JOIN pickups p ON p.id=a.pickup_id
       WHERE l.client_user_id=?
       GROUP BY l.id, l.disclosure_id, l.measured_on, l.measured_weight_kg, c.name
       ORDER BY l.measured_on DESC, l.id DESC LIMIT 100`,
      [req.user.id],
    );
    const [pickups] = await pool.execute(
      `SELECT p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at, p.requested_at,
        u.name AS driver_name, COUNT(a.id) AS log_count, COALESCE(SUM(a.requested_weight_kg),0) AS requested_weight_kg,
        s.actual_weight_kg, s.gps_check, s.client_confirmation_status, s.client_confirmation_remarks, s.client_confirmed_at,
        s.photo_status, s.review_status, ph.id AS photo_id
       FROM pickups p LEFT JOIN users u ON u.id=p.driver_user_id
       LEFT JOIN pickup_log_allocations a ON a.pickup_id=p.id
       LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id
       LEFT JOIN pickup_photos ph ON ph.pickup_id=p.id
       WHERE p.client_user_id=? GROUP BY p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at, p.requested_at, u.name
         , s.actual_weight_kg, s.gps_check, s.client_confirmation_status, s.client_confirmation_remarks, s.client_confirmed_at,
         s.photo_status, s.review_status, ph.id
       ORDER BY p.id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json({ data: {
      logs: logs.map((row) => {
        const measured = Number(row.measured_weight_kg);
        const allocated = Number(row.allocated_kg);
        return { id: Number(row.id), disclosureId: Number(row.disclosure_id), measuredOn: row.measured_on, categoryName: row.category_name, measuredWeightKg: measured, availableWeightKg: Math.max(0, measured - allocated) };
      }),
      pickups: pickups.map((row) => ({ ...row, id: Number(row.id), logCount: Number(row.log_count), requestedWeightKg: Number(row.requested_weight_kg), actualWeightKg: row.actual_weight_kg == null ? null : Number(row.actual_weight_kg), photoUploaded: row.photo_id != null })),
    } });
  } catch (error) { next(error); }
});

router.patch('/me/pickups/:pickupId/confirm', requireUser, requireRole('client'), requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = pickupConfirmationSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the confirmation.' } });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute(
      `SELECT p.id, p.status, s.client_confirmation_status, s.review_status, s.photo_status
       FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id
       WHERE p.id=? AND p.client_user_id=? FOR UPDATE`,
      [pickupId, req.user.id],
    );
    if (!pickup) { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_FOUND', message: 'Pickup report was not found for your organization.' } }); }
    if (pickup.status !== 'supervisor_reviewed' || pickup.review_status !== 'accepted' || pickup.client_confirmation_status !== 'pending' || pickup.photo_status !== 'uploaded') {
      await connection.rollback();
      return res.status(409).json({ error: { code: 'PICKUP_NOT_CONFIRMABLE', message: 'This pickup is not ready for client confirmation. An administrator must first review the collection evidence.' } });
    }
    const { decision, remarks } = parsed.data;
    const nextStatus = decision === 'confirmed' ? 'completed' : 'exception';
    await connection.execute(
      'UPDATE pickup_driver_submissions SET client_confirmation_status=?, client_confirmation_remarks=?, client_confirmed_at=UTC_TIMESTAMP() WHERE pickup_id=?',
      [decision, remarks || null, pickupId],
    );
    await connection.execute('UPDATE pickups SET status=? WHERE id=?', [nextStatus, pickupId]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, req.user.id, decision === 'confirmed' ? 'pickup.client_confirmed' : 'pickup.client_disputed', JSON.stringify({ pickupId, remarks: remarks || null }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { id: pickupId, status: nextStatus, confirmationStatus: decision }, message: decision === 'confirmed' ? 'Pickup confirmed and marked complete.' : 'Pickup reported for follow-up. The administrator can review your note.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/me/pickups', requireUser, requireRole('client'), requireCsrf, async (req, res, next) => {
  const parsed = pickupRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Check the pickup request.' } });
  const { desiredDate, allocations } = parsed.data;
  if (desiredDate) {
    const date = new Date(`${desiredDate}T00:00:00Z`);
    if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== desiredDate || desiredDate < todayInIndia()) {
      return res.status(422).json({ error: { code: 'INVALID_PICKUP_DATE', message: 'Choose today or a later requested collection date.' } });
    }
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const sorted = [...allocations].sort((a, b) => a.dailyLogId - b.dailyLogId);
    const checked = [];
    for (const item of sorted) {
      const [[log]] = await connection.execute(
        `SELECT l.id, l.measured_weight_kg FROM client_daily_waste_logs l
         JOIN client_waste_disclosures d ON d.id=l.disclosure_id AND d.status='approved'
         WHERE l.id=? AND l.client_user_id=? FOR UPDATE`,
        [item.dailyLogId, req.user.id],
      );
      if (!log) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_SOURCE_LOG', message: 'Each selected measurement must belong to your organization and an approved waste stream.' } }); }
      const [[allocated]] = await connection.execute(
        `SELECT COALESCE(SUM(a.requested_weight_kg),0) AS total FROM pickup_log_allocations a
         JOIN pickups p ON p.id=a.pickup_id WHERE a.daily_waste_log_id=? AND p.status <> 'cancelled'`,
        [item.dailyLogId],
      );
      const measuredMilliKg = BigInt(Math.round(Number(log.measured_weight_kg) * 1000));
      const usedMilliKg = BigInt(Math.round(Number(allocated.total) * 1000));
      const requestedMilliKg = BigInt(Math.round(item.requestedWeightKg * 1000));
      if (requestedMilliKg > measuredMilliKg - usedMilliKg) {
        await connection.rollback();
        return res.status(409).json({ error: { code: 'PICKUP_EXCEEDS_AVAILABLE', message: 'Requested pickup weight is greater than the unallocated measured amount. Refresh the page and adjust the request.' } });
      }
      checked.push({ ...item, requestedMilliKg });
    }
    const [pickupResult] = await connection.execute(
      'INSERT INTO pickups (client_user_id, status, desired_date) VALUES (?, \'requested\', ?)',
      [req.user.id, desiredDate || null],
    );
    for (const item of checked) await connection.execute(
      'INSERT INTO pickup_log_allocations (pickup_id, daily_waste_log_id, requested_weight_kg) VALUES (?, ?, ?)',
      [pickupResult.insertId, item.dailyLogId, (Number(item.requestedMilliKg) / 1000).toFixed(3)],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, req.user.id, 'pickup.requested', JSON.stringify({ pickupId: Number(pickupResult.insertId), logCount: checked.length }), req.requestId],
    );
    await connection.commit();
    res.status(201).json({ data: { id: Number(pickupResult.insertId) }, message: 'Pickup request submitted for administrator scheduling.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

router.patch('/me/pickups/:pickupId/cancel', requireUser, requireRole('client'), requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1) return res.status(422).json({ error: { code: 'INVALID_PICKUP_ID', message: 'Invalid pickup request.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute('SELECT id, status FROM pickups WHERE id=? AND client_user_id=? FOR UPDATE', [pickupId, req.user.id]);
    if (!pickup) { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_FOUND', message: 'Pickup request was not found.' } }); }
    if (pickup.status !== 'requested') { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_CANNOT_CANCEL', message: 'A request can only be cancelled before driver assignment. Contact the administrator to change a scheduled pickup.' } }); }
    await connection.execute("UPDATE pickups SET status='cancelled' WHERE id=?", [pickupId]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, req.user.id, 'pickup.cancelled', JSON.stringify({ pickupId }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { id: pickupId }, message: 'Pickup request cancelled; its measured quantity is available again.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
