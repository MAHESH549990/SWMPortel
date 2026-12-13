import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from '../db/pool.js';
import { driverTrackingPointSchema } from '../validators/pickup.js';
import { classifyPickupGeofence, hashTrackingToken, locationCapturedAt } from '../services/driver-location.js';

const router = Router();
const activePickupStatuses = new Set(['assigned', 'driver_picked', 'exception', 'supervisor_reviewed']);
const ingestLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

router.post('/:sessionId', ingestLimiter, async (req, res, next) => {
  const sessionId = Number(req.params.sessionId);
  const uploadToken = String(req.get('x-swm-tracking-token') || '');
  const parsed = driverTrackingPointSchema.safeParse(req.body);
  if (!Number.isSafeInteger(sessionId) || sessionId < 1 || !/^[A-Za-z0-9_-]{40,50}$/.test(uploadToken)) {
    return res.status(401).json({ error: { code: 'TRACKING_TOKEN_INVALID', message: 'A valid pickup tracking token is required.' } });
  }
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_LOCATION', message: 'Location coordinates or accuracy are invalid.' } });
  const capturedAt = locationCapturedAt(parsed.data.time);
  const now = Date.now();
  if (!capturedAt || capturedAt.valueOf() > now + 60_000 || capturedAt.valueOf() < now - 7 * 86_400_000) {
    return res.status(422).json({ error: { code: 'LOCATION_TIME_INVALID', message: 'Location timestamp is outside the accepted seven-day delivery window.' } });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[session]] = await connection.execute(
      "SELECT id,pickup_id,driver_user_id,consented_at FROM pickup_location_tracking_sessions WHERE id=? AND token_hash=? AND status='active' FOR UPDATE",
      [sessionId, hashTrackingToken(uploadToken)],
    );
    if (!session) { await connection.rollback(); return res.status(401).json({ error: { code: 'TRACKING_TOKEN_INVALID', message: 'This pickup tracking session is no longer active.' } }); }
    if (capturedAt < session.consented_at) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'LOCATION_BEFORE_CONSENT', message: 'Location must be captured after sharing starts.' } });
    }
    const [[pickup]] = await connection.execute(
      `SELECT p.id,p.client_user_id,p.status AS pickup_status,u.status AS driver_status,
        cp.geofence_min_lat,cp.geofence_min_lng,cp.geofence_max_lat,cp.geofence_max_lng
       FROM pickups p JOIN users u ON u.id=p.driver_user_id
       LEFT JOIN client_profiles cp ON cp.client_user_id=p.client_user_id AND cp.onboarding_status='approved'
       WHERE p.id=? AND p.driver_user_id=? LIMIT 1`, [session.pickup_id, session.driver_user_id],
    );
    if (!pickup || pickup.driver_status !== 'active' || !activePickupStatuses.has(pickup.pickup_status)) {
      await connection.execute("UPDATE pickup_location_tracking_sessions SET status='completed',token_hash=NULL,ended_at=UTC_TIMESTAMP() WHERE id=?", [session.id]);
      await connection.commit();
      return res.status(410).json({ error: { code: 'TRACKING_SESSION_CLOSED', message: 'The assigned driver or pickup is no longer active; location sharing has stopped.' } });
    }
    const geofenceStatus = classifyPickupGeofence(parsed.data.latitude, parsed.data.longitude, pickup);
    const capturedSql = capturedAt.toISOString().slice(0, 19).replace('T', ' ');
    const [[duplicate]] = await connection.execute(
      'SELECT id FROM pickup_location_points WHERE tracking_session_id=? AND captured_at=? LIMIT 1',
      [session.id, capturedSql],
    );
    if (duplicate) {
      await connection.commit();
      return res.status(202).json({ data: { sessionId: Number(session.id), pickupId: Number(session.pickup_id), capturedAt: capturedAt.toISOString(), geofenceStatus, duplicate: true }, message: 'Location point was already received.' });
    }
    await connection.execute(
      `INSERT INTO pickup_location_points
        (tracking_session_id,pickup_id,latitude,longitude,accuracy_m,speed_mps,bearing_degrees,captured_at,geofence_status)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [session.id, session.pickup_id, parsed.data.latitude, parsed.data.longitude, parsed.data.accuracy,
        parsed.data.speed ?? null, parsed.data.bearing ?? null, capturedSql, geofenceStatus],
    );
    await connection.execute(
      `UPDATE pickup_location_tracking_sessions SET
        last_location_at=CASE WHEN last_location_at IS NULL OR last_location_at<? THEN ? ELSE last_location_at END,
        origin_geofence_status=CASE WHEN origin_geofence_status='unknown' THEN ? ELSE origin_geofence_status END
       WHERE id=?`, [capturedSql, capturedSql, geofenceStatus, session.id],
    );
    await connection.commit();
    res.status(202).json({ data: { sessionId: Number(session.id), pickupId: Number(session.pickup_id), capturedAt: capturedAt.toISOString(), geofenceStatus }, message: 'Pickup location received.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export async function stopTrackingCapability(req, res, next) {
  const sessionId = Number(req.params.sessionId);
  const uploadToken = String(req.get('x-swm-tracking-token') || '');
  if (!Number.isSafeInteger(sessionId) || sessionId < 1 || !/^[A-Za-z0-9_-]{40,50}$/.test(uploadToken)) {
    return res.status(401).json({ error: { code: 'TRACKING_TOKEN_INVALID', message: 'A valid pickup tracking token is required.' } });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[session]] = await connection.execute(
      `SELECT s.id,s.pickup_id,s.driver_user_id,p.client_user_id FROM pickup_location_tracking_sessions s
       JOIN pickups p ON p.id=s.pickup_id
       WHERE s.id=? AND s.token_hash=? AND s.status='active' FOR UPDATE`,
      [sessionId, hashTrackingToken(uploadToken)],
    );
    if (!session) {
      await connection.rollback();
      return res.status(409).json({ error: { code: 'TRACKING_ALREADY_STOPPED', message: 'This pickup location session is already stopped or expired.' } });
    }
    await connection.execute(
      "UPDATE pickup_location_tracking_sessions SET status='paused',token_hash=NULL WHERE id=?",
      [session.id],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [session.driver_user_id, session.client_user_id, 'pickup.location_tracking_paused', JSON.stringify({ pickupId: Number(session.pickup_id), sessionId: Number(session.id), source: 'mobile_capability' }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { sessionId, pickupId: Number(session.pickup_id), trackingStatus: 'paused' }, message: 'Location sharing stopped for this pickup.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
}

router.post('/:sessionId/stop', ingestLimiter, stopTrackingCapability);

export default router;
