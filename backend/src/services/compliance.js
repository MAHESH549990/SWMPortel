import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { enqueueEmail, notifyUser } from './notifications.js';
import { dateInTimeZone, dateOnly, documentExpirySeverity, collectionAlert, operationalAlertEventKey, reminderEventKey, reminderRunKey } from './compliance-utils.js';

async function findDocumentAlerts(today, rules) {
  const matchingRules = rules.filter((rule) => rule.ruleType === 'document_expiry');
  if (!matchingRules.length) return [];
  const [rows] = await pool.execute(
    `SELECT r.id AS ruleId, r.rule_key AS ruleKey, r.subject_type AS subjectType,
       r.days_before AS daysBefore, r.repeat_every_days AS repeatEveryDays,
       d.id AS sourceId, d.client_user_id AS clientId, u.name AS clientName,
       u.email AS clientEmail, d.document_type AS documentType,
       d.document_name AS documentName, d.valid_until AS validUntil,
       EXISTS (SELECT 1 FROM statutory_renewals sr WHERE sr.document_id=d.id
         AND sr.status='verified' AND sr.pause_reminders=1) AS remindersPaused,
       DATEDIFF(d.valid_until, ?) AS daysRemaining
     FROM alert_rules r
     JOIN client_statutory_documents d ON d.status='approved'
     JOIN users u ON u.id=d.client_user_id AND u.status='active'
     WHERE r.enabled=1 AND r.rule_type='document_expiry'
       AND (LOWER(r.subject_type)='all' OR LOWER(r.subject_type)=LOWER(d.document_type))
       AND d.valid_until IS NOT NULL
       AND DATEDIFF(d.valid_until, ?) <= r.days_before
       AND d.version=(SELECT MAX(d2.version) FROM client_statutory_documents d2
         WHERE d2.client_user_id=d.client_user_id AND d2.document_type=d.document_type
           AND d2.status='approved')
     ORDER BY d.valid_until ASC, d.id ASC LIMIT 1000`, [today, today],
  );
  return rows.map((row) => {
    const expiry = documentExpirySeverity(row.validUntil, today, row.daysBefore);
    if (!expiry) return null;
    const dueLabel = expiry.daysRemaining < 0 ? `expired ${Math.abs(expiry.daysRemaining)} days ago` : expiry.daysRemaining === 0 ? 'expires today' : `expires in ${expiry.daysRemaining} days`;
    return {
      ruleId: Number(row.ruleId), ruleKey: row.ruleKey, sourceType: 'statutory_document',
      sourceId: Number(row.sourceId), clientId: Number(row.clientId), clientName: row.clientName,
      clientEmail: row.clientEmail, severity: expiry.severity,
      title: expiry.daysRemaining < 0 ? 'Statutory document expired' : expiry.daysRemaining === 0 ? 'Statutory document expires today' : 'Statutory document renewal due',
      message: `${row.documentName} (${row.documentType}) ${dueLabel}. Valid until ${dateOnly(row.validUntil)}.`,
      validUntil: dateOnly(row.validUntil), daysRemaining: expiry.daysRemaining,
      remindersPaused: Boolean(Number(row.remindersPaused)),
      repeatEveryDays: row.repeatEveryDays,
    };
  }).filter(Boolean);
}

