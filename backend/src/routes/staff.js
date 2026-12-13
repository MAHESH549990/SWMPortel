import { Router } from 'express';
import { stampBags } from '../services/bags.js';
import { reviewRevision } from '../services/pickup-corrections.js';
import { canAcceptPickup } from '../services/pickup-review.js';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { pickupAssignmentSchema, pickupReviewSchema } from '../validators/pickup.js';
import { approvedBounds, getLatestPickupPoints } from '../services/pickup-location.js';

const router = Router();
router.use(requireUser);

export function requireStaffTab(tabKey, roles = ['supervisor', 'nagar_nigam']) {
  return async (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'This workspace section is not available to this staff role.' } });
    try {
      const [[permission]] = await pool.execute('SELECT user_id FROM user_tab_permissions WHERE user_id=? AND tab_key=? LIMIT 1', [req.user.id, tabKey]);
      if (!permission) return res.status(403).json({ error: { code: 'TAB_ACCESS_DENIED', message: 'An administrator has not granted this workspace section.' } });
      next();
    } catch (error) { next(error); }
  };
}

router.get('/me/access', async (req, res, next) => {
  if (!['supervisor', 'nagar_nigam'].includes(req.user.role)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'This endpoint is reserved for scoped staff accounts.' } });
  try {
    const [[permissions], [clients], [facilities]] = await Promise.all([
      pool.execute('SELECT tab_key FROM user_tab_permissions WHERE user_id=? ORDER BY tab_key', [req.user.id]),
      pool.execute('SELECT client_user_id FROM user_client_scopes WHERE user_id=? ORDER BY client_user_id', [req.user.id]),
      pool.execute('SELECT facility_id FROM user_facility_scopes WHERE user_id=? ORDER BY facility_id', [req.user.id]),
    ]);
    res.json({ data: { role: req.user.role, tabKeys: permissions.map((row) => row.tab_key), clientUserIds: clients.map((row) => Number(row.client_user_id)), facilityIds: facilities.map((row) => Number(row.facility_id)) } });
  } catch (error) { next(error); }
});

