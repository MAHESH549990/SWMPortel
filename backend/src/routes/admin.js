import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { hashPassword } from '../auth/passwords.js';
import { enqueueEmail, notifyUser } from '../services/notifications.js';
import { dateInTimeZone } from '../services/compliance-utils.js';

const router = Router();
const nextIsoDate = (value, days) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const istDayStartUtc = (value) => new Date(`${value}T00:00:00+05:30`).toISOString().slice(0, 19).replace('T', ' ');
const statusSchema = z.object({ status: z.enum(['active', 'disabled']) });
const profileReviewSchema = z.object({ decision: z.enum(['approved', 'rejected']), remarks: z.string().trim().max(1000).default('') });
const driverCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
});
router.use(requireUser, requireRole('admin'));

router.get('/drivers', async (_req, res, next) => {
  try {
    const [[drivers], [countRows]] = await Promise.all([
      pool.execute("SELECT id, name, email, status, created_at FROM users WHERE role='driver' ORDER BY created_at DESC, id DESC LIMIT 200"),
      pool.execute("SELECT COUNT(*) AS total, COALESCE(SUM(status='active'),0) AS active, COALESCE(SUM(status='disabled'),0) AS disabled FROM users WHERE role='driver'"),
    ]);
    const counts = countRows[0] || { total: 0, active: 0, disabled: 0 };
    res.json({ data: {
      drivers: drivers.map((driver) => ({ ...driver, id: Number(driver.id) })),
      counts: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)])),
    } });
  } catch (error) { next(error); }
});

router.post('/drivers', requireCsrf, async (req, res, next) => {
  const parsed = driverCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a name, valid work email, and password of at least 12 characters (maximum 72 UTF-8 bytes).' } });
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(
        "INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'driver', 'active')",
        [parsed.data.name, parsed.data.email, passwordHash],
      );
      const id = Number(result.insertId);
      if (env.email.enabled) {
        const token = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256').update(`${env.session.secret}:${token}`).digest('hex');
        await connection.execute(
          "INSERT INTO auth_challenges (user_id,purpose,token_hash,expires_at) VALUES (?,'email_verification',?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))",
          [id, tokenHash],
        );
        await enqueueEmail(connection, {
          eventKey: `driver-verify:${id}:${tokenHash.slice(0, 20)}`,
          to: parsed.data.email,
          subject: 'Verify your SWM Portal driver email',
          text: `Your organization administrator created a driver account. Verify your work email within 30 minutes: ${env.appUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}\n\nIf you did not expect this account, contact your organization administrator.`,
        });
      }
      await connection.execute(
        'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, id, 'driver.created', JSON.stringify({ email: parsed.data.email }), req.requestId],
      );
      await connection.commit();
      res.status(201).json({ data: { driver: { id, name: parsed.data.name, email: parsed.data.email, status: 'active', emailVerificationRequired: env.email.enabled } }, message: env.email.enabled ? 'Driver account created. A verification link was queued for the driver’s work email.' : 'Driver account created and activated.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'ACCOUNT_EXISTS', message: 'An account already uses this email address.' } });
      throw error;
    } finally { connection.release(); }
  } catch (error) { next(error); }
});

