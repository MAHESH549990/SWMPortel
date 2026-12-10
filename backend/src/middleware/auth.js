import { pool } from '../db/pool.js';

export async function requireUser(req, res, next) {
  try {
    const id = req.session?.userId;
    if (!id) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
    const [rows] = await pool.execute(
      'SELECT id, name, email, role, status, email_verified_at FROM users WHERE id = ? LIMIT 1', [id],
    );
    const user = rows[0];
    if (!user || user.status !== 'active') {
      await new Promise((resolve) => req.session.destroy(() => resolve()));
      res.clearCookie('swm.sid');
      return res.status(401).json({ error: { code: 'SESSION_REVOKED', message: 'Your access is no longer active. Sign in again.' } });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
