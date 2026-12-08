import { Router } from 'express';
import express from 'express';
import { createHash } from 'node:crypto';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { driverPickupSubmissionSchema } from '../validators/pickup.js';
import { detectPrivateImage } from '../storage/image-validation.js';
import { removePrivatePhoto, savePrivatePhoto } from '../storage/private-photos.js';

const router = Router();
router.use(requireUser, requireRole('driver'));

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.id, p.status, p.desired_date, p.vehicle_number, p.scheduled_at,
        u.name AS client_name, a.daily_waste_log_id, a.requested_weight_kg, wc.name AS category_name, l.measured_on,
        s.id AS submission_id, ph.id AS photo_id
       FROM pickups p JOIN users u ON u.id=p.client_user_id
       JOIN pickup_log_allocations a ON a.pickup_id=p.id
       JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
       JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
       JOIN waste_categories wc ON wc.id=wd.category_id
       LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id
       LEFT JOIN pickup_photos ph ON ph.pickup_id=p.id
       WHERE p.driver_user_id=? AND p.status IN ('assigned','driver_picked','exception','supervisor_reviewed')
       ORDER BY p.scheduled_at ASC, p.id ASC, a.id ASC LIMIT 200`,
      [req.user.id],
    );
    const pickups = new Map();
    for (const row of rows) {
      let item = pickups.get(Number(row.id));
      if (!item) {
        item = { id: Number(row.id), status: row.status, desiredDate: row.desired_date, vehicleNumber: row.vehicle_number, scheduledAt: row.scheduled_at, clientName: row.client_name, submitted: row.submission_id != null, photoUploaded: row.photo_id != null, allocations: [] };
        pickups.set(item.id, item);
      }
      item.allocations.push({ dailyLogId: Number(row.daily_waste_log_id), categoryName: row.category_name, measuredOn: row.measured_on, requestedWeightKg: Number(row.requested_weight_kg) });
    }
    res.json({ data: { pickups: [...pickups.values()] } });
  } catch (error) { next(error); }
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
    if (existing) { await connection.rollback(); return res.status(409).json({ error: { code: 'PHOTO_ALREADY_UPLOADED', message: 'This pickup already has a photo. Contact an administrator if it needs correction.' } }); }
    storageKey = await savePrivatePhoto(req.body, detected.extension);
    const sha256 = createHash('sha256').update(req.body).digest('hex');
    const [result] = await connection.execute(
      'INSERT INTO pickup_photos (pickup_id, driver_user_id, storage_key, mime_type, byte_size, sha256) VALUES (?, ?, ?, ?, ?, ?)',
      [pickupId, req.user.id, storageKey, detected.mime, req.body.length, sha256],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, 'pickup.photo_uploaded', JSON.stringify({ pickupId, photoId: Number(result.insertId), mimeType: detected.mime, byteSize: req.body.length, sha256 }), req.requestId],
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
      requestedMilliKg += BigInt(Math.round(Number(source.requested_weight_kg) * 1000));
      collectedMilliKg += BigInt(Math.round(item.collectedWeightKg * 1000));
    }
    if (collectedMilliKg <= 0n) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_WEIGHT', message: 'Collected weight must be greater than zero.' } }); }
    const [[profile]] = await connection.execute('SELECT geofence_min_lat, geofence_min_lng, geofence_max_lat, geofence_max_lng FROM client_profiles WHERE client_user_id=? AND onboarding_status=\'approved\' LIMIT 1', [pickup.client_user_id]);
    let gpsCheck = 'inside';
    if (capturedAt.getTime() > now + 60_000 || capturedAt.getTime() < now - 15 * 60_000) gpsCheck = 'stale';
    else if (parsed.data.gpsAccuracyM > 100) gpsCheck = 'inaccurate';
    else if (!profile || [profile.geofence_min_lat, profile.geofence_min_lng, profile.geofence_max_lat, profile.geofence_max_lng].some((value) => value == null)) gpsCheck = 'no_geofence';
    else if (parsed.data.gpsLat < Number(profile.geofence_min_lat) || parsed.data.gpsLat > Number(profile.geofence_max_lat) || parsed.data.gpsLng < Number(profile.geofence_min_lng) || parsed.data.gpsLng > Number(profile.geofence_max_lng)) gpsCheck = 'outside';
    const weightVariance = collectedMilliKg !== requestedMilliKg;
    const status = gpsCheck === 'inside' && !weightVariance ? 'driver_picked' : 'exception';
    const [submission] = await connection.execute(
      `INSERT INTO pickup_driver_submissions
        (pickup_id, driver_user_id, actual_weight_kg, moisture_percent, vendor_name, gps_lat, gps_lng, gps_accuracy_m, gps_captured_at, gps_check, photo_status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploaded', ?)`,
      [pickupId, req.user.id, (Number(collectedMilliKg) / 1000).toFixed(3), parsed.data.moisturePercent ?? null, parsed.data.vendorName || null,
        parsed.data.gpsLat, parsed.data.gpsLng, parsed.data.gpsAccuracyM, capturedAt.toISOString().slice(0, 19).replace('T', ' '), gpsCheck, parsed.data.notes || null],
    );
    for (const source of sources) {
      const item = allocationMap.get(Number(source.daily_waste_log_id));
      await connection.execute('UPDATE pickup_log_allocations SET collected_weight_kg=? WHERE pickup_id=? AND daily_waste_log_id=?', [item.collectedWeightKg.toFixed(3), pickupId, source.daily_waste_log_id]);
    }
    await connection.execute('UPDATE pickups SET status=? WHERE id=?', [status, pickupId]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, pickup.client_user_id, 'pickup.driver_submitted', JSON.stringify({ pickupId, submissionId: Number(submission.insertId), gpsCheck, weightVariance, confirmationStatus: 'pending', photoStatus: 'uploaded' }), req.requestId],
    );
    await connection.commit();
    res.status(201).json({ data: { id: Number(submission.insertId), status, gpsCheck, clientConfirmationStatus: 'pending', photoStatus: 'uploaded' }, message: status === 'exception' ? 'Collection details saved and flagged for administrator review.' : 'Collection details saved. Client confirmation is still pending.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
