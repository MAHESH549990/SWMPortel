import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { optedInClients } from '../services/broadcasts.js';
import { requireRole } from '../middleware/authorization.js';
import { z } from 'zod';
import { requireCsrf } from '../middleware/csrf.js';

const router = Router();
router.use(requireUser);

router.patch('/me/notice-email', requireRole('client'), requireCsrf, async (req, res) => {
  const parsed = z.object({enabled:z.boolean()}).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: {code:'INVALID_PREFERENCE', message:'Choose whether to receive optional notices.'} });
  const {enabled} = parsed.data;
  await pool.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,request_id) VALUES (?,?,?,?)',
    [req.user.id,req.user.id,enabled?'client.notice_email_enabled':'client.notice_email_disabled',req.requestId]);
  res.json({ data: { noticeEmail:enabled } });
});

router.get('/me', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id,event_key,severity,title,message,href,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 50',
      [req.user.id],
    );
    const noticeEmail = req.user.role==='client' ? (await optedInClients(pool,[req.user.id])).has(Number(req.user.id)) : undefined;
    res.json({ data: { noticeEmail, notifications: rows.map((row) => ({ ...row, id: Number(row.id) })), unread: rows.filter((row) => !row.read_at).length } });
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
