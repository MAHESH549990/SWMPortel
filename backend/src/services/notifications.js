import { pool } from '../db/pool.js';
import { currentBroadcastAddress } from './broadcasts.js';
import { sendEmail } from '../integrations/email.js';

export async function enqueueEmail(connection, { eventKey, to, subject, text }) {
  if (!eventKey || !to || !subject || !text) throw new TypeError('Email outbox fields are required.');
  await connection.execute(
    `INSERT INTO email_outbox (event_key, recipient_email, subject, text_body)
     VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE event_key=VALUES(event_key)`,
    [eventKey.slice(0, 160), to.slice(0, 190), subject.slice(0, 190), text],
  );
}

export async function notifyUser(connection, { userId, eventKey, severity = 'info', title, message, href = null }) {
  if (!Number.isSafeInteger(Number(userId)) || !eventKey || !title || !message) return;
  const safeHref = typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') ? href.slice(0, 255) : null;
  const [result] = await connection.execute(
    `INSERT INTO notifications (user_id, event_key, severity, title, message, href)
     VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE event_key=VALUES(event_key)`,
    [Number(userId), eventKey.slice(0, 160), severity, title.slice(0, 160), message.slice(0, 1000), safeHref],
  );
  return result.affectedRows === 1;
}

export async function drainEmailOutbox({ limit = 20 } = {}) {
  const boundedLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  await pool.execute("UPDATE email_outbox SET status='queued', locked_at=NULL WHERE status='sending' AND locked_at < (UTC_TIMESTAMP() - INTERVAL 2 MINUTE)");
  const [pending] = await pool.execute(
    `SELECT id FROM email_outbox WHERE status='queued' AND available_at<=UTC_TIMESTAMP() ORDER BY id LIMIT ${boundedLimit}`,
  );
  let sent = 0;
  let failed = 0;
  for (const candidate of pending) {
    const connection = await pool.getConnection();
    let message;
    try {
      await connection.beginTransaction();
      const [claimed] = await connection.execute(
        "UPDATE email_outbox SET status='sending', attempts=attempts+1, locked_at=UTC_TIMESTAMP() WHERE id=? AND status='queued' AND available_at<=UTC_TIMESTAMP()",
        [candidate.id],
      );
      if (!claimed.affectedRows) { await connection.rollback(); continue; }
      const [[row]] = await connection.execute('SELECT id,event_key,recipient_email,subject,text_body,attempts FROM email_outbox WHERE id=?', [candidate.id]);
      await connection.commit();
      message = row;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }

    try {
      if (!await currentBroadcastAddress(pool, message)) {
        await pool.execute("UPDATE email_outbox SET status='failed', locked_at=NULL, last_error='RECIPIENT_CHANGED' WHERE id=? AND status='sending'", [message.id]);
        failed += 1;
        continue;
      }
      await sendEmail({ to: message.recipient_email, subject: message.subject, text: message.text_body, idempotencyKey: message.event_key });
      await pool.execute("UPDATE email_outbox SET status='sent', sent_at=UTC_TIMESTAMP(), locked_at=NULL, last_error=NULL WHERE id=? AND status='sending'", [message.id]);
      sent += 1;
    } catch {
      const attempts = Number(message.attempts);
      const status = attempts >= 5 ? 'failed' : 'queued';
      const retryAt = new Date(Date.now() + Math.min(3600, 30 * (2 ** Math.max(0, attempts - 1))) * 1000);
      await pool.execute('UPDATE email_outbox SET status=?, available_at=?, locked_at=NULL, last_error=? WHERE id=? AND status=\'sending\'', [status, retryAt, 'EMAIL_PROVIDER_UNAVAILABLE', message.id]);
      failed += 1;
    }
  }
  return { examined: pending.length, sent, failed };
}
