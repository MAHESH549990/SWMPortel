import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, passwordNeedsRehash, performDummyPasswordCheck, verifyPassword } from '../auth/passwords.js';
import { pool } from '../db/pool.js';
import { requireCsrf, issueCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';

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

const toPublicUser = (user) => ({
  id: Number(user.id), name: user.name, email: user.email,
  role: user.role, status: user.status,
});

router.get('/csrf', issueCsrf);

router.post('/signup', requireCsrf, async (req, res, next) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid name and work email, and use a password with at least 12 characters.' } });
  try {
    const { name, email, password } = parsed.data;
    const passwordHash = await hashPassword(password);
    try {
      const [result] = await pool.execute(
        "INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'client', 'pending')",
        [name, email, passwordHash],
      );
      res.status(201).json({ data: { id: Number(result.insertId), status: 'pending' }, message: 'Your access request was sent to an administrator for approval.' });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'ACCOUNT_EXISTS', message: 'An account request for this email already exists. Contact your organization administrator.' } });
      throw error;
    }
  } catch (error) { next(error); }
});

router.post('/login', requireCsrf, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter your work email and password.' } });
  const { email, password } = parsed.data;
  const ipHash = createHash('sha256').update(req.ip || 'unknown').digest('hex');
  try {
    const [attempts] = await pool.execute(
      'SELECT COUNT(*) AS account_total, COALESCE(SUM(ip_hash = ?), 0) AS ip_total FROM login_attempts WHERE email = ? AND attempted_at > (UTC_TIMESTAMP() - INTERVAL 15 MINUTE)',
      [ipHash, email],
    );
    if (Number(attempts[0].account_total) >= 30 || Number(attempts[0].ip_total) >= 8) {
      return res.status(429).json({ error: { code: 'LOGIN_RATE_LIMITED', message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' } });
    }

    const [rows] = await pool.execute(
      'SELECT id, name, email, password_hash, role, status FROM users WHERE email = ? LIMIT 1', [email],
    );
    const user = rows[0];
    const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user) {
      // Keep the unknown-account path close in cost to a normal bcrypt check.
      await performDummyPasswordCheck(password);
    }
    if (!user || !passwordMatches) {
      await pool.execute('INSERT INTO login_attempts (email, ip_hash) VALUES (?, ?)', [email, ipHash]);
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'The email or password was not recognized.' } });
    }
    if (user.status !== 'active') {
      const message = user.status === 'pending'
        ? 'Your account request is awaiting administrator approval.'
        : 'This account is currently disabled. Contact your organization administrator.';
      return res.status(403).json({ error: { code: 'ACCOUNT_NOT_ACTIVE', message } });
    }

    await pool.execute('DELETE FROM login_attempts WHERE email = ? AND ip_hash = ?', [email, ipHash]);
    if (passwordNeedsRehash(user.password_hash)) {
      await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), user.id]);
    }
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.userId = Number(user.id);
    req.session.csrfToken = randomBytes(32).toString('base64url');
    res.json({ data: { user: toPublicUser(user), csrfToken: req.session.csrfToken }, message: `Welcome back, ${user.name}.` });
  } catch (error) { next(error); }
});

router.get('/me', requireUser, (req, res) => res.json({ data: { user: toPublicUser(req.user) } }));

router.post('/logout', requireCsrf, requireUser, async (req, res, next) => {
  try {
    await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
    res.clearCookie('swm.sid', { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
    res.json({ data: null, message: 'You have been securely signed out.' });
  } catch (error) { next(error); }
});

export default router;