async function findThresholdAlerts(today, rules) {
  const enabled = rules.filter(rule => rule.ruleType === 'waste_threshold');
  if (!enabled.length) return [];
  // Group each source before summing the stream. A partial pickup must only
  // deduct its accepted quantity, regardless of how many requests reference it.
  const [rows] = await pool.execute(
    `SELECT d.id AS disclosureId, d.client_user_id AS clientId, u.name AS clientName,
       u.email AS clientEmail, c.category_code AS categoryCode, c.name AS categoryName,
       pending.sourceId, pending.measuredOn, CAST(pending.remaining AS CHAR) AS measuredKg,
       CAST(d.weight_threshold_kg AS CHAR) AS thresholdKg, d.disposal_frequency AS frequency,
       d.custom_interval_days AS customDays
     FROM client_waste_disclosures d
     JOIN waste_categories c ON c.id=d.category_id
     JOIN users u ON u.id=d.client_user_id AND u.status='active'
     JOIN (
       SELECT l.disclosure_id, l.client_user_id, MIN(l.id) AS sourceId,
         DATE_FORMAT(MIN(l.measured_on),'%Y-%m-%d') AS measuredOn,
         SUM(l.measured_weight_kg - COALESCE(paid.kg,0)) AS remaining
       FROM client_daily_waste_logs l
       LEFT JOIN (
         SELECT a.daily_waste_log_id, p.client_user_id, SUM(a.collected_weight_kg) AS kg
         FROM pickup_log_allocations a JOIN pickups p ON p.id=a.pickup_id
         JOIN pickup_driver_submissions s ON s.pickup_id=p.id
         WHERE p.status='completed' AND s.review_status='accepted' AND s.client_confirmation_status='confirmed'
         GROUP BY a.daily_waste_log_id,p.client_user_id
       ) paid ON paid.daily_waste_log_id=l.id AND paid.client_user_id=l.client_user_id
       WHERE l.measured_on<=? AND l.measured_weight_kg>COALESCE(paid.kg,0)
       GROUP BY l.disclosure_id,l.client_user_id
     ) pending ON pending.disclosure_id=d.id AND pending.client_user_id=d.client_user_id
     WHERE d.status='approved'
     ORDER BY pending.measuredOn, d.id`, [today],
  );
  const alerts = [];
  for (const row of rows) {
    // A specific rule overrides an overlapping global rule for the same stream.
    const rule = enabled.find(r => r.subjectType.toLowerCase() === row.categoryCode.toLowerCase())
      || enabled.find(r => r.subjectType.toLowerCase() === 'all');
    const trigger = collectionAlert(row, today);
    if (!rule || !trigger) continue;
    const reason = [
      trigger.reached && 'Weight threshold reached (' + row.thresholdKg + ' kg).',
      trigger.overdue && 'Collection due since ' + trigger.dueOn + '.',
    ].filter(Boolean).join(' ');
    alerts.push({
      ruleId: rule.id, ruleKey: rule.ruleKey, sourceType: 'daily_waste_log',
      sourceId: Number(row.sourceId), clientId: Number(row.clientId), clientName: row.clientName,
      clientEmail: row.clientEmail, severity: 'warning', title: 'Waste collection due',
      message: row.categoryName + ' has ' + row.measuredKg + ' kg awaiting confirmed collection. ' + reason,
      measuredOn: row.measuredOn, measuredKg: row.measuredKg, thresholdKg: row.thresholdKg,
      dueOn: trigger.dueOn, repeatEveryDays: rule.repeatEveryDays,
    });
  }
  return alerts;
}

