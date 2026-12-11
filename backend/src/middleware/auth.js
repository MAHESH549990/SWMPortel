import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { mobileSessionId } from '../auth/mobile-session.js';

export async function requireUser(req, res, next) {
  try {
    let id = req.session?.userId;
    const authorization = req.get?.('authorization') || '';
    let mobileSid = null;
    if (authorization) {
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
      mobileSid = match ? mobileSessionId(match[1], env.session.secret) : null;
      if (!mobileSid) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
      const [sessions] = await pool.execute(
        'SELECT data FROM web_sessions WHERE session_id=? AND expires_at>? LIMIT 1',
        [mobileSid, Date.now()],
      );
      let mobileSession;
      try { mobileSession = sessions[0] ? JSON.parse(sessions[0].data) : null; } catch { mobileSession = null; }
      if (mobileSession?.mobile !== true || !Number.isSafeInteger(Number(mobileSession.userId))) {
        return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
      }
      id = Number(mobileSession.userId);
      req.deviceAuth = true;
      req.mobileSessionId = mobileSid;
    }
    if (!id) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } });
    const [rows] = await pool.execute(
      'SELECT id, name, email, role, status, email_verified_at FROM users WHERE id = ? LIMIT 1', [id],
    );
    const user = rows[0];
    if (!user || user.status !== 'active') {
      if (mobileSid) await pool.execute('DELETE FROM web_sessions WHERE session_id=?', [mobileSid]);
      else if (req.session?.destroy) await new Promise((resolve) => req.session.destroy(() => resolve()));
      if (!mobileSid) res.clearCookie('swm.sid');
      return res.status(401).json({ error: { code: 'SESSION_REVOKED', message: 'Your access is no longer active. Sign in again.' } });
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
