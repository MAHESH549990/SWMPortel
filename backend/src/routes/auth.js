import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, passwordNeedsRehash, performDummyPasswordCheck, verifyPassword } from '../auth/passwords.js';
import { pool } from '../db/pool.js';
import { requireCsrf, issueCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { enqueueEmail } from '../services/notifications.js';
import { canTestContact, sendInboxTest } from '../integrations/email.js';
import { mobileSessionId } from '../auth/mobile-session.js';
import { emailVerificationRequired } from '../auth/login-policy.js';
import { requireRole } from '../middleware/authorization.js';

const router = Router();
const signupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
});
const loginSchema = z.object({
  email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});
const mobileLoginSchema = loginSchema.strict();
const passwordValue = z.string().min(12).max(128).refine((value) => Buffer.byteLength(value, 'utf8') <= 72);
const passwordChangeSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordValue }).strict();
const resetRequestSchema = z.object({ email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()) }).strict();
const resetCompleteSchema = z.object({ token: z.string().min(32).max(200), password: passwordValue }).strict();
const tokenSchema = z.object({ token: z.string().min(24).max(200) }).strict();
const tokenDigest = (value) => createHash('sha256').update(`${env.session.secret}:${value}`).digest('hex');
const emailLink = (path, token) => `${env.appUrl.replace(/\/$/, '')}${path}?token=${encodeURIComponent(token)}`;

async function issueChallenge(connection, { userId, purpose, rawToken, lifetimeMinutes, resourceId = null }) {
  const safeLifetime = Number.isInteger(lifetimeMinutes) ? Math.min(1440, Math.max(1, lifetimeMinutes)) : 30;
  const digest = tokenDigest(rawToken);
  await connection.execute('UPDATE auth_challenges SET consumed_at=UTC_TIMESTAMP() WHERE user_id=? AND purpose=? AND resource_id <=> ? AND consumed_at IS NULL', [userId, purpose, resourceId]);
  const [result] = await connection.execute(
    `INSERT INTO auth_challenges (user_id,purpose,resource_id,token_hash,expires_at) VALUES (?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${safeLifetime} MINUTE))`,
    [userId, purpose, resourceId, digest],
  );
  return Number(result.insertId);
}

const toPublicUser = (user) => ({
  id: Number(user.id), name: user.name, email: user.email,
  role: user.role, status: user.status, emailVerified: Boolean(user.email_verified_at),
});

async function authenticateLogin(email, password, req) {
  const ipHash = createHash('sha256').update(req.ip || 'unknown').digest('hex');
  const [attempts] = await pool.execute(
    'SELECT COUNT(*) AS account_total, COALESCE(SUM(ip_hash = ?), 0) AS ip_total FROM login_attempts WHERE email = ? AND attempted_at > (UTC_TIMESTAMP() - INTERVAL 15 MINUTE)',
    [ipHash, email],
  );
  if (Number(attempts[0].account_total) >= 30 || Number(attempts[0].ip_total) >= 8) {
    return { error: { status: 429, code: 'LOGIN_RATE_LIMITED', message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' } };
  }

  const [rows] = await pool.execute(
    'SELECT id, name, email, password_hash, role, status, email_verified_at FROM users WHERE email = ? LIMIT 1', [email],
  );
  const user = rows[0];
  const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user) await performDummyPasswordCheck(password);
  if (!user || !passwordMatches) {
    await pool.execute('INSERT INTO login_attempts (email, ip_hash) VALUES (?, ?)', [email, ipHash]);
    return { error: { status: 401, code: 'INVALID_CREDENTIALS', message: 'The email or password was not recognized.' } };
  }
  if (user.status !== 'active') {
    const message = user.status === 'pending'
      ? 'Your account request is awaiting administrator approval.'
      : 'This account is currently disabled. Contact your organization administrator.';
    return { error: { status: 403, code: 'ACCOUNT_NOT_ACTIVE', message } };
  }
  // Public client signups and admin-provisioned staff must verify ownership.
  // The bootstrap administrator is created only by the trusted CLI command.
  if (emailVerificationRequired(user, env.email.enabled)) {
    return { error: { status: 403, code: 'EMAIL_NOT_VERIFIED', message: 'Verify your work email before signing in. Request a new verification link if needed.' } };
  }

  await pool.execute('DELETE FROM login_attempts WHERE email = ? AND ip_hash = ?', [email, ipHash]);
  if (passwordNeedsRehash(user.password_hash)) {
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), user.id]);
  }
  return { user };
}

