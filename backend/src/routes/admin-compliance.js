import { Router } from 'express';
import { env } from '../config/env.js';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { getComplianceFindings, getComplianceRules, runComplianceReminders, saveComplianceRule } from '../services/compliance.js';

const router = Router();
router.use(requireUser, requireRole('admin'));

const ruleSchema = z.object({
  ruleKey: z.string().trim().regex(/^[a-z][a-z0-9_-]{2,63}$/),
  ruleType: z.enum(['document_expiry', 'waste_threshold']),
  subjectType: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  daysBefore: z.number().int().min(0).max(365),
  repeatEveryDays: z.number().int().min(1).max(365).nullable().default(null),
  enabled: z.boolean(),
}).strict();

router.get('/rules', async (_req, res, next) => {
  try {
    const [rules,[queue]] = await Promise.all([
      getComplianceRules(),
      pool.query("SELECT status,COUNT(*) AS total FROM email_outbox WHERE status IN ('queued','sending','failed') GROUP BY status"),
    ]);
    const counts = Object.fromEntries(queue.map(r=>[r.status, Number(r.total)]));
    res.json({ data: { rules, delivery: {
      enabled:env.email.enabled, codeRequired:env.requirePickupOtp,
      queued:counts.queued || 0, sending:counts.sending || 0, failed:counts.failed || 0,
    } } });
  }
  catch (error) { next(error); }
});

router.post('/rules', requireCsrf, async (req, res, next) => {
  const parsed = ruleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_COMPLIANCE_RULE', message: parsed.error.issues[0]?.message || 'Check the compliance rule.' } });
  if (parsed.data.ruleType === 'document_expiry' && parsed.data.daysBefore > 365) return res.status(422).json({ error: { code: 'INVALID_COMPLIANCE_RULE', message: 'Document expiry lead time cannot exceed 365 days.' } });
  try {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await saveComplianceRule(connection, parsed.data, req.user.id);
      await connection.execute(
        'INSERT INTO audit_events (actor_user_id,event_type,details,request_id) VALUES (?,?,?,?)',
        [req.user.id, 'admin.compliance_rule_saved', JSON.stringify({ ruleKey: parsed.data.ruleKey, ruleType: parsed.data.ruleType, subjectType: parsed.data.subjectType, enabled: parsed.data.enabled }), req.requestId],
      );
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    res.status(201).json({ data: { rules: await getComplianceRules() }, message: 'Compliance rule saved.' });
  } catch (error) { next(error); }
});

router.get('/findings', async (req, res, next) => {
  try {
    const limit = Number(req.query.limit || 200);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) return res.status(422).json({ error: { code: 'INVALID_LIMIT', message: 'Choose a result limit between 1 and 500.' } });
    res.json({ data: await getComplianceFindings({ limit }) });
  } catch (error) { next(error); }
});

router.post('/run', requireCsrf, async (req, res, next) => {
  try {
    const result = await runComplianceReminders({ actorId: req.user.id, requestId: req.requestId });
    res.json({ data: result, message: result.skipped ? 'This alert-check interval has already completed.' : 'Scheduled compliance and pickup alerts processed.' });
  } catch (error) { next(error); }
});

export default router;