router.get('/clients', requireStaffTab('client_records'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT u.id,u.name,u.email,u.status,u.created_at,p.company_name,p.onboarding_status
       FROM user_client_scopes s JOIN users u ON u.id=s.client_user_id AND u.role='client'
       LEFT JOIN client_profiles p ON p.client_user_id=u.id WHERE s.user_id=? ORDER BY u.name,u.id LIMIT 300`,
      [req.user.id],
    );
    res.json({ data: { clients: rows.map((row) => ({ ...row, id: Number(row.id) })) } });
  } catch (error) { next(error); }
});

router.get('/pickup-assignments', requireStaffTab('pickup_assignments', ['supervisor']), async (req, res, next) => {
  try {
    const [pickups, drivers] = await Promise.all([
      pool.execute(`SELECT p.id,p.status,p.desired_date AS desiredDate,p.requested_at AS requestedAt,c.name AS clientName,
          COUNT(a.id) AS sourceCount,CAST(COALESCE(SUM(a.requested_weight_kg),0) AS CHAR) AS requestedKg
        FROM pickups p JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?
        JOIN users c ON c.id=p.client_user_id LEFT JOIN pickup_log_allocations a ON a.pickup_id=p.id
        WHERE p.status='requested' GROUP BY p.id,p.status,p.desired_date,p.requested_at,c.name
        ORDER BY p.requested_at ASC,p.id ASC LIMIT 100`, [req.user.id]),
      pool.execute("SELECT id,name FROM users WHERE role='driver' AND status='active' ORDER BY name,id LIMIT 200"),
    ]);
    res.json({ data: {
      pickups: pickups[0].map((row) => ({ ...row, id: Number(row.id), sourceCount: Number(row.sourceCount), requestedKg: Number(row.requestedKg) })),
      drivers: drivers[0].map((row) => ({ ...row, id: Number(row.id) })),
    } });
  } catch (error) { next(error); }
});

router.patch('/pickup-assignments/:pickupId', requireStaffTab('pickup_assignments', ['supervisor']), requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = pickupAssignmentSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the assignment details.' } });
  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (!Number.isFinite(scheduledAt.valueOf()) || scheduledAt.valueOf() <= Date.now()) return res.status(422).json({ error: { code: 'INVALID_SCHEDULE', message: 'Choose a future scheduled pickup time.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute(`SELECT p.id,p.client_user_id,p.status FROM pickups p
      JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?
      WHERE p.id=? FOR UPDATE`, [req.user.id, pickupId]);
    if (!pickup) { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_FOUND', message: 'No pickup request was found in your client scope.' } }); }
    if (pickup.status !== 'requested') { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NOT_ASSIGNABLE', message: 'Only a new pickup request can be assigned.' } }); }
    const [[driver]] = await connection.execute("SELECT id FROM users WHERE id=? AND role='driver' AND status='active' FOR UPDATE", [parsed.data.driverUserId]);
    if (!driver) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_DRIVER', message: 'Select an active driver account.' } }); }
    await stampBags(connection, pickupId, req.user.id, 'assigned');
    await connection.execute(`UPDATE pickups SET status='assigned',driver_user_id=?,vehicle_number=?,scheduled_at=?,assigned_at=UTC_TIMESTAMP(),assigned_by=? WHERE id=?`,
      [driver.id, parsed.data.vehicleNumber, scheduledAt.toISOString().slice(0, 19).replace('T', ' '), req.user.id, pickupId]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [req.user.id, pickup.client_user_id, 'pickup.assigned_by_supervisor', JSON.stringify({ pickupId, driverUserId: Number(driver.id), vehicleNumber: parsed.data.vehicleNumber }), req.requestId]);
    await connection.commit();
    res.json({ data: { id: pickupId }, message: 'Driver and collection schedule assigned.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.get('/pickup-tracking', requireStaffTab('pickup_assignments', ['supervisor']), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT s.id AS session_id,s.pickup_id,s.status AS tracking_status,s.started_at,s.last_location_at,
        s.origin_geofence_status,p.status AS pickup_status,p.vehicle_number,c.name AS client_name,d.name AS driver_name,
        cp.geofence_min_lat,cp.geofence_min_lng,cp.geofence_max_lat,cp.geofence_max_lng
       FROM pickup_location_tracking_sessions s JOIN pickups p ON p.id=s.pickup_id
       JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?
       JOIN users c ON c.id=p.client_user_id JOIN users d ON d.id=s.driver_user_id
       LEFT JOIN client_profiles cp ON cp.client_user_id=p.client_user_id AND cp.onboarding_status='approved'
       WHERE s.status IN ('active','paused') AND d.status='active' AND p.driver_user_id=s.driver_user_id
         AND p.status IN ('assigned','driver_picked','exception','supervisor_reviewed')
       ORDER BY CASE WHEN s.status='active' THEN 0 ELSE 1 END,s.last_location_at DESC,s.id DESC LIMIT 200`, [req.user.id],
    );
    const latestPoints = await getLatestPickupPoints(rows.map((row) => row.session_id));
    res.json({ data: { sessions: rows.map((row) => {
      const point = latestPoints.get(Number(row.session_id));
      return {
      sessionId: Number(row.session_id), pickupId: Number(row.pickup_id), trackingStatus: row.tracking_status,
      pickupStatus: row.pickup_status, startedAt: row.started_at, lastLocationAt: row.last_location_at,
      originGeofenceStatus: row.origin_geofence_status, clientName: row.client_name, driverName: row.driver_name,
      vehicleNumber: row.vehicle_number, latitude: point?.latitude == null ? null : Number(point.latitude),
      longitude: point?.longitude == null ? null : Number(point.longitude), accuracyM: point?.accuracy_m == null ? null : Number(point.accuracy_m),
      capturedAt: point?.captured_at ?? null, geofenceStatus: point?.geofence_status ?? null,
      approvedBounds: approvedBounds(row),
      };
    }) } });
  } catch (error) { next(error); }
});

