import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { drainEmailOutbox } from './services/notifications.js';
import { runComplianceReminders } from './services/compliance.js';

const server = createApp().listen(env.port, '0.0.0.0', () => {
  console.log(JSON.stringify({ level: 'info', event: 'server_listening', port: env.port, mode: env.mode }));
  if (env.production) {
    const unavailable = [];
    if (env.storage.provider !== 's3') unavailable.push('private_document_storage');
    if (!env.email.enabled) unavailable.push('transactional_email');
    if (!env.requirePickupOtp) unavailable.push('pickup_recipient_otp');
    if (unavailable.length) {
      console.warn(JSON.stringify({ level: 'warn', event: 'production_features_unavailable', features: unavailable }));
    }
  }
});

// Durable email work is retried by the database outbox. Do not start a polling
// loop in environments where email is intentionally disabled.
if (env.email.enabled) {
  const drain = () => drainEmailOutbox().catch((error) => {
    console.error(JSON.stringify({ level: 'error', event: 'email_outbox_drain_failed', code: error.code || 'OUTBOX_UNAVAILABLE' }));
  });
  setTimeout(drain, 5_000).unref();
  setInterval(drain, 30_000).unref();
}

// Automated reminders and pickup alerts are deliberately opt-in. A unique
// 15-minute run key plus unique notification events makes ticks safe across
// restarts and multiple instances.
if (env.complianceRemindersEnabled) {
  const run = () => runComplianceReminders().then((result) => {
    console.log(JSON.stringify({ level: 'info', event: result.skipped ? 'compliance_reminders_skipped' : 'compliance_reminders_completed', examined: result.examined, notificationsCreated: result.notificationsCreated }));
  }).catch((error) => {
    console.error(JSON.stringify({ level: 'error', event: 'compliance_reminders_failed', code: error.code || 'REMINDER_RUN_FAILED' }));
  });
  setTimeout(run, 10_000).unref();
  setInterval(run, 15 * 60_000).unref();
}

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(JSON.stringify({ level: 'info', event: 'shutdown_started', signal }));
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  server.close(async () => {
    try { await pool.end(); process.exit(0); }
    catch { process.exit(1); }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