router.get('/csrf', issueCsrf);

router.post('/signup', requireCsrf, async (req, res, next) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid name and work email, and use a password with at least 12 characters.' } });
  try {
    const { name, email, password } = parsed.data;
    const passwordHash = await hashPassword(password);
    try {
      const connection = await pool.getConnection();
      let result;
      try {
        await connection.beginTransaction();
        [result] = await connection.execute("INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'client', 'pending')", [name, email, passwordHash]);
        if (env.email.enabled) {
          const token = randomBytes(32).toString('base64url');
          await issueChallenge(connection, { userId: Number(result.insertId), purpose: 'email_verification', rawToken: token, lifetimeMinutes: 30 });
          await enqueueEmail(connection, { eventKey: `email-verify:${result.insertId}:${tokenDigest(token).slice(0, 20)}`, to: email, subject: 'Verify your SWM Portal email', text: `Use this link within 30 minutes to verify your email: ${emailLink('/verify-email', token)}\n\nIf you did not request this account, ignore this email.` });
        }
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
      res.status(201).json({ data: { id: Number(result.insertId), status: 'pending' }, message: env.email.enabled ? 'Check your work email for the verification link. You also need administrator approval before you can sign in.' : 'Your access request was sent to an administrator for approval.' });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'ACCOUNT_EXISTS', message: 'An account request for this email already exists. Contact your organization administrator.' } });
      throw error;
    }
  } catch (error) { next(error); }
});

router.post('/login', requireCsrf, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter your work email and password.' } });
  try {
    const authenticated = await authenticateLogin(parsed.data.email, parsed.data.password, req);
    if (authenticated.error) return res.status(authenticated.error.status).json({ error: { code: authenticated.error.code, message: authenticated.error.message } });
    const { user } = authenticated;
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.userId = Number(user.id);
    req.session.csrfToken = randomBytes(32).toString('base64url');
    res.json({ data: { user: toPublicUser(user), csrfToken: req.session.csrfToken }, message: `Welcome back, ${user.name}.` });
  } catch (error) { next(error); }
});

router.post('/mobile/login', async (req, res, next) => {
  const parsed = mobileLoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter your work email and password.' } });
  try {
    const authenticated = await authenticateLogin(parsed.data.email, parsed.data.password, req);
    if (authenticated.error) return res.status(authenticated.error.status).json({ error: { code: authenticated.error.code, message: authenticated.error.message } });
    const { user } = authenticated;
    if (user.role !== 'driver') return res.status(403).json({ error: { code: 'DRIVER_APP_ONLY', message: 'The mobile app is available to driver accounts only.' } });

    const accessToken = randomBytes(32).toString('base64url');
    const sessionId = mobileSessionId(accessToken, env.session.secret);
    const expiresAt = Date.now() + env.session.ttlMs;
    await pool.execute(
      'INSERT INTO web_sessions (session_id,expires_at,data) VALUES (?,?,?)',
      [sessionId, expiresAt, JSON.stringify({ userId: Number(user.id), mobile: true })],
    );
    res.json({ data: { user: toPublicUser(user), accessToken, tokenType: 'Bearer', expiresAt: new Date(expiresAt).toISOString() }, message: 'Driver signed in securely.' });
  } catch (error) { next(error); }
});

