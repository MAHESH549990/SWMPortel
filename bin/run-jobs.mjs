import { env } from '../backend/src/config/env.js';
import { pool } from '../backend/src/db/pool.js';
import { runComplianceReminders } from '../backend/src/services/compliance.js';
import { drainEmailOutbox } from '../backend/src/services/notifications.js';

// One pass for a deployment scheduler. Reuse the same reminder run keys
// and outbox claims as the web service so the two can safely overlap.
try {
  if (env.complianceRemindersEnabled) {
    try {
      const { skipped, examined, notificationsCreated } = await runComplianceReminders();
      console.log(JSON.stringify({ event: 'reminders', skipped, examined, notificationsCreated }));
    } catch {
      process.exitCode = 1;
      console.error(JSON.stringify({ event: 'reminders_failed' }));
    }
  }
  if (env.email.enabled) {
    try {
      const { examined, sent, failed } = await drainEmailOutbox({ limit: 50 });
      console.log(JSON.stringify({ event: 'outbox', examined, sent, failed }));
      if (failed) process.exitCode = 1;
    } catch {
      process.exitCode = 1;
      console.error(JSON.stringify({ event: 'outbox_failed' }));
    }
  }
  if (!env.complianceRemindersEnabled && !env.email.enabled) {
    console.log(JSON.stringify({ event: 'jobs_disabled' }));
  }
} finally {
  await pool.end();
}
