import { createHash } from 'node:crypto';

export function mobileSessionId(token, secret) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const digest = createHash('sha256').update(`${secret}:${token}`).digest('hex');
  return `mobile_${digest}`;
}
