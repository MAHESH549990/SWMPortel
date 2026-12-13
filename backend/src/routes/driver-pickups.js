import { Router } from 'express';
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { driverPickupSubmissionSchema, driverTrackingStartSchema } from '../validators/pickup.js';
import { hashTrackingToken } from '../services/driver-location.js';
import { detectPrivateImage } from '../storage/image-validation.js';
import { validPickupImage } from '../services/pickup-photo.js';
import { removePrivatePhoto, savePrivatePhoto } from '../storage/private-photos.js';

import { latestRevision } from '../services/pickup-corrections.js';
import { z } from 'zod';
import { alertAdmins, checkHandover, stampBags } from '../services/bags.js';

const router = Router();
router.use(requireUser, requireRole('driver'));

const issueSchema = z.object({
  counted: z.number().int().min(0).max(100000),
  reason: z.string().trim().min(3).max(300),
}).strict();

router.post('/:pickupId/bag-issue', requireCsrf, async (req,res) => {
  const input = issueSchema.safeParse(req.body);
  const pickupId = Number(req.params.pickupId);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !input.success) {
    return res.status(422).json({error:{code:'INVALID_BAG_ISSUE',message:'Enter the count and a reason.'}});
  }
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[pickup]] = await db.execute("SELECT client_user_id FROM pickups WHERE id=? AND driver_user_id=? AND status='assigned' FOR UPDATE", [pickupId,req.user.id]);
    const [[row]] = pickup ? await db.execute('SELECT COUNT(*) AS n FROM waste_bags WHERE pickup_id=?',[pickupId]) : [[]];
    if (!Number(row?.n)) {
      await db.rollback();
      return res.status(404).json({error:{code:'ASSIGNMENT_UNAVAILABLE',message:'No active bag assignment found.'}});
    }
    const details = {pickupId,expected:Number(row.n),...input.data};
    const key = 'bag.issue:' + pickupId + ':' + createHash('sha256').update(JSON.stringify(details)).digest('hex');
    await alertAdmins(db,key,'Check pickup #' + pickupId + ' before handover',
      'Driver counted ' + details.counted + ' of ' + details.expected + ' bags. ' + details.reason,'/admin/daily-waste-logs');
    await db.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [req.user.id,pickup.client_user_id,'pickup.bag_issue',JSON.stringify(details),req.requestId]);
    await db.commit();
    res.status(201).json({data:details,message:'Discrepancy recorded. The pickup remains open for verification.'});
  } catch (err) { await db.rollback(); throw err; }
  finally { db.release(); }
});

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at,
        u.name AS client_name, a.daily_waste_log_id, a.requested_weight_kg, wc.name AS category_name, l.measured_on,
        s.id AS submission_id, ph.id AS photo_id, s.review_status,s.review_remarks,s.photo_status,
        (SELECT MAX(cr.id) FROM pickup_corrections cr WHERE cr.pickup_id=p.id) AS revision,
        (SELECT COUNT(*) FROM waste_bags b WHERE b.pickup_id=p.id) AS bag_count,
        ts.status AS tracking_status, ts.last_location_at AS tracking_last_location_at
       FROM pickups p JOIN users u ON u.id=p.client_user_id
       JOIN pickup_log_allocations a ON a.pickup_id=p.id
       JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
       JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
       JOIN waste_categories wc ON wc.id=wd.category_id
       LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id
       LEFT JOIN pickup_location_tracking_sessions ts ON ts.pickup_id=p.id AND ts.driver_user_id=p.driver_user_id
       LEFT JOIN pickup_photos ph ON ph.pickup_id=p.id
       WHERE p.driver_user_id=? AND p.status IN ('assigned','driver_picked','exception','supervisor_reviewed')
       ORDER BY p.scheduled_at ASC, p.id ASC, a.id ASC LIMIT 200`,
      [req.user.id],
    );
    const pickups = new Map();
    for (const row of rows) {
      let item = pickups.get(Number(row.id));
      if (!item) {
        item = { id: Number(row.id), status: row.status, desiredDate: row.desired_date, vehicleNumber: row.vehicle_number, scheduledAt: row.scheduled_at, clientName: row.client_name, bagCount: Number(row.bag_count), revision: Number(row.revision) || undefined, correction: row.review_status === 'correction_requested' ? row.review_remarks : null, submitted: row.submission_id != null && row.review_status !== 'correction_requested', photoUploaded: row.photo_id != null && row.photo_status !== 'replacement_required', trackingStatus: row.tracking_status || 'not_started', trackingLastLocationAt: row.tracking_last_location_at, allocations: [] };
        pickups.set(item.id, item);
      }
      item.allocations.push({ dailyLogId: Number(row.daily_waste_log_id), categoryName: row.category_name, measuredOn: row.measured_on, requestedWeightKg: Number(row.requested_weight_kg) });
    }
    res.json({ data: { pickups: [...pickups.values()] } });
  } catch (error) { next(error); }
});

router.post('/:pickupId/tracking/start', requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = driverTrackingStartSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'TRACKING_CONSENT_REQUIRED', message: 'Confirm the tracking notice before starting location sharing.' } });
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashTrackingToken(token);
  const connection = await pool.getConnection();
  let sessionId;
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute(
      `SELECT p.id,p.client_user_id,p.status FROM pickups p JOIN users d ON d.id=p.driver_user_id
       WHERE p.id=? AND p.driver_user_id=? AND d.status='active' FOR UPDATE`, [pickupId, req.user.id],
    );
    if (!pickup || !['assigned','driver_picked','exception','supervisor_reviewed'].includes(pickup.status)) {
      await connection.rollback();
      return res.status(404).json({ error: { code: 'PICKUP_NOT_TRACKABLE', message: 'This active pickup is not assigned to your account.' } });
    }
    const [[existing]] = await connection.execute('SELECT id,driver_user_id,status FROM pickup_location_tracking_sessions WHERE pickup_id=? FOR UPDATE', [pickupId]);
    if (existing && (Number(existing.driver_user_id) !== Number(req.user.id) || existing.status === 'completed')) {
      await connection.rollback();
      return res.status(409).json({ error: { code: 'TRACKING_SESSION_CLOSED', message: 'This pickup tracking session cannot be restarted.' } });
    }
    if (existing) {
      sessionId = Number(existing.id);
      await connection.execute(
        `UPDATE pickup_location_tracking_sessions SET status='active',token_hash=?,consented_at=UTC_TIMESTAMP(),
         started_at=UTC_TIMESTAMP(),last_location_at=NULL,ended_at=NULL WHERE id=?`, [tokenHash, sessionId],
      );
    } else {
      const [created] = await connection.execute(
        `INSERT INTO pickup_location_tracking_sessions (pickup_id,driver_user_id,status,token_hash,consented_at,started_at)
         VALUES (?,?,'active',?,UTC_TIMESTAMP(),UTC_TIMESTAMP())`, [pickupId, req.user.id, tokenHash],
      );
      sessionId = Number(created.insertId);
    }
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [req.user.id, pickup.client_user_id, 'pickup.location_tracking_started', JSON.stringify({ pickupId, sessionId, consented: true }), req.requestId],
    );
    await connection.commit();
    res.status(existing ? 200 : 201).json({ data: { sessionId, uploadToken: token, uploadUrl: new URL(`/api/v1/location-ingest/${sessionId}`, env.appUrl).toString(), updateIntervalSeconds: 15 }, message: 'Live pickup location sharing started.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/:pickupId/tracking/stop', requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1) return res.status(422).json({ error: { code: 'INVALID_PICKUP', message: 'Pickup identifier is invalid.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[session]] = await connection.execute(
      `SELECT s.id,p.client_user_id FROM pickup_location_tracking_sessions s JOIN pickups p ON p.id=s.pickup_id
       WHERE s.pickup_id=? AND s.driver_user_id=? AND s.status='active' FOR UPDATE`, [pickupId, req.user.id],
    );
    if (!session) { await connection.rollback(); return res.status(404).json({ error: { code: 'TRACKING_NOT_ACTIVE', message: 'There is no active tracking session for this pickup.' } }); }
    await connection.execute("UPDATE pickup_location_tracking_sessions SET status='paused',token_hash=NULL WHERE id=?", [session.id]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [req.user.id, session.client_user_id, 'pickup.location_tracking_paused', JSON.stringify({ pickupId, sessionId: Number(session.id) }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { pickupId, trackingStatus: 'paused' }, message: 'Location sharing paused for this pickup.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/:pickupId/photo', requireCsrf, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const detected = detectPrivateImage(req.body, req.get('content-type')?.split(';')[0].trim().toLowerCase());
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !detected) return res.status(422).json({ error: { code: 'INVALID_PHOTO', message: 'Upload a JPEG, PNG or WebP image up to 5 MB.' } });
  const connection = await pool.getConnection();
  let storageKey;
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute("SELECT id, client_user_id, status FROM pickups WHERE id=? AND driver_user_id=? FOR UPDATE", [pickupId, req.user.id]);
    if (!pickup || pickup.status !== 'assigned') { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_ASSIGNABLE', message: 'This pickup is not assigned to your account or is no longer awaiting evidence.' } }); }
    const [[existing]] = await connection.execute('SELECT id FROM pickup_photos WHERE pickup_id=? FOR UPDATE', [pickupId]);
    const revision = await latestRevision(connection, pickupId);
    if (revision !== Number(req.query.revision ?? 0)) {
      await connection.rollback();
      return res.status(409).json({error:{code:'STALE_CORRECTION',message:'Reload the assignment to see the latest request.'}});
    }
    const [[replacement]] = revision ? await connection.execute(
      "SELECT id FROM pickup_driver_submissions WHERE pickup_id=? AND photo_status='replacement_required' AND review_status='correction_requested' FOR UPDATE", [pickupId]) : [[]];
    if (existing && !replacement) { await connection.rollback(); return res.status(409).json({ error: { code: 'PHOTO_ALREADY_UPLOADED', message: 'This pickup already has a photo. Contact an administrator if it needs correction.' } }); }
    if (!await validPickupImage(req.body, detected.mime)) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'INVALID_PHOTO', message: 'Choose a readable, single-frame photograph up to 50 megapixels.' } });
    }
    storageKey = await savePrivatePhoto(req.body, detected.extension);
    const sha256 = createHash('sha256').update(req.body).digest('hex');
    if (replacement) {
      await connection.execute('UPDATE pickup_photos SET storage_key=?,mime_type=?,byte_size=?,sha256=?,uploaded_at=UTC_TIMESTAMP() WHERE pickup_id=?',
        [storageKey, detected.mime, req.body.length, sha256,pickupId]);
      await connection.execute("UPDATE pickup_driver_submissions SET photo_status='replacement_uploaded' WHERE pickup_id=?", [pickupId]);
    }
    const [result] = replacement ? [{insertId:existing.id}] : await connection.execute(
      'INSERT INTO pickup_photos (pickup_id, driver_user_id, storage_key, mime_type, byte_size, sha256) VALUES (?, ?, ?, ?, ?, ?)',
      [pickupId, req.user.id, storageKey, detected.mime, req.body.length, sha256],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, 'pickup.photo_uploaded', JSON.stringify({ pickupId, revision, photoId: Number(result.insertId), mimeType: detected.mime, byteSize: req.body.length, sha256 }), req.requestId],
    );
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId), mimeType: detected.mime, byteSize: req.body.length }, message: 'Private pickup photo saved.' });
  } catch (error) {
    await connection.rollback();
    if (storageKey) await removePrivatePhoto(storageKey).catch(() => {});
    next(error);
  } finally { connection.release(); }
});

router.post('/:pickupId/submit', requireCsrf, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = driverPickupSubmissionSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.success ? 'Invalid pickup identifier.' : parsed.error.issues[0]?.message || 'Check the collection details.' } });
  const capturedAt = new Date(parsed.data.gpsCapturedAt);
  const now = Date.now();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[pickup]] = await connection.execute("SELECT id, client_user_id, status FROM pickups WHERE id=? AND driver_user_id=? FOR UPDATE", [pickupId, req.user.id]);
    if (!pickup || pickup.status !== 'assigned') { await connection.rollback(); return res.status(404).json({ error: { code: 'PICKUP_NOT_ASSIGNABLE', message: 'This pickup is not assigned to your account or has already been submitted.' } }); }
    const revision = await latestRevision(connection,pickupId);
    if (revision !== (parsed.data.revision ?? 0)) {
      await connection.rollback();
      return res.status(409).json({error:{code:'STALE_CORRECTION',message:'Reload the latest correction request.'}});
    }
    const [[correction]] = revision ? await connection.execute(
      "SELECT id FROM pickup_driver_submissions WHERE pickup_id=? AND review_status='correction_requested' AND photo_status='replacement_uploaded' FOR UPDATE",[pickupId]) : [[]];
    if (revision && !correction) {
      await connection.rollback();
      return res.status(422).json({error:{code:'NEW_PHOTO_REQUIRED',message:'Upload a replacement pickup photo first.'}});
    }
    const [[photo]] = await connection.execute('SELECT id FROM pickup_photos WHERE pickup_id=? AND driver_user_id=? FOR UPDATE', [pickupId, req.user.id]);
    if (!photo) { await connection.rollback(); return res.status(422).json({ error: { code: 'PICKUP_PHOTO_REQUIRED', message: 'Upload a pickup photo before submitting the collection details.' } }); }
    const [sources] = await connection.execute('SELECT daily_waste_log_id, requested_weight_kg FROM pickup_log_allocations WHERE pickup_id=? ORDER BY daily_waste_log_id FOR UPDATE', [pickupId]);
    const allocationMap = new Map(parsed.data.allocations.map((row) => [row.dailyLogId, row]));
    if (sources.length !== allocationMap.size || sources.some((source) => !allocationMap.has(Number(source.daily_waste_log_id)))) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'SOURCE_MISMATCH', message: 'Submit a measured quantity for every source assigned to this pickup.' } });
    }
    let requestedMilliKg = 0n;
    let collectedMilliKg = 0n;
    for (const source of sources) {
      const item = allocationMap.get(Number(source.daily_waste_log_id));
      const requested = BigInt(Math.round(Number(source.requested_weight_kg) * 1000));
      const collected = BigInt(Math.round(item.collectedWeightKg * 1000));
      if (collected > requested) {
        await connection.rollback();
        return res.status(422).json({ error: { code: 'SOURCE_WEIGHT_EXCEEDED', message: 'Each collected weight must stay within its assigned source quantity.' } });
      }
      requestedMilliKg += requested;
      collectedMilliKg += collected;
    }
    if (collectedMilliKg <= 0n) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_WEIGHT', message: 'Collected weight must be greater than zero.' } }); }
    const [[profile]] = await connection.execute('SELECT geofence_min_lat, geofence_min_lng, geofence_max_lat, geofence_max_lng FROM client_profiles WHERE client_user_id=? AND onboarding_status=\'approved\' LIMIT 1', [pickup.client_user_id]);
    let gpsCheck = 'inside';
    if (capturedAt.getTime() > now + 60_000 || capturedAt.getTime() < now - 15 * 60_000) gpsCheck = 'stale';
    else if (parsed.data.gpsAccuracyM > 100) gpsCheck = 'inaccurate';
    else if (!profile || [profile.geofence_min_lat, profile.geofence_min_lng, profile.geofence_max_lat, profile.geofence_max_lng].some((value) => value == null)) gpsCheck = 'no_geofence';
    else if (parsed.data.gpsLat < Number(profile.geofence_min_lat) || parsed.data.gpsLat > Number(profile.geofence_max_lat) || parsed.data.gpsLng < Number(profile.geofence_min_lng) || parsed.data.gpsLng > Number(profile.geofence_max_lng)) gpsCheck = 'outside';
    await checkHandover(connection, pickupId, parsed.data.bagCodes, allocationMap);
    const weightVariance = collectedMilliKg !== requestedMilliKg;
    const status = gpsCheck === 'inside' && !weightVariance ? 'driver_picked' : 'exception';
    await stampBags(connection, pickupId, req.user.id, status === 'exception' ? 'exception' : 'collected');
    const measurements = [(Number(collectedMilliKg) / 1000).toFixed(3), parsed.data.moisturePercent ?? null, parsed.data.vendorName || null,
      parsed.data.gpsLat, parsed.data.gpsLng, parsed.data.gpsAccuracyM, capturedAt.toISOString().slice(0,19).replace('T',' '), gpsCheck, parsed.data.notes || null];
    if (correction) {
      await connection.execute(`UPDATE pickup_driver_submissions SET actual_weight_kg=?,moisture_percent=?,vendor_name=?,gps_lat=?,gps_lng=?,
        gps_accuracy_m=?,gps_captured_at=?,gps_check=?,notes=?,photo_status='uploaded',review_status='pending',
        reviewer_user_id=NULL,reviewed_at=NULL,review_remarks=NULL,client_confirmation_status='pending',
        client_confirmation_remarks=NULL,client_confirmed_at=NULL,submitted_at=UTC_TIMESTAMP() WHERE id=?`, [...measurements,correction.id]);
    }
    const [submission] = correction ? [{insertId:correction.id}] : await connection.execute(
      `INSERT INTO pickup_driver_submissions
        (pickup_id, driver_user_id, actual_weight_kg, moisture_percent, vendor_name, gps_lat, gps_lng, gps_accuracy_m, gps_captured_at, gps_check, photo_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploaded', ?)`,
      [pickupId, req.user.id, ...measurements],
    );
    for (const source of sources) {
      const item = allocationMap.get(Number(source.daily_waste_log_id));
      await connection.execute('UPDATE pickup_log_allocations SET collected_weight_kg=? WHERE pickup_id=? AND daily_waste_log_id=?', [item.collectedWeightKg.toFixed(3), pickupId, source.daily_waste_log_id]);
    }
    await connection.execute('UPDATE pickups SET status=? WHERE id=?', [status, pickupId]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, 'pickup.driver_submitted', JSON.stringify({ pickupId, revision, submissionId: Number(submission.insertId), gpsCheck, weightVariance, confirmationStatus: 'pending', photoStatus: 'uploaded' }), req.requestId],
    );
    await connection.commit();
    res.status(201).json({ data: { id: Number(submission.insertId), status, gpsCheck, clientConfirmationStatus: 'pending', photoStatus: 'uploaded' }, message: status === 'exception' ? 'Collection details saved and flagged for administrator review.' : 'Collection details saved. Client confirmation is still pending.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
