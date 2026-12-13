import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { readPrivatePhoto } from '../storage/private-photos.js';
import { matchesOriginal, stampedPickupPhoto } from '../services/pickup-photo.js';

const router = Router();
router.use(requireUser);

async function supervisorCanReviewPickup(userId, clientUserId) {
  if (!Number.isSafeInteger(Number(clientUserId))) return false;
  const [[scope]] = await pool.execute(
    `SELECT 1 AS allowed FROM user_tab_permissions p
     JOIN user_client_scopes s ON s.user_id=p.user_id
     WHERE p.user_id=? AND p.tab_key='pickup_review' AND s.client_user_id=? LIMIT 1`,
    [userId, clientUserId],
  );
  return Boolean(scope);
}

async function canReadPickup(user, record) {
  return Boolean(record && (
    user.role === 'admin' ||
    (user.role === 'client' && Number(record.client_user_id) === Number(user.id)) ||
    (user.role === 'driver' && Number(record.driver_user_id) === Number(user.id)) ||
    (user.role === 'supervisor' && await supervisorCanReviewPickup(user.id, record.client_user_id))
  ));
}

// Expose only allowlisted workflow labels and timestamps. Audit notes, user
// identities, storage keys and GPS tracking history stay private.
const timelineEvents = {
  'pickup.requested': 'Pickup requested',
  'pickup.cancelled': 'Request cancelled',
  'pickup.assigned': 'Driver assigned',
  'pickup.assigned_by_supervisor': 'Driver assigned',
  'pickup.photo_uploaded': 'Photo recorded',
  'pickup.driver_submitted': 'Collection reported',
  'pickup.exception_flagged': 'Exception flagged',
  'pickup.supervisor_exception_flagged': 'Exception flagged',
  'pickup.reviewed_by_supervisor': 'Collection reviewed',
  'pickup.reviewed': 'Collection reviewed',
  'pickup.client_disputed': 'Client reported a discrepancy',
  'pickup.client_confirmed': 'Client confirmed collection',
};

router.get('/:pickupId/timeline', async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const unavailable = () => res.status(404).json({ error: { code: 'PICKUP_NOT_FOUND', message: 'Pickup not found.' } });
  if (!Number.isSafeInteger(pickupId) || pickupId < 1) return unavailable();
  try {
    const [[pickup]] = await pool.execute('SELECT client_user_id,driver_user_id,status FROM pickups WHERE id=?', [pickupId]);
    if (!await canReadPickup(req.user, pickup)) return unavailable();
    const types = Object.keys(timelineEvents);
    const [history] = await pool.execute(
      `SELECT event_type,created_at FROM audit_events
       WHERE target_user_id=? AND event_type IN (${types.map(() => '?').join(',')})
         AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.pickupId'))=?
       ORDER BY created_at ASC,id ASC`,
      [pickup.client_user_id, ...types, String(pickupId)],
    );
    const events = history.map(row => ({ label: timelineEvents[row.event_type], at: row.created_at }));
    if (['admin', 'client'].includes(req.user.role)) {
      const [[receipt]] = await pool.execute(
        "SELECT MIN(created_at) AS received, SUM(quantity_kg) AS kg FROM mrf_inventory_movements WHERE pickup_id=? AND movement_type='receipt'",
        [pickupId],
      );
      if (receipt.received) events.push({ label: 'Received at MRF', at: receipt.received, weightKg: Number(receipt.kg) });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: { pickupId, status: pickup.status, events } });
  } catch (error) { next(error); }
});

router.get('/:pickupId/photo', async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const stamped = req.query.copy === 'stamped';
  if (req.query.copy !== undefined && !stamped) return res.status(422).json({ error: { code: 'INVALID_COPY', message: 'Unknown photo format.' } });
  if (!Number.isSafeInteger(pickupId) || pickupId < 1) return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Photo evidence was not found.' } });
  try {
    const [[record]] = await pool.execute(
      `SELECT p.client_user_id, p.driver_user_id, ph.storage_key, ph.mime_type, ph.byte_size, ph.sha256,
              s.gps_lat,s.gps_lng,s.gps_accuracy_m,s.gps_captured_at
       FROM pickups p JOIN pickup_photos ph ON ph.pickup_id=p.id
       LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id WHERE p.id=?`,
      [pickupId],
    );
    const authorized = await canReadPickup(req.user, record);
    if (!authorized) return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Photo evidence was not found.' } });
    if (stamped && !record.gps_captured_at) {
      return res.status(409).json({ error: { code: 'GPS_PENDING', message: 'The driver has not submitted collection details yet.' } });
    }
    const original = await readPrivatePhoto(record.storage_key);
    if (!matchesOriginal(original, record)) {
      return res.status(409).json({ error: { code: 'PHOTO_INTEGRITY_FAILED', message: 'The stored photo differs from its upload record. Contact an administrator.' } });
    }
    const photo = stamped ? await stampedPickupPhoto(original, pickupId, record) : original;
    await pool.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, record.client_user_id, 'pickup.photo_accessed', JSON.stringify({ pickupId, byteSize: photo.length, copy: stamped ? 'stamped' : 'original' }), req.requestId],
    );
    res.setHeader('Content-Type', stamped ? 'image/jpeg' : record.mime_type);
    res.setHeader('Content-Length', photo.length);
    res.setHeader('Content-Disposition', stamped ? `inline; filename="pickup-${pickupId}-gps.jpg"` : 'inline; filename="pickup-evidence"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(photo);
  } catch (error) { next(error); }
});

export default router;