router.patch('/drivers/:id/status', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = statusSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success || parsed.data.status === 'pending') {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid driver account and access status.' } });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[driver]] = await connection.execute("SELECT status FROM users WHERE id=? AND role='driver' FOR UPDATE", [id]);
    if (!driver) { await connection.rollback(); return res.status(404).json({ error: { code: 'DRIVER_NOT_FOUND', message: 'Driver account was not found.' } }); }
    if (driver.status !== parsed.data.status) {
      await connection.execute('UPDATE users SET status=? WHERE id=?', [parsed.data.status, id]);
        if (parsed.data.status === 'disabled') {
          await connection.execute(
            "UPDATE pickup_location_tracking_sessions SET status='completed',token_hash=NULL,ended_at=UTC_TIMESTAMP() WHERE driver_user_id=? AND status IN ('active','paused')",
            [id],
          );
        }
      await connection.execute(
        'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, id, 'driver.status_changed', JSON.stringify({ from: driver.status, to: parsed.data.status }), req.requestId],
      );
    }
    await connection.commit();
    res.json({ data: { id, status: parsed.data.status }, message: parsed.data.status === 'active' ? 'Driver access restored.' : 'Driver access disabled.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.get('/overview', async (_req, res, next) => {
  try {
    const today = dateInTimeZone(new Date(), 'Asia/Kolkata');
    const tomorrow = nextIsoDate(today, 1);
    const weekStart = nextIsoDate(today, -6);
    const monthHorizon = nextIsoDate(today, 31);
    const [todayOperations, weeklyCollection] = await Promise.all([
      pool.execute(
        `SELECT
          (SELECT CAST(COALESCE(SUM(l.measured_weight_kg),0) AS CHAR) FROM client_daily_waste_logs l WHERE l.measured_on=?) AS generated_today_kg,
          (SELECT CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id JOIN pickup_log_allocations a ON a.pickup_id=p.id WHERE p.status='completed' AND s.client_confirmation_status='confirmed' AND s.client_confirmed_at>=? AND s.client_confirmed_at<?) AS collected_today_kg,
          (SELECT CAST(COALESCE(SUM(GREATEST(a.requested_weight_kg-COALESCE(a.collected_weight_kg,0),0)),0) AS CHAR) FROM pickups p JOIN pickup_log_allocations a ON a.pickup_id=p.id WHERE p.status IN ('requested','assigned','driver_picked','exception','supervisor_reviewed')) AS pending_collection_kg,
          (SELECT COUNT(*) FROM client_statutory_documents d WHERE d.status='approved' AND d.valid_until>=? AND d.valid_until<?
            AND NOT EXISTS (SELECT 1 FROM client_statutory_documents newer
              WHERE newer.client_user_id=d.client_user_id AND newer.document_type=d.document_type
                AND newer.status='approved' AND newer.version>d.version)) AS expiring_documents`,
        [today, istDayStartUtc(today), istDayStartUtc(tomorrow), today, monthHorizon],
      ),
      pool.execute(
        `SELECT CAST(DATE(DATE_ADD(s.client_confirmed_at, INTERVAL 330 MINUTE)) AS CHAR) AS collection_day,
          CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) AS collected_kg
         FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id
         JOIN pickup_log_allocations a ON a.pickup_id=p.id
         WHERE p.status='completed' AND s.client_confirmation_status='confirmed'
           AND s.client_confirmed_at>=? AND s.client_confirmed_at<?
         GROUP BY CAST(DATE(DATE_ADD(s.client_confirmed_at, INTERVAL 330 MINUTE)) AS CHAR)`,
        [istDayStartUtc(weekStart), istDayStartUtc(tomorrow)],
      ),
    ]);
    // Independent dashboard reads run concurrently: a serial await costs one full
    // network round trip to the remote TiDB instance for every count and list.
    const [totalsRows, pendingAccountRows, pendingProfileRows, pendingWasteRows, recentClientRows] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total,
          COALESCE(SUM(status='active'),0) AS active,
          COALESCE(SUM(status='pending'),0) AS pending,
          COALESCE(SUM(status='disabled'),0) AS disabled,
          (SELECT COUNT(*) FROM users WHERE role='driver') AS drivers_total,
          (SELECT COUNT(*) FROM users WHERE role='driver' AND status='active') AS drivers_active,
          (SELECT COUNT(*) FROM client_profile_requests WHERE status='pending') AS profile_reviews_pending,
          (SELECT COUNT(*) FROM waste_disclosure_requests WHERE status='pending') AS waste_reviews_pending
         FROM users WHERE role='client'`,
      ),
      pool.execute("SELECT id, name, email, created_at FROM users WHERE role='client' AND status='pending' ORDER BY created_at ASC, id ASC LIMIT 6"),
      pool.execute(
        `SELECT r.id AS request_id, r.request_type, r.reason, r.created_at,
          u.id AS client_user_id, u.name, u.email, p.company_name
         FROM client_profile_requests r JOIN client_profiles p ON p.id=r.profile_id
         JOIN users u ON u.id=p.client_user_id
         WHERE r.status='pending' ORDER BY r.created_at ASC, r.id ASC LIMIT 6`,
      ),
      pool.execute(
        `SELECT r.id AS request_id, r.request_type, r.created_at,
          d.id AS disclosure_id, u.id AS client_user_id, u.name AS client_name, u.email, c.name AS category_name
         FROM waste_disclosure_requests r JOIN client_waste_disclosures d ON d.id=r.disclosure_id
         JOIN users u ON u.id=d.client_user_id JOIN waste_categories c ON c.id=d.category_id
         WHERE r.status='pending' ORDER BY r.created_at ASC, r.id ASC LIMIT 6`,
      ),
      pool.execute("SELECT id, name, email, status, created_at FROM users WHERE role='client' ORDER BY created_at DESC, id DESC LIMIT 6"),
    ]);
    const [[counts]] = totalsRows;
    const [pendingAccounts] = pendingAccountRows;
    const [pendingProfiles] = pendingProfileRows;
    const [pendingWaste] = pendingWasteRows;
    const [recentClients] = recentClientRows;
    const [operationSummary] = todayOperations;
    const [weeklyRows] = weeklyCollection;
    const weeklyByDate = new Map(weeklyRows.map((row) => [String(row.collection_day).slice(0, 10), String(row.collected_kg || '0')]));
    const weeklyTrend = Array.from({ length: 7 }, (_, index) => {
      const date = nextIsoDate(weekStart, index);
      return { date, collectedKg: weeklyByDate.get(date) || '0' };
    });
    res.json({ data: {
      counts: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)])),
      operations: {
        businessDate: today,
        generatedTodayKg: String(operationSummary.generated_today_kg || '0'),
        collectedTodayKg: String(operationSummary.collected_today_kg || '0'),
        pendingCollectionKg: String(operationSummary.pending_collection_kg || '0'),
        expiringDocuments: Number(operationSummary.expiring_documents || 0),
        weeklyCollection: weeklyTrend,
      },
      profileReviewsPending: Number(counts.profile_reviews_pending || 0),
      wasteReviewsPending: Number(counts.waste_reviews_pending || 0),
      pendingAccounts: pendingAccounts.map((row) => ({ ...row, id: Number(row.id) })),
      pendingProfiles: pendingProfiles.map((row) => ({ ...row, requestId: Number(row.request_id), clientUserId: Number(row.client_user_id) })),
      pendingWaste: pendingWaste.map((row) => ({ ...row, requestId: Number(row.request_id), disclosureId: Number(row.disclosure_id), clientUserId: Number(row.client_user_id) })),
      recentClients: recentClients.map((row) => ({ ...row, id: Number(row.id) })),
    } });
  } catch (error) { next(error); }
});

router.get('/profile-requests', async (_req, res, next) => {
  try {
    const [requests] = await pool.execute(
      `SELECT r.id, r.profile_id, r.request_type, r.status, r.reason, r.created_at,
              u.id AS client_user_id, u.name, u.email, p.company_name
       FROM client_profile_requests r
       JOIN client_profiles p ON p.id=r.profile_id
       JOIN users u ON u.id=p.client_user_id
       WHERE r.status='pending' ORDER BY r.created_at ASC, r.id ASC LIMIT 100`,
    );
    res.json({ data: { requests: requests.map((row) => ({ ...row, id: Number(row.id), profileId: Number(row.profile_id), clientUserId: Number(row.client_user_id) })) } });
  } catch (error) { next(error); }
});

router.patch('/profile-requests/:requestId', requireCsrf, async (req, res, next) => {
  const requestId = Number(req.params.requestId);
  const parsed = profileReviewSchema.safeParse(req.body);
  if (!Number.isSafeInteger(requestId) || requestId < 1 || !parsed.success || (parsed.data.decision === 'rejected' && !parsed.data.remarks)) {
    return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose approve or reject. A rejection needs review remarks.' } });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[request]] = await connection.execute('SELECT * FROM client_profile_requests WHERE id=? FOR UPDATE', [requestId]);
    if (!request || request.status !== 'pending') { await connection.rollback(); return res.status(404).json({ error: { code: 'REQUEST_NOT_PENDING', message: 'This profile request is no longer pending.' } }); }
    const [[profile]] = await connection.execute('SELECT p.*, p.id AS profile_record_id FROM client_profiles p WHERE p.id=? FOR UPDATE', [request.profile_id]);
    const profileId = profile?.profile_record_id ?? profile?.id ?? profile?.ID;
    if (profileId == null) throw new TypeError('Client profile primary key was not returned by the database.');
    if (Number(request.base_version) !== Number(profile.version)) { await connection.rollback(); return res.status(409).json({ error: { code: 'STALE_PROFILE_REQUEST', message: 'The profile changed after this request was created. Ask the client to resubmit.' } }); }
    const decision = parsed.data.decision;
    if (decision === 'approved' && request.request_type === 'edit') {
      const proposed = typeof request.proposed_profile === 'string' ? JSON.parse(request.proposed_profile) : request.proposed_profile;
      const geofence = proposed.geofence || {};
      const custom = JSON.stringify(proposed.customFields || {});
      const [oldContacts] = await connection.execute('SELECT contact_order, mobile, email, mobile_verified_at, email_verified_at FROM client_profile_contacts WHERE profile_id=?', [profileId]);
      await connection.execute(
        `UPDATE client_profiles SET company_name=?, address=?, geofence_min_lat=?, geofence_min_lng=?, geofence_max_lat=?, geofence_max_lng=?, products_manufactured=?, production_capacity=?, production_capacity_unit=?, cpcb_portal_id=?, manpower=?, other_details=?, custom_fields=?, onboarding_status='approved', version=version+1, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?`,
        [proposed.companyName || null, proposed.address || null, geofence.minLat, geofence.minLng, geofence.maxLat, geofence.maxLng, proposed.productsManufactured || null, proposed.productionCapacity, proposed.productionCapacityUnit || null, proposed.cpcbPortalId || null, proposed.manpower, proposed.otherDetails || null, custom, parsed.data.remarks || null, req.user.id, profileId],
      );
      await connection.execute('DELETE FROM client_profile_contacts WHERE profile_id=?', [profile.id]);
      for (const [index, contact] of (proposed.contacts || []).entries()) await connection.execute(
        'INSERT INTO client_profile_contacts (profile_id, contact_order, name, designation, mobile, email, mobile_verified_at, email_verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [profileId, index + 1, contact.name || null, contact.designation || null, contact.mobile || null, contact.email || null,
          oldContacts.find((old) => Number(old.contact_order) === index + 1 && old.mobile === (contact.mobile || null))?.mobile_verified_at || null,
          oldContacts.find((old) => Number(old.contact_order) === index + 1 && old.email === (contact.email || null))?.email_verified_at || null],
      );
    } else {
      const nextStatus = decision === 'approved' ? 'approved' : (request.request_type === 'initial' ? 'changes_requested' : profile.onboarding_status);
      await connection.execute('UPDATE client_profiles SET onboarding_status=?, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [nextStatus, parsed.data.remarks || null, req.user.id, profileId]);
    }
    await connection.execute('UPDATE client_profile_requests SET status=?, reviewed_by=?, review_remarks=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [decision, req.user.id, parsed.data.remarks || null, requestId]);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, profile.client_user_id, `client.profile_${decision}`, JSON.stringify({ requestId, requestType: request.request_type, remarks: parsed.data.remarks || null }), req.requestId],
    );
    await connection.commit();
    res.json({ data: { requestId, status: decision }, message: decision === 'approved' ? 'Client profile approved.' : 'Profile request returned with review remarks.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.get('/users', async (req, res, next) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
  const status = ['pending', 'active', 'disabled'].includes(req.query.status) ? req.query.status : 'all';
  const clauses = ["role = 'client'"];
  const params = [];
  if (status !== 'all') { clauses.push('status = ?'); params.push(status); }
  if (search) { clauses.push('(name LIKE ? OR email LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  try {
    const usersSql = `SELECT id, name, email, status, created_at FROM users WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 100`;
    const [users] = params.length ? await pool.execute(usersSql, params) : await pool.execute(usersSql);
    const [[counts]] = await pool.execute(
      "SELECT COUNT(*) AS total, COALESCE(SUM(status = 'pending'),0) AS pending, COALESCE(SUM(status = 'active'),0) AS active, COALESCE(SUM(status = 'disabled'),0) AS disabled FROM users WHERE role = 'client'",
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
        await notifyUser(connection, {
          userId: id,
          eventKey: `client-access:${id}:${req.requestId}`,
          severity: parsed.data.status === 'active' ? 'success' : 'warning',
          title: parsed.data.status === 'active' ? 'Organization access approved' : 'Organization access changed',
          message: parsed.data.status === 'active' ? 'Your organization account is active. You can now sign in.' : 'Your organization account access has been paused. Contact your administrator if you need help.',
          href: '/login',
        });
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
    const [[profile]] = await pool.execute('SELECT p.*, p.id AS profile_record_id FROM client_profiles p WHERE p.client_user_id=? LIMIT 1', [id]);
    let onboarding = null;
    if (profile) {
      const profileId = profile.profile_record_id ?? profile.id ?? profile.ID;
      if (profileId == null) throw new TypeError('Client profile primary key was not returned by the database.');
      const [[contacts], [requestRows]] = await Promise.all([
        pool.execute('SELECT contact_order, name, designation, mobile, email, mobile_verified_at, email_verified_at FROM client_profile_contacts WHERE profile_id=? ORDER BY contact_order', [profileId]),
        pool.execute("SELECT id, request_type, status, reason, review_remarks, proposed_profile, created_at, reviewed_at FROM client_profile_requests WHERE profile_id=? ORDER BY id DESC LIMIT 1", [profileId]),
      ]);
      const request = requestRows[0];
      if (request?.proposed_profile && typeof request.proposed_profile === 'string') request.proposed_profile = JSON.parse(request.proposed_profile);
      onboarding = { profile: { ...profile, id: Number(profileId), version: Number(profile.version), contacts }, latestRequest: request ? { ...request, id: Number(request.id) } : null };
    }
    res.json({ data: { client: { ...rows[0], id: Number(rows[0].id) }, onboarding } });
  } catch (error) { next(error); }
});

const auditDateBoundary = (date) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCMinutes(value.getUTCMinutes() - 330); return value.toISOString().slice(0, 19).replace('T', ' '); };
function redactAudit(value) {
  if (Array.isArray(value)) return value.map(redactAudit);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, /password|secret|token|otp|cookie|authorization|email|mobile|phone/i.test(key) ? '[redacted]' : redactAudit(item)]));
}

router.get('/audit-log', async (req, res, next) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const cursor = Number.parseInt(req.query.before, 10);
  const params = [];
  const clauses = [];
  if (Number.isSafeInteger(cursor) && cursor > 0) { clauses.push('e.id < ?'); params.push(cursor); }
  const type = String(req.query.type || '').trim().slice(0, 80);
  if (type) { clauses.push('e.event_type LIKE ?'); params.push(`%${type}%`); }
  const dateFrom = String(req.query.dateFrom || '');
  const dateTo = String(req.query.dateTo || '');
  const isDate = (date) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false; const value = new Date(`${date}T00:00:00Z`); return Number.isFinite(value.valueOf()) && value.toISOString().slice(0, 10) === date; };
  if ((dateFrom && !isDate(dateFrom)) || (dateTo && !isDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) return res.status(422).json({ error: { code: 'INVALID_AUDIT_RANGE', message: 'Use a valid date range in YYYY-MM-DD order.' } });
  if (dateFrom) { clauses.push('e.created_at >= ?'); params.push(auditDateBoundary(dateFrom)); }
  if (dateTo) { const nextDay = new Date(new Date(`${dateTo}T00:00:00Z`).valueOf() + 86400000).toISOString().slice(0, 10); clauses.push('e.created_at < ?'); params.push(auditDateBoundary(nextDay)); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  try {
    const auditSql = `SELECT e.id, e.actor_user_id, e.target_user_id, e.event_type, e.details, e.request_id, e.created_at, actor_user.name AS actor_name, target_user.name AS target_name FROM audit_events e LEFT JOIN users actor_user ON actor_user.id=e.actor_user_id LEFT JOIN users target_user ON target_user.id=e.target_user_id ${where} ORDER BY e.id DESC LIMIT ${limit}`;
    const [events] = params.length ? await pool.execute(auditSql, params) : await pool.execute(auditSql);
    res.json({ data: { events: events.map((event) => ({
      ...event,
      id: Number(event.id),
      actor_user_id: Number(event.actor_user_id),
      target_user_id: event.target_user_id == null ? null : Number(event.target_user_id),
      details: redactAudit(typeof event.details === 'string' ? JSON.parse(event.details) : event.details),
    })) } });
  } catch (error) { next(error); }
});

router.get('/daily-waste-logs', async (req, res, next) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const before = Number.parseInt(req.query.before, 10);
  try {
    const params = [];
    const cursorClause = Number.isSafeInteger(before) && before > 0 ? 'WHERE l.id < ?' : '';
    if (cursorClause) params.push(before);
    const logsSql = `SELECT l.id, l.client_user_id, l.disclosure_id, l.measured_on, l.measured_weight_kg,
        l.moisture_percent, l.notes, l.custom_fields, l.custom_fields_version, l.created_at, u.name AS client_name, u.email, c.name AS category_name
       FROM client_daily_waste_logs l
       JOIN users u ON u.id=l.client_user_id
       JOIN client_waste_disclosures d ON d.id=l.disclosure_id
       JOIN waste_categories c ON c.id=d.category_id
       ${cursorClause}
       ORDER BY l.id DESC LIMIT ${limit}`;
    const [logs] = params.length ? await pool.execute(logsSql, params) : await pool.execute(logsSql);
    res.json({ data: { logs: logs.map((row) => ({
      ...row,
      id: Number(row.id),
      clientUserId: Number(row.client_user_id),
      disclosureId: Number(row.disclosure_id),
      measuredWeightKg: Number(row.measured_weight_kg),
      moisturePercent: row.moisture_percent == null ? null : Number(row.moisture_percent),
      customFields: typeof row.custom_fields === 'string' ? JSON.parse(row.custom_fields) : row.custom_fields || {},
      customFieldsVersion: Number(row.custom_fields_version || 1),
    })) } });
  } catch (error) { next(error); }
});

export default router;