async function findOperationalAlerts(now) {
  const cutoff = new Date(now.valueOf() - 15 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const staleCutoff = new Date(now.valueOf() - 2 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const [[overdueRows], [staleRows], [adminRows]] = await Promise.all([
    pool.execute(
      `SELECT p.id AS pickupId,p.client_user_id AS clientId,p.driver_user_id AS driverId,
        p.vehicle_number AS vehicleNumber,p.scheduled_at AS scheduledAt,
        c.name AS clientName,c.email AS clientEmail,d.name AS driverName,d.email AS driverEmail
       FROM pickups p JOIN users c ON c.id=p.client_user_id JOIN users d ON d.id=p.driver_user_id
       WHERE p.status='assigned' AND p.driver_user_id IS NOT NULL AND d.status='active' AND p.scheduled_at<?
       ORDER BY p.scheduled_at ASC,p.id ASC LIMIT 500`, [cutoff],
    ),
    pool.execute(
      `SELECT s.id AS sessionId,p.id AS pickupId,p.client_user_id AS clientId,p.driver_user_id AS driverId,
        p.vehicle_number AS vehicleNumber,c.name AS clientName,c.email AS clientEmail,
        d.name AS driverName,d.email AS driverEmail,s.last_location_at AS lastLocationAt
       FROM pickup_location_tracking_sessions s JOIN pickups p ON p.id=s.pickup_id
       JOIN users c ON c.id=p.client_user_id JOIN users d ON d.id=p.driver_user_id
       WHERE s.status='active' AND p.status IN ('assigned','driver_picked','exception','supervisor_reviewed')
         AND d.status='active' AND COALESCE(s.last_location_at,s.started_at)<?
       ORDER BY COALESCE(s.last_location_at,s.started_at) ASC,s.id ASC LIMIT 500`, [staleCutoff],
    ),
    pool.execute("SELECT id,name,email FROM users WHERE role='admin' AND status='active' ORDER BY id LIMIT 100"),
  ]);
  const recipientsFor = (row) => {
    const recipients = [
      { userId: Number(row.clientId), role: 'client', name: row.clientName, email: row.clientEmail },
      { userId: Number(row.driverId), role: 'driver', name: row.driverName, email: row.driverEmail },
      ...adminRows.map((admin) => ({ userId: Number(admin.id), role: 'admin', name: admin.name, email: admin.email })),
    ];
    return recipients.filter((recipient, index) => recipients.findIndex((item) => item.userId === recipient.userId) === index);
  };
  const overdue = overdueRows.map((row) => ({
    ruleId: null, ruleKey: 'automatic', sourceType: 'pickup_overdue', sourceId: Number(row.pickupId),
    clientId: Number(row.clientId), clientName: row.clientName, clientEmail: row.clientEmail,
    severity: 'warning', title: 'Scheduled pickup is overdue',
    message: `Pickup #${row.pickupId} for ${row.clientName} is still assigned to ${row.driverName}${row.vehicleNumber ? ` (${row.vehicleNumber})` : ''} after its scheduled time.`,
    recipients: recipientsFor(row),
  }));
  const stale = staleRows.map((row) => ({
    ruleId: null, ruleKey: 'automatic', sourceType: 'pickup_gps_stale', sourceId: Number(row.sessionId),
    clientId: Number(row.clientId), clientName: row.clientName, clientEmail: row.clientEmail,
    severity: 'warning', title: 'Pickup location updates have stopped',
    message: `Pickup #${row.pickupId} for ${row.clientName} has an active tracking session without a location update for at least two minutes. Check the driver’s connection and location permission.`,
    recipients: recipientsFor(row),
  }));
  return [...overdue, ...stale];
}

export async function getComplianceFindings({ now = new Date(), limit = 200 } = {}) {
  const boundedLimit = limit === null ? undefined : Math.min(500, Math.max(1, Number(limit) || 200));
  const today = dateInTimeZone(now, env.appTimezone);
  const [ruleRows] = await pool.execute(
    `SELECT id, rule_key AS ruleKey, rule_type AS ruleType, subject_type AS subjectType,
       days_before AS daysBefore, repeat_every_days AS repeatEveryDays, enabled
     FROM alert_rules WHERE enabled=1 ORDER BY id`,
  );
  const rules = ruleRows.map((rule) => ({ ...rule, id: Number(rule.id), daysBefore: Number(rule.daysBefore) }));
  const findings = [...await findDocumentAlerts(today, rules), ...await findThresholdAlerts(today, rules), ...await findOperationalAlerts(now)]
    .sort((a, b) => (a.daysRemaining ?? 999999) - (b.daysRemaining ?? 999999) || String(b.measuredOn || '').localeCompare(String(a.measuredOn || '')))
    .slice(0, boundedLimit);
  return { generatedAt: now.toISOString(), findings };
}

export async function getComplianceRules() {
  const [rows] = await pool.execute(
    `SELECT id,rule_key AS ruleKey,rule_type AS ruleType,subject_type AS subjectType,
       days_before AS daysBefore,repeat_every_days AS repeatEveryDays,enabled,created_at AS createdAt
     FROM alert_rules ORDER BY rule_type,rule_key`,
  );
  return rows.map((row) => ({ ...row, id: Number(row.id), daysBefore: Number(row.daysBefore), enabled: Boolean(row.enabled) }));
}

export async function saveComplianceRule(connection, rule, actorId) {
  const [result] = await connection.execute(
    `INSERT INTO alert_rules (rule_key,rule_type,subject_type,days_before,repeat_every_days,enabled,created_by)
     VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE rule_type=VALUES(rule_type),subject_type=VALUES(subject_type),
       days_before=VALUES(days_before),repeat_every_days=VALUES(repeat_every_days),enabled=VALUES(enabled)`,
    [rule.ruleKey, rule.ruleType, rule.subjectType, rule.daysBefore, rule.repeatEveryDays, rule.enabled ? 1 : 0, Number(actorId)],
  );
  return Number(result.insertId || 0);
}

export async function runComplianceReminders({ actorId = null, requestId, now = new Date() } = {}) {
  const runKey = reminderRunKey(now, env.appTimezone);
  const connection = await pool.getConnection();
  let claimed = false;
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO reminder_runs (run_key,started_by,status,started_at)
       VALUES (?,?,'failed',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE run_key=VALUES(run_key)`,
      [runKey, actorId ? Number(actorId) : null],
    );
    const [[run]] = await connection.execute('SELECT id,status,TIMESTAMPDIFF(SECOND,started_at,UTC_TIMESTAMP()) AS ageSeconds FROM reminder_runs WHERE run_key=? FOR UPDATE', [runKey]);
    if (run?.status === 'completed' || (run?.status === 'running' && Number(run.ageSeconds) < 15 * 60)) {
      await connection.commit();
      return { skipped: true, examined: 0, notificationsCreated: 0 };
    }
    if (run?.status === 'failed' || run?.status === 'running') {
      await connection.execute(`UPDATE reminder_runs SET started_by=?,status='running',examined_count=0,notifications_created=0,error_code=NULL,started_at=UTC_TIMESTAMP(),completed_at=NULL WHERE id=?`, [actorId ? Number(actorId) : null, run.id]);
    }
    await connection.commit();
    claimed = true;

    const { findings } = await getComplianceFindings({ now, limit: null });
    await connection.beginTransaction();
    let notificationsCreated = 0;
    for (const finding of findings) {
      // Verified applications may pause new notices. Keep the actual expiry visible.
      if (finding.remindersPaused) continue;
      const recipients = finding.recipients || [{ userId: finding.clientId, role: 'client', name: finding.clientName, email: finding.clientEmail }];
      for (const recipient of recipients) {
        const eventKey = finding.recipients
          ? operationalAlertEventKey({ kind: finding.sourceType, sourceId: finding.sourceId, userId: recipient.userId })
          : reminderEventKey({ ruleId: finding.ruleId, kind: finding.sourceType, sourceId: finding.sourceId, repeatEveryDays: finding.repeatEveryDays, date: now, timeZone: env.appTimezone });
        const href = finding.sourceType === 'statutory_document' ? '/client/documents'
          : finding.sourceType === 'daily_waste_log' ? '/client/daily-waste-logs'
            : recipient.role === 'admin' ? (finding.sourceType === 'pickup_gps_stale' ? '/admin/pickup-tracking' : '/admin/daily-waste-logs')
              : recipient.role === 'driver' ? '/driver/pickups' : '/client/daily-waste-logs';
        const created = await notifyUser(connection, { userId: recipient.userId, eventKey, severity: finding.severity, title: finding.title, message: finding.message, href });
        if (created) {
          notificationsCreated += 1;
          if (env.email.enabled && recipient.email) {
            await enqueueEmail(connection, {
              eventKey, to: recipient.email, subject: `SWM Portal: ${finding.title}`,
              text: `${recipient.name || finding.clientName},\n\n${finding.message}\n\nSign in to the SWM Portal to review this item.`,
            });
          }
        }
      }
    }
    await connection.execute(
      `UPDATE reminder_runs SET status='completed',examined_count=?,notifications_created=?,completed_at=UTC_TIMESTAMP(),error_code=NULL WHERE run_key=?`,
      [findings.length, notificationsCreated, runKey],
    );
    if (actorId && requestId) {
      await connection.execute(
        'INSERT INTO audit_events (actor_user_id,event_type,details,request_id) VALUES (?,?,?,?)',
        [Number(actorId), 'admin.compliance_reminders_run', JSON.stringify({ runKey, examined: findings.length, notificationsCreated }), requestId],
      );
    }
    await connection.commit();
    return { skipped: false, examined: findings.length, notificationsCreated };
  } catch (error) {
    try { await connection.rollback(); } catch { /* The connection may already be closed. */ }
    if (claimed) {
      await pool.execute("UPDATE reminder_runs SET status='failed',error_code='REMINDER_RUN_FAILED',completed_at=UTC_TIMESTAMP() WHERE run_key=? AND status='running'", [runKey]).catch(() => {});
    }
    throw error;
  } finally {
    connection.release();
  }
}