// A tracking capability is independent of a login token. An explicit driver
// sign-out ends sharing on all devices, even if the browser has already closed.
async function pauseDriverTracking(req) {
  if (req.user.role !== 'driver') return;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      "SELECT id,pickup_id FROM pickup_location_tracking_sessions WHERE driver_user_id=? AND status='active' FOR UPDATE",
      [req.user.id],
    );
    for (const session of sessions) {
      await connection.execute(
        "UPDATE pickup_location_tracking_sessions SET status='paused',token_hash=NULL,ended_at=UTC_TIMESTAMP() WHERE id=?",
        [session.id],
      );
      await connection.execute(
        'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
        [req.user.id, req.user.id, 'pickup.location_tracking_paused', JSON.stringify({ pickupId: Number(session.pickup_id), source: 'driver_logout' }), req.requestId],
      );
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

router.post('/mobile/logout', requireUser, requireRole('driver'), async (req, res, next) => {
  if (!req.deviceAuth || !req.mobileSessionId) return res.status(401).json({ error: { code: 'MOBILE_SESSION_REQUIRED', message: 'Use the mobile session to sign out.' } });
  try {
    await pauseDriverTracking(req);
    await pool.execute('DELETE FROM web_sessions WHERE session_id=?', [req.mobileSessionId]);
    res.json({ data: { signedOut: true }, message: 'Driver signed out on this device.' });
  } catch (error) { next(error); }
});

router.get('/me', requireUser, (req, res) => res.json({ data: { user: toPublicUser(req.user) } }));

router.post('/password/change', requireCsrf, requireUser, async (req, res, next) => {
  const parsed = passwordChangeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_PASSWORD', message: 'Enter your current password and a new password of at least 12 characters.' } });
  try {
    const [[current]] = await pool.execute('SELECT password_hash FROM users WHERE id=? LIMIT 1', [req.user.id]);
    if (!current || !(await verifyPassword(parsed.data.currentPassword, current.password_hash))) return res.status(401).json({ error: { code: 'CURRENT_PASSWORD_INVALID', message: 'The current password was not recognized.' } });
    const hash = await hashPassword(parsed.data.newPassword);
    await pool.execute('UPDATE users SET password_hash=? WHERE id=?', [hash, req.user.id]);
    await pool.execute("DELETE FROM web_sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(CAST(data AS JSON), '$.userId')) = ?", [String(req.user.id)]);
    await pool.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,JSON_OBJECT(),?)', [req.user.id, req.user.id, 'account.password_changed', req.requestId]);
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.userId = Number(req.user.id);
    req.session.csrfToken = randomBytes(32).toString('base64url');
    res.json({ data: { csrfToken: req.session.csrfToken }, message: 'Your password was changed. Other active sessions were signed out.' });
  } catch (error) { next(error); }
});

router.post('/password-reset/request', requireCsrf, async (req, res, next) => {
  const parsed = resetRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid account email address.' } });
  if (!env.email.enabled) return res.status(503).json({ error: { code: 'EMAIL_DELIVERY_DISABLED', message: 'Password recovery email is not configured for this environment.' } });
  try {
    const [[user]] = await pool.execute("SELECT id,email,name FROM users WHERE email=? AND status='active' LIMIT 1", [parsed.data.email]);
    if (user) {
      const [[rate]] = await pool.execute("SELECT COUNT(*) AS total FROM auth_challenges WHERE user_id=? AND purpose='password_reset' AND created_at>UTC_TIMESTAMP()-INTERVAL 15 MINUTE", [user.id]);
      if (Number(rate.total) < 3) {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const token = randomBytes(32).toString('base64url');
          await issueChallenge(connection, { userId: Number(user.id), purpose: 'password_reset', rawToken: token, lifetimeMinutes: 30 });
          await enqueueEmail(connection, { eventKey: `password-reset:${user.id}:${tokenDigest(token).slice(0, 20)}`, to: user.email, subject: 'Reset your SWM Portal password', text: `Use this link within 30 minutes to reset your password: ${emailLink('/reset-password', token)}\n\nIf you did not request this, ignore this email.` });
          await connection.commit();
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
      }
    }
    res.status(202).json({ data: null, message: 'If the account is eligible, password recovery instructions will be sent to its registered email.' });
  } catch (error) { next(error); }
});

