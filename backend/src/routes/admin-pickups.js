import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { pickupAssignmentSchema, pickupReviewSchema } from '../validators/pickup.js';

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
          s.actual_weight_kg, s.moisture_percent AS actual_moisture_percent, s.gps_lat, s.gps_lng,
          s.gps_accuracy_m, s.gps_captured_at, s.gps_check, s.client_confirmation_status,
          s.photo_status, s.review_status, s.review_remarks, s.client_confirmation_status, s.client_confirmation_remarks, s.notes AS driver_notes,
          ph.id AS photo_id, ph.mime_type AS photo_mime_type,
          wc.name AS category_name
         FROM pickups p JOIN users c ON c.id=p.client_user_id
         LEFT JOIN users d ON d.id=p.driver_user_id
         JOIN pickup_log_allocations a ON a.pickup_id=p.id
         JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
         JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
         JOIN waste_categories wc ON wc.id=wd.category_id
         LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id
         LEFT JOIN pickup_photos ph ON ph.pickup_id=p.id
         ORDER BY p.id DESC, a.id ASC LIMIT 300`,
      ),
      pool.execute("SELECT id, name, email FROM users WHERE role='driver' AND status='active' ORDER BY name ASC LIMIT 200"),
    ]);
    const [items] = rows;
    const [activeDrivers] = drivers;
    const byId = new Map();
    for (const row of items) {
      let pickup = byId.get(Number(row.id));
      if (!pickup) {
        pickup = { id: Number(row.id), status: row.status, desiredDate: row.desired_date, scheduledAt: row.scheduled_at, vehicleNumber: row.vehicle_number, requestedAt: row.requested_at, assignedAt: row.assigned_at, clientUserId: Number(row.client_user_id), clientName: row.client_name, driverUserId: row.driver_user_id == null ? null : Number(row.driver_user_id), driverName: row.driver_name, photoUploaded: row.photo_id != null, allocations: [], submission: row.actual_weight_kg == null ? null : { actualWeightKg: Number(row.actual_weight_kg), moisturePercent: row.actual_moisture_percent == null ? null : Number(row.actual_moisture_percent), gpsLat: Number(row.gps_lat), gpsLng: Number(row.gps_lng), gpsAccuracyM: Number(row.gps_accuracy_m), gpsCapturedAt: row.gps_captured_at, gpsCheck: row.gps_check, clientConfirmationStatus: row.client_confirmation_status, clientConfirmationRemarks: row.client_confirmation_remarks, photoStatus: row.photo_status, reviewStatus: row.review_status, reviewRemarks: row.review_remarks, notes: row.driver_notes } };
        byId.set(pickup.id, pickup);
      }
      pickup.allocations.push({ dailyLogId: Number(row.daily_waste_log_id), measuredOn: row.measured_on, categoryName: row.category_name, requestedWeightKg: Number(row.requested_weight_kg), collectedWeightKg: row.collected_weight_kg == null ? null : Number(row.collected_weight_kg) });
    }
    res.json({ data: { pickups: [...byId.values()], drivers: activeDrivers.map((d) => ({ id: Number(d.id), name: d.name, email: d.email })) } });
  } catch (error) { next(error); }
});

router.get('/tracking', async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT s.id AS session_id,s.pickup_id,s.status AS tracking_status,s.started_at,s.last_location_at,
        s.origin_geofence_status,p.status AS pickup_status,p.vehicle_number,c.name AS client_name,d.name AS driver_name,
        point.latitude,point.longitude,point.accuracy_m,point.captured_at,point.geofence_status
       FROM pickup_location_tracking_sessions s JOIN pickups p ON p.id=s.pickup_id
       JOIN users c ON c.id=p.client_user_id JOIN users d ON d.id=s.driver_user_id
       LEFT JOIN pickup_location_points point ON point.id=(SELECT lp.id FROM pickup_location_points lp WHERE lp.tracking_session_id=s.id ORDER BY lp.captured_at DESC,lp.id DESC LIMIT 1)
       WHERE s.status IN ('active','paused')
       ORDER BY CASE WHEN s.status='active' THEN 0 ELSE 1 END,s.last_location_at DESC,s.id DESC LIMIT 200`,
    );
    res.json({ data: { sessions: rows.map((row) => ({
      sessionId: Number(row.session_id), pickupId: Number(row.pickup_id), trackingStatus: row.tracking_status,
      pickupStatus: row.pickup_status, startedAt: row.started_at, lastLocationAt: row.last_location_at,
      originGeofenceStatus: row.origin_geofence_status, clientName: row.client_name, driverName: row.driver_name,
      vehicleNumber: row.vehicle_number, latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude), accuracyM: row.accuracy_m == null ? null : Number(row.accuracy_m),
      capturedAt: row.captured_at, geofenceStatus: row.geofence_status,
    })) } });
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

