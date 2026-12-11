import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { readPrivatePhoto } from '../storage/private-photos.js';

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

router.get('/:pickupId/photo', async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1) return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Photo evidence was not found.' } });
  try {
    const [[record]] = await pool.execute(
      `SELECT p.client_user_id, p.driver_user_id, ph.storage_key, ph.mime_type, ph.byte_size
       FROM pickups p JOIN pickup_photos ph ON ph.pickup_id=p.id WHERE p.id=?`,
      [pickupId],
    );
    const authorized = record && (
      req.user.role === 'admin' ||
      (req.user.role === 'client' && Number(record.client_user_id) === Number(req.user.id)) ||
      (req.user.role === 'driver' && Number(record.driver_user_id) === Number(req.user.id)) ||
      (req.user.role === 'supervisor' && await supervisorCanReviewPickup(req.user.id, record.client_user_id))
    );
    if (!authorized) return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Photo evidence was not found.' } });
    const photo = await readPrivatePhoto(record.storage_key);
    await pool.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, record.client_user_id, 'pickup.photo_accessed', JSON.stringify({ pickupId, byteSize: Number(record.byte_size) }), req.requestId],
    );
    res.setHeader('Content-Type', record.mime_type);
    res.setHeader('Content-Length', Number(record.byte_size));
    res.setHeader('Content-Disposition', 'inline; filename="pickup-evidence"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(photo);
  } catch (error) { next(error); }
});

export default router;
