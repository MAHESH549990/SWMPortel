import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';

const router = Router();
const statusSchema = z.object({ status: z.enum(['active', 'disabled']) });
router.use(requireUser, requireRole('admin'));

router.get('/users', async (req, res, next) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
  const status = ['pending', 'active', 'disabled'].includes(req.query.status) ? req.query.status : 'all';
  const clauses = ["role = 'client'"];
  const params = [];
  if (status !== 'all') { clauses.push('status = ?'); params.push(status); }
  if (search) { clauses.push('(name LIKE ? OR email LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  try {
    const [users] = await pool.execute(
      `SELECT id, name, email, status, created_at FROM users WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 100`,
      params,
    );
    const [[counts]] = await pool.execute(
      "SELECT SUM(status = 'pending') AS pending, SUM(status = 'active') AS active, SUM(status = 'disabled') AS disabled FROM users WHERE role = 'client'",
    );
    res.json({ data: {
      users: users.map((user) => ({ ...user, id: Number(user.id) })),
      counts: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)])),
      message: users.length ? undefined : 'No client accounts match these filters.',
    } });
  } catch (error) { next(error); }
});

router.patch('/users/:id/status', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = statusSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid client and account status.' } });
  }
  try {
    const connection = await pool.getConnection();
    let previousStatus;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        "SELECT status FROM users WHERE id = ? AND role = 'client' FOR UPDATE", [id],
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ error: { code: 'CLIENT_NOT_FOUND', message: 'No client account was found.' } });
      }
      previousStatus = rows[0].status;
      if (previousStatus !== parsed.data.status) {
        await connection.execute('UPDATE users SET status = ? WHERE id = ?', [parsed.data.status, id]);
        const eventType = previousStatus === 'pending' && parsed.data.status === 'active'
          ? 'client.approved'
          : 'client.status_changed';
        await connection.execute(
          'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
          [req.user.id, id, eventType, JSON.stringify({ from: previousStatus, to: parsed.data.status }), req.requestId],
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    res.json({ data: { id, status: parsed.data.status }, message: parsed.data.status === 'active' ? 'Client account approved and activated.' : 'Client account access disabled.' });
  } catch (error) { next(error); }
});

router.get('/users/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: { code: 'CLIENT_NOT_FOUND', message: 'Client not found.' } });
  try {
    const [rows] = await pool.execute(
      "SELECT id, name, email, role, status, created_at, updated_at FROM users WHERE id = ? AND role = 'client' LIMIT 1", [id],
    );
    if (!rows.length) return res.status(404).json({ error: { code: 'CLIENT_NOT_FOUND', message: 'Client not found.' } });
    res.json({ data: { client: { ...rows[0], id: Number(rows[0].id) } } });
  } catch (error) { next(error); }
});

router.get('/audit-log', async (req, res, next) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const cursor = Number.parseInt(req.query.before, 10);
  const params = [];
  let where = '';
  if (Number.isSafeInteger(cursor) && cursor > 0) { where = 'WHERE id < ?'; params.push(cursor); }
  params.push(limit);
  try {
    const [events] = await pool.execute(
      `SELECT id, actor_user_id, target_user_id, event_type, details, request_id, created_at FROM audit_events ${where} ORDER BY id DESC LIMIT ?`,
      params,
    );
    res.json({ data: { events: events.map((event) => ({
      ...event,
      id: Number(event.id),
      actor_user_id: Number(event.actor_user_id),
      target_user_id: event.target_user_id == null ? null : Number(event.target_user_id),
      details: typeof event.details === 'string' ? JSON.parse(event.details) : event.details,
    })) } });
  } catch (error) { next(error); }
});

export default router;