router.post('/password-reset/complete', requireCsrf, async (req, res, next) => {
  const parsed = resetCompleteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_RESET', message: 'The reset link or new password is invalid.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[challenge]] = await connection.execute("SELECT id,user_id FROM auth_challenges WHERE purpose='password_reset' AND token_hash=? AND consumed_at IS NULL AND attempts<5 AND expires_at>UTC_TIMESTAMP() FOR UPDATE", [tokenDigest(parsed.data.token)]);
    if (!challenge) { await connection.rollback(); return res.status(400).json({ error: { code: 'RESET_EXPIRED', message: 'This reset link is invalid or expired. Request a new one.' } }); }
    const passwordHash = await hashPassword(parsed.data.password);
    await connection.execute('UPDATE users SET password_hash=? WHERE id=?', [passwordHash, challenge.user_id]);
    await connection.execute('UPDATE auth_challenges SET consumed_at=UTC_TIMESTAMP() WHERE id=?', [challenge.id]);
    await connection.execute("DELETE FROM web_sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(CAST(data AS JSON), '$.userId')) = ?", [String(challenge.user_id)]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,JSON_OBJECT(),?)', [challenge.user_id, challenge.user_id, 'account.password_reset', req.requestId]);
    await connection.commit();
    res.json({ data: null, message: 'Your password was reset. Sign in with the new password.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/email-verification/request', requireCsrf, async (req, res, next) => {
  const parsed = resetRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid account email address.' } });
  if (!env.email.enabled) return res.status(503).json({ error: { code: 'EMAIL_DELIVERY_DISABLED', message: 'Email verification is not configured for this environment.' } });
  try {
    const [[user]] = await pool.execute("SELECT id,email FROM users WHERE email=? AND email_verified_at IS NULL LIMIT 1", [parsed.data.email]);
    if (user) {
      const [[rate]] = await pool.execute("SELECT COUNT(*) AS total FROM auth_challenges WHERE user_id=? AND purpose='email_verification' AND created_at>UTC_TIMESTAMP()-INTERVAL 15 MINUTE", [user.id]);
      if (Number(rate.total) < 3) {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const token = randomBytes(32).toString('base64url');
          await issueChallenge(connection, { userId: Number(user.id), purpose: 'email_verification', rawToken: token, lifetimeMinutes: 30 });
          await enqueueEmail(connection, { eventKey: `email-verify:${user.id}:${tokenDigest(token).slice(0, 20)}`, to: user.email, subject: 'Verify your SWM Portal email', text: `Use this link within 30 minutes to verify your email: ${emailLink('/verify-email', token)}\n\nIf you did not request this, ignore this email.` });
          await connection.commit();
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
      }
    }
    res.status(202).json({ data: null, message: 'If the account needs verification, a link will be sent to its registered email.' });
  } catch (error) { next(error); }
});

// Account verification has no resource. A pickup contact link is valid only
// for the specific approved contact row, which is replaced on profile edits.
router.post('/contact-verification/request', requireUser, requireRole('client'), requireCsrf, async (req, res, next) => {
  const disabled = () => res.status(503).json({ error: { code: 'EMAIL_DELIVERY_DISABLED', message: 'Email delivery is unavailable. Contact your administrator.' } });
  if (!env.email.enabled && !canTestContact(req, req.user.email)) return disabled();
  const connection = await pool.getConnection();
  let inboxToken;
  try {
    await connection.beginTransaction();
    const [[contact]] = await connection.execute(
      `SELECT c.id,c.email,c.email_verified_at FROM client_profile_contacts c
       JOIN client_profiles p ON p.id=c.profile_id
       WHERE p.client_user_id=? AND p.onboarding_status='approved' AND c.contact_order=1 FOR UPDATE`, [req.user.id],
    );
    if (!contact?.email || contact.email_verified_at) {
      await connection.rollback();
      return res.status(409).json({ error: { code: 'CONTACT_UNAVAILABLE', message: 'Check the approved primary email and its verification status in your company profile.' } });
    }
    if (!env.email.enabled && !canTestContact(req, contact.email)) {
      await connection.rollback();
      return disabled();
    }
    const [[rate]] = await connection.execute(
      "SELECT COUNT(*) AS total FROM auth_challenges WHERE user_id=? AND purpose='email_verification' AND resource_id IS NOT NULL AND created_at>UTC_TIMESTAMP()-INTERVAL 15 MINUTE", [req.user.id],
    );
    if (Number(rate.total) >= 3) {
      await connection.rollback();
      return res.status(429).json({ error: { code: 'CONTACT_RATE_LIMIT', message: 'Wait 15 minutes before requesting another contact link.' } });
    }
    const token = randomBytes(32).toString('base64url');
    const challengeId = await issueChallenge(connection, { userId: req.user.id, purpose: 'email_verification', resourceId: contact.id, rawToken: token, lifetimeMinutes: 30 });
    if (env.email.enabled) await enqueueEmail(connection, {
      eventKey: `contact-verify:${challengeId}`, to: contact.email, subject: 'Confirm your pickup contact email',
      text: `Confirm this address to receive SWM pickup codes. Open this link within 30 minutes: ${emailLink('/verify-email', token)}\n\nIf you are not the pickup contact, ignore this message.`,
    });
    await connection.commit();
    if (env.email.enabled) return res.status(202).json({ data: null, message: 'Verification email queued. The primary contact has 30 minutes to confirm the link.' });
    inboxToken = token;
  } catch (error) { await connection.rollback(); return next(error); }
  finally { connection.release(); }

  // Keep network calls outside the contact lock. Failed attempts still count
  // toward the same short-lived challenge limit as normal verification.
  try {
    await sendInboxTest(inboxToken);
    res.status(202).json({ data: null, message: 'Resend accepted the test email. Open the link on this computer within 30 minutes.' });
  } catch {
    res.status(502).json({ error: { code: 'INBOX_TEST_FAILED', message: 'Resend did not confirm the test. Check the account inbox and sending key.' } });
  }
});

router.post('/email-verification/complete', requireCsrf, async (req, res, next) => {
  const parsed = tokenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_VERIFICATION', message: 'The verification link is invalid or expired.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[challenge]] = await connection.execute("SELECT id,user_id,resource_id FROM auth_challenges WHERE purpose='email_verification' AND token_hash=? AND consumed_at IS NULL AND attempts<5 AND expires_at>UTC_TIMESTAMP() FOR UPDATE", [tokenDigest(parsed.data.token)]);
    if (!challenge) { await connection.rollback(); return res.status(400).json({ error: { code: 'VERIFICATION_EXPIRED', message: 'This verification link is invalid or expired. Request a new one.' } }); }
    const isContact = challenge.resource_id != null;
    if (isContact) {
      const [result] = await connection.execute(
        `UPDATE client_profile_contacts SET email_verified_at=UTC_TIMESTAMP()
         WHERE id=? AND contact_order=1 AND email IS NOT NULL AND email_verified_at IS NULL
           AND profile_id IN (SELECT id FROM client_profiles WHERE client_user_id=? AND onboarding_status='approved')`,
        [challenge.resource_id, challenge.user_id],
      );
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(400).json({ error: { code: 'CONTACT_CHANGED', message: 'This contact link is no longer current. Request another from the company profile.' } });
      }
    } else {
      await connection.execute('UPDATE users SET email_verified_at=UTC_TIMESTAMP() WHERE id=?', [challenge.user_id]);
    }
    await connection.execute('UPDATE auth_challenges SET consumed_at=UTC_TIMESTAMP() WHERE id=?', [challenge.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,JSON_OBJECT(),?)', [challenge.user_id, challenge.user_id, isContact ? 'client.primary_contact_verified' : 'account.email_verified', req.requestId]);
    await connection.commit();
    res.json({ data: null, message: isContact ? 'The primary email is verified for pickup codes.' : 'Your email address is verified.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/logout', requireCsrf, requireUser, async (req, res, next) => {
  try {
    await pauseDriverTracking(req);
    await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
    res.clearCookie('swm.sid', { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
    res.json({ data: null, message: 'You have been securely signed out.' });
  } catch (error) { next(error); }
});

export default router;