router.patch('/:pickupId/review', requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = pickupReviewSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the review.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute(
      `SELECT p.id, p.client_user_id, p.status, s.gps_check, s.actual_weight_kg, s.client_confirmation_status, s.photo_status,
        (SELECT COUNT(*) FROM pickup_photos ph WHERE ph.pickup_id=p.id) AS photo_count
       FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id WHERE p.id=? FOR UPDATE`,
      [pickupId],
    );
    if (!pickup || !['driver_picked', 'exception'].includes(pickup.status)) { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NOT_REVIEWABLE', message: 'Only a submitted pickup awaiting review can be reviewed.' } }); }
    let nextStatus = 'exception';
    let reviewStatus = 'exception';
    if (parsed.data.decision === 'reviewed') {
      const [[weights]] = await connection.execute(
        'SELECT COALESCE(SUM(requested_weight_kg),0) AS requested_kg, COALESCE(SUM(collected_weight_kg),0) AS collected_kg FROM pickup_log_allocations WHERE pickup_id=?',
        [pickupId],
      );
      const requested = BigInt(Math.round(Number(weights.requested_kg) * 1000));
      const collected = BigInt(Math.round(Number(weights.collected_kg) * 1000));
      if (pickup.gps_check !== 'inside' || pickup.photo_status !== 'uploaded' || Number(pickup.photo_count) < 1 || requested !== collected) {
        await connection.rollback();
        return res.status(409).json({ error: { code: 'PICKUP_REQUIRES_EXCEPTION', message: 'This pickup has a location, weight or photo discrepancy. Review it as an exception with a reason.' } });
      }
      nextStatus = 'supervisor_reviewed';
      reviewStatus = 'accepted';
    }
    await connection.execute('UPDATE pickups SET status=? WHERE id=?', [nextStatus, pickupId]);
    await connection.execute(
      'UPDATE pickup_driver_submissions SET review_status=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP(), review_remarks=? WHERE pickup_id=?',
      [reviewStatus, req.user.id, parsed.data.remarks || null, pickupId],
    );
    if (parsed.data.decision === 'reviewed') {
      await connection.execute(
        "UPDATE pickup_driver_submissions SET client_confirmation_status='pending', client_confirmed_at=NULL WHERE pickup_id=?",
        [pickupId],
      );
    }
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, parsed.data.decision === 'reviewed' ? 'pickup.reviewed' : 'pickup.exception_flagged', JSON.stringify({ pickupId, reviewStatus, reviewRemarks: parsed.data.remarks || null, confirmationStatus: pickup.client_confirmation_status, photoStatus: pickup.photo_status }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { id: pickupId, status: nextStatus, reviewStatus, confirmationStatus: pickup.client_confirmation_status, photoStatus: pickup.photo_status }, message: parsed.data.decision === 'reviewed' ? 'Measured pickup details reviewed. The pickup remains open until client confirmation and required photo evidence are recorded.' : 'Pickup flagged for exception follow-up.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
