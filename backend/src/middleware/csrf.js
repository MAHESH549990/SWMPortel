import { randomBytes, timingSafeEqual } from 'node:crypto';

export function issueCsrf(req, res) {
  req.session.csrfToken ??= randomBytes(32).toString('base64url');
  res.json({ csrfToken: req.session.csrfToken });
}

export function requireCsrf(req, res, next) {
  // Native clients use a non-cookie bearer session, so browsers cannot attach
  // their credentials cross-site and the session does not need CSRF tokens.
  if (req.deviceAuth === true) return next();
  const supplied = req.get('x-csrf-token');
  const expected = req.session?.csrfToken;
  if (typeof supplied !== 'string' || typeof expected !== 'string') {
    return res.status(419).json({ error: { code: 'CSRF_INVALID', message: 'Refresh the page and try again.' } });
  }
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return res.status(419).json({ error: { code: 'CSRF_INVALID', message: 'Refresh the page and try again.' } });
  }
  next();
}
