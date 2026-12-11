import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const router = Router();
router.use(requireUser);

router.get('/me', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id,event_key,severity,title,message,href,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 50',
      [req.user.id],
    );
    res.json({ data: { notifications: rows.map((row) => ({ ...row, id: Number(row.id) })), unread: rows.filter((row) => !row.read_at).length } });
  } catch (error) { next(error); }
});

router.patch('/me/:id/read', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(422).json({ error: { code: 'INVALID_NOTIFICATION', message: 'Choose a valid notification.' } });
  try {
    const [result] = await pool.execute('UPDATE notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE id=? AND user_id=?', [id, req.user.id]);
    if (!result.affectedRows) return res.status(404).json({ error: { code: 'NOTIFICATION_NOT_FOUND', message: 'Notification was not found.' } });
    res.json({ data: { id }, message: 'Notification marked as read.' });
  } catch (error) { next(error); }
});

router.patch('/me/read-all', requireCsrf, async (req, res, next) => {
  try {
    const [result] = await pool.execute('UPDATE notifications SET read_at=UTC_TIMESTAMP() WHERE user_id=? AND read_at IS NULL', [req.user.id]);
    res.json({ data: { updated: Number(result.affectedRows) }, message: 'Unread notifications marked as read.' });
  } catch (error) { next(error); }
});

export default router;