router.get('/facilities', requireStaffTab('mrf_operations'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT f.id,f.facility_name AS facilityName,f.address,f.status
       FROM user_facility_scopes s JOIN mrf_facilities f ON f.id=s.facility_id WHERE s.user_id=? ORDER BY f.facility_name,f.id LIMIT 300`,
      [req.user.id],
    );
    res.json({ data: { facilities: rows.map((row) => ({ ...row, id: Number(row.id) })) } });
  } catch (error) { next(error); }
});

router.get('/facilities/:facilityId/movements', requireStaffTab('mrf_operations'), async (req, res, next) => {
  const facilityId = Number(req.params.facilityId);
  if (!Number.isSafeInteger(facilityId) || facilityId < 1) return res.status(404).json({ error: { code: 'FACILITY_NOT_FOUND', message: 'MRF facility was not found.' } });
  try {
    const [[scope]] = await pool.execute('SELECT facility_id FROM user_facility_scopes WHERE user_id=? AND facility_id=? LIMIT 1', [req.user.id, facilityId]);
    if (!scope) return res.status(404).json({ error: { code: 'FACILITY_NOT_FOUND', message: 'MRF facility was not found.' } });
    const [rows] = await pool.execute(
      `SELECT m.id,m.category_id AS categoryId,c.name AS categoryName,m.movement_type AS movementType,m.quantity_kg AS quantityKg,m.created_at AS createdAt
       FROM mrf_inventory_movements m JOIN waste_categories c ON c.id=m.category_id WHERE m.facility_id=? ORDER BY m.id DESC LIMIT 200`,
      [facilityId],
    );
    res.json({ data: { movements: rows.map((row) => ({ ...row, id: Number(row.id), categoryId: Number(row.categoryId), quantityKg: Number(row.quantityKg) })) } });
  } catch (error) { next(error); }
});

router.get('/pickup-reviews', requireStaffTab('pickup_review', ['supervisor']), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.id,p.status,p.vehicle_number,p.scheduled_at,c.name AS client_name,
        d.name AS driver_name,s.actual_weight_kg,s.gps_check,s.gps_accuracy_m,s.gps_captured_at,
        s.photo_status,s.review_status,s.notes,
        (SELECT MAX(cr.id) FROM pickup_corrections cr WHERE cr.pickup_id=p.id) AS revision,
        COALESCE((SELECT SUM(a.requested_weight_kg) FROM pickup_log_allocations a WHERE a.pickup_id=p.id),0) AS requested_kg,
        COALESCE((SELECT SUM(a.collected_weight_kg) FROM pickup_log_allocations a WHERE a.pickup_id=p.id),0) AS collected_kg,
        (SELECT COUNT(*) FROM pickup_photos ph WHERE ph.pickup_id=p.id) AS photo_count
       FROM pickups p JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?
       JOIN users c ON c.id=p.client_user_id LEFT JOIN users d ON d.id=p.driver_user_id
       JOIN pickup_driver_submissions s ON s.pickup_id=p.id
       WHERE p.status IN ('driver_picked','exception')
       ORDER BY p.id DESC LIMIT 100`, [req.user.id],
    );
    res.json({ data: { pickups: rows.map((row) => ({ ...row, id: Number(row.id), actualWeightKg: Number(row.actual_weight_kg), requestedKg: Number(row.requested_kg), collectedKg: Number(row.collected_kg), photoCount: Number(row.photo_count) })) } });
  } catch (error) { next(error); }
});

