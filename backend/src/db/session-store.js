import session from 'express-session';
import { pool } from './pool.js';

const Store = session.Store;

export class MySqlSessionStore extends Store {
  get(sid, callback) {
    pool.execute('SELECT data, expires_at FROM web_sessions WHERE session_id = ? LIMIT 1', [sid])
      .then(([rows]) => {
        if (!rows.length) return callback(null, null);
        const row = rows[0];
        if (Number(row.expires_at) <= Date.now()) {
          this.destroy(sid, () => callback(null, null));
          return;
        }
        callback(null, JSON.parse(row.data));
      }).catch(callback);
  }

  set(sid, value, callback = () => {}) {
    const expiresAt = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    pool.execute(
      'INSERT INTO web_sessions (session_id, expires_at, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), data = VALUES(data)',
      [sid, expiresAt, JSON.stringify(value)],
    ).then(() => callback(null)).catch(callback);
  }

  destroy(sid, callback = () => {}) {
    pool.execute('DELETE FROM web_sessions WHERE session_id = ?', [sid])
      .then(() => callback(null)).catch(callback);
  }

  touch(sid, value, callback = () => {}) {
    const expiresAt = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : Date.now() + 8 * 60 * 60 * 1000;
    pool.execute('UPDATE web_sessions SET expires_at = ? WHERE session_id = ?', [expiresAt, sid])
      .then(() => callback(null)).catch(callback);
  }
}
