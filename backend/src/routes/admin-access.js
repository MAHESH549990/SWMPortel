import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { randomBytes, createHash } from 'node:crypto';
import { hashPassword } from '../auth/passwords.js';
import { env } from '../config/env.js';
import { enqueueEmail } from '../services/notifications.js';

const router = Router();
router.use(requireUser, requireRole('admin'));

// Staff sections are granted explicitly and enforced by the scoped API routes.
const tabKeys = ['client_records', 'mrf_operations', 'pickup_assignments', 'pickup_review', 'municipal_reports'];
const tabsByRole = {
  supervisor: ['client_records', 'mrf_operations', 'pickup_assignments', 'pickup_review'],
  nagar_nigam: ['client_records', 'mrf_operations', 'municipal_reports'],
};
const uniqueIds = z.array(z.number().int().positive().safe()).max(500).superRefine((ids, context) => {
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'Scope identifiers must be unique.' });
});
const scopeSchema = z.object({
  clientUserIds: uniqueIds.default([]),
  facilityIds: uniqueIds.default([]),
  tabKeys: z.array(z.enum(tabKeys)).max(tabKeys.length).default([]),
}).strict();
const staffCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
  role: z.enum(['supervisor', 'nagar_nigam']),
}).strict();

router.post('/', requireCsrf, async (req, res, next) => {
  const parsed = staffCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_STAFF_ACCOUNT', message: parsed.error.issues[0]?.message || 'Check the staff account details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute("INSERT INTO users (name,email,password_hash,role,status) VALUES (?,?,?,?,'active')", [parsed.data.name, parsed.data.email, await hashPassword(parsed.data.password), parsed.data.role]);
    const userId = Number(result.insertId);
    if (env.email.enabled) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(`${env.session.secret}:${token}`).digest('hex');
      await connection.execute("INSERT INTO auth_challenges (user_id,purpose,token_hash,expires_at) VALUES (?,'email_verification',?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))", [userId, tokenHash]);
      await enqueueEmail(connection, {
        eventKey: `staff-verify:${userId}:${tokenHash.slice(0,20)}`,
        to: parsed.data.email,
        subject: 'Verify your SWM Portal staff email',
        text: `Your administrator created a staff account. Verify your email within 30 minutes: ${env.appUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`,
      });
    }
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, userId, 'staff.created', JSON.stringify({ role: parsed.data.role, email: parsed.data.email }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { userId, name: parsed.data.name, email: parsed.data.email, role: parsed.data.role, status: 'active' }, message: env.email.enabled ? 'Staff account created. The user must verify their email before signing in.' : 'Staff account created. Assign its client, facility and section scopes before use.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'ACCOUNT_EXISTS', message: 'An account already uses this email address.' } });
    next(error);
  } finally { connection.release(); }
});

router.get('/', async (_req, res, next) => {
  try {
    const [[staff], [clients], [facilities], [permissions], [clientScopes], [facilityScopes]] = await Promise.all([
      pool.execute("SELECT id,name,email,role,status FROM users WHERE role IN ('supervisor','nagar_nigam') ORDER BY name,id LIMIT 300"),
      pool.execute("SELECT id,name,email FROM users WHERE role='client' AND status='active' ORDER BY name,id LIMIT 500"),
      pool.execute("SELECT id,facility_name AS facilityName,status FROM mrf_facilities ORDER BY facility_name,id LIMIT 500"),
      pool.execute('SELECT user_id,tab_key FROM user_tab_permissions ORDER BY user_id,tab_key'),
      pool.execute('SELECT user_id,client_user_id FROM user_client_scopes ORDER BY user_id,client_user_id'),
      pool.execute('SELECT user_id,facility_id FROM user_facility_scopes ORDER BY user_id,facility_id'),
    ]);
    const map = new Map(staff.map((user) => [Number(user.id), { ...user, id: Number(user.id), clientUserIds: [], facilityIds: [], tabKeys: [] }]));
    for (const row of permissions) map.get(Number(row.user_id))?.tabKeys.push(row.tab_key);
    for (const row of clientScopes) map.get(Number(row.user_id))?.clientUserIds.push(Number(row.client_user_id));
    for (const row of facilityScopes) map.get(Number(row.user_id))?.facilityIds.push(Number(row.facility_id));
    res.json({ data: { staff: [...map.values()], clients, facilities } });
  } catch (error) { next(error); }
});

router.put('/:userId', requireCsrf, async (req, res, next) => {
  const userId = Number(req.params.userId);
  const parsed = scopeSchema.safeParse(req.body);
  if (!Number.isSafeInteger(userId) || userId < 1 || !parsed.success) {
    return res.status(422).json({ error: { code: 'INVALID_STAFF_SCOPE', message: parsed.success ? 'Choose a valid staff account.' : parsed.error.issues[0]?.message || 'Check the access assignment.' } });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[target]] = await connection.execute("SELECT id,role FROM users WHERE id=? AND role IN ('supervisor','nagar_nigam') AND status='active' FOR UPDATE", [userId]);
    if (!target) { await connection.rollback(); return res.status(404).json({ error: { code: 'STAFF_NOT_FOUND', message: 'Active supervisor or municipal staff account was not found.' } }); }
    if (parsed.data.tabKeys.some((tabKey) => !tabsByRole[target.role].includes(tabKey))) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'ROLE_SECTION_MISMATCH', message: 'A section is not available to this staff role.' } });
    }
    const [clientRows] = await connection.execute(`SELECT id FROM users WHERE role='client' AND status='active' AND id IN (${parsed.data.clientUserIds.map(() => '?').join(',') || 'NULL'})`, parsed.data.clientUserIds);
    const [facilityRows] = await connection.execute(`SELECT id FROM mrf_facilities WHERE status='active' AND id IN (${parsed.data.facilityIds.map(() => '?').join(',') || 'NULL'})`, parsed.data.facilityIds);
    if (clientRows.length !== parsed.data.clientUserIds.length || facilityRows.length !== parsed.data.facilityIds.length) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'INVALID_SCOPE_TARGET', message: 'Every assigned client and facility must exist and be active.' } });
    }
    for (const table of ['user_client_scopes', 'user_facility_scopes', 'user_tab_permissions']) await connection.execute(`DELETE FROM ${table} WHERE user_id=?`, [userId]);
    for (const clientId of parsed.data.clientUserIds) await connection.execute('INSERT INTO user_client_scopes (user_id,client_user_id,granted_by) VALUES (?,?,?)', [userId, clientId, req.user.id]);
    for (const facilityId of parsed.data.facilityIds) await connection.execute('INSERT INTO user_facility_scopes (user_id,facility_id,granted_by) VALUES (?,?,?)', [userId, facilityId, req.user.id]);
    for (const tabKey of parsed.data.tabKeys) await connection.execute('INSERT INTO user_tab_permissions (user_id,tab_key,granted_by) VALUES (?,?,?)', [userId, tabKey, req.user.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, userId, 'staff.scope_changed', JSON.stringify({ clientCount: parsed.data.clientUserIds.length, facilityCount: parsed.data.facilityIds.length, tabKeys: parsed.data.tabKeys }), req.requestId]);
    await connection.commit();
    res.json({ data: { userId, ...parsed.data }, message: 'Staff access scopes were updated.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