router.patch('/pickup-reviews/:pickupId', requireStaffTab('pickup_review', ['supervisor']), requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = pickupReviewSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the review.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute(
      `SELECT p.id,p.client_user_id,p.driver_user_id,p.status,s.actual_weight_kg,s.gps_check,s.photo_status,s.client_confirmation_status
       FROM pickups p JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?
       JOIN pickup_driver_submissions s ON s.pickup_id=p.id WHERE p.id=? FOR UPDATE`, [req.user.id, pickupId],
    );
    if (!pickup || !['driver_picked','exception'].includes(pickup.status)) { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_REVIEWABLE', message: 'No assigned pickup is awaiting supervisor review.' } }); }
    let status = 'exception';
    if (await reviewRevision(connection,req,res,pickup,parsed.data)) return;
    let reviewStatus = 'exception';
    if (parsed.data.decision === 'reviewed') {
      if (!await canAcceptPickup(connection, pickup)) {
        await connection.rollback();
        return res.status(409).json({ error: { code: 'PICKUP_REQUIRES_EXCEPTION', message: 'Location, measured weight or photo evidence needs exception review before acceptance.' } });
      }
      status = 'supervisor_reviewed';
      reviewStatus = 'accepted';
    }
    await stampBags(connection, pickupId, req.user.id, reviewStatus === 'accepted' ? 'reviewed' : 'exception');
    await connection.execute('UPDATE pickups SET status=? WHERE id=?', [status, pickupId]);
    await connection.execute('UPDATE pickup_driver_submissions SET review_status=?,reviewer_user_id=?,reviewed_at=UTC_TIMESTAMP(),review_remarks=? WHERE pickup_id=?', [reviewStatus, req.user.id, parsed.data.remarks || null, pickupId]);
    if (reviewStatus === 'accepted') await connection.execute("UPDATE pickup_driver_submissions SET client_confirmation_status='pending',client_confirmed_at=NULL WHERE pickup_id=?", [pickupId]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, pickup.client_user_id, parsed.data.decision === 'reviewed' ? 'pickup.reviewed_by_supervisor' : 'pickup.supervisor_exception_flagged', JSON.stringify({ pickupId, reviewStatus, remarks: parsed.data.remarks || null }), req.requestId]);
    await connection.commit();
    res.json({ data: { id: pickupId, status, reviewStatus }, message: status === 'supervisor_reviewed' ? 'Pickup evidence accepted. Client confirmation remains required.' : 'Pickup flagged for follow-up.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.get('/municipal-summary', requireStaffTab('municipal_reports', ['nagar_nigam']), async (req, res, next) => {
  try {
    const [clients, facilities] = await Promise.all([
      pool.execute(`SELECT u.id,u.name,p.company_name,COALESCE(SUM(l.measured_weight_kg),0) AS measured_kg,COUNT(l.id) AS log_count
        FROM user_client_scopes s JOIN users u ON u.id=s.client_user_id AND u.role='client'
        LEFT JOIN client_profiles p ON p.client_user_id=u.id
        LEFT JOIN client_daily_waste_logs l ON l.client_user_id=u.id
        WHERE s.user_id=? GROUP BY u.id,u.name,p.company_name ORDER BY u.name,u.id LIMIT 300`, [req.user.id]),
      pool.execute(`SELECT f.id,f.facility_name AS facilityName,c.id AS categoryId,c.name AS categoryName,
        COALESCE(SUM(CASE WHEN m.stock_effect='in' OR (m.stock_effect IS NULL AND m.movement_type IN ('receipt','adjustment_in','processing_in')) THEN m.quantity_kg
          WHEN m.stock_effect='out' OR (m.stock_effect IS NULL AND m.movement_type IN ('dispatch','adjustment_out','processing_out')) THEN -m.quantity_kg ELSE 0 END),0) AS stock_kg
        FROM user_facility_scopes s JOIN mrf_facilities f ON f.id=s.facility_id
        LEFT JOIN mrf_inventory_movements m ON m.facility_id=f.id
        LEFT JOIN waste_categories c ON c.id=m.category_id
        WHERE s.user_id=? GROUP BY f.id,f.facility_name,c.id,c.name ORDER BY f.facility_name,c.name LIMIT 1000`, [req.user.id]),
    ]);
    res.json({ data: {
      clients: clients[0].map((row) => ({ ...row, id: Number(row.id), measuredKg: Number(row.measured_kg), logCount: Number(row.log_count) })),
      facilities: facilities[0].map((row) => ({ ...row, id: Number(row.id), categoryId: row.categoryId == null ? null : Number(row.categoryId), stockKg: Number(row.stock_kg) })),
    } });
  } catch (error) { next(error); }
});

export default router;
