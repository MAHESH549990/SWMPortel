import { env } from '../config/env.js';

const providerError = () => Object.assign(new Error('Email delivery is unavailable.'), { code: 'EMAIL_PROVIDER_UNAVAILABLE' });

export async function sendEmail({ to, subject, text, idempotencyKey }) {
  if (!env.email.enabled || env.email.provider !== 'resend' || !env.email.apiKey || !env.email.from) throw providerError();
  return postResend(env.email, { to, subject, text, idempotencyKey });
}

const normalized = address => address?.trim().toLowerCase();

// A local inbox test never enables the general outbox, password reset or OTP delivery.
export function canTestContact(req, contactEmail) {
  const address = env.inboxTest?.address;
  return Boolean(address && req.user?.role === 'client' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) &&
    !req.get('forwarded') && !req.get('x-forwarded-for') &&
    normalized(req.user.email) === address && normalized(contactEmail) === address);
}

export async function sendInboxTest(token) {
  if (!env.inboxTest || env.mode !== 'development' || env.email.enabled) throw providerError();
  const message = token
    ? {
        subject: 'Verify your SWM pickup contact on localhost',
        text: `On the computer running SWM Portal, confirm your contact within 30 minutes.\nhttp://localhost:${env.port}/verify-email?token=${encodeURIComponent(token)}\n\nIgnore this message if you did not request it.`,
      }
    : {
        subject: 'SWM Portal inbox test',
        text: 'Your local SWM Portal can reach this inbox. This test does not verify a contact or enable client email.',
      };
  return postResend({ apiKey: env.inboxTest.apiKey, from: 'onboarding@resend.dev' },
    { ...message, to: env.inboxTest.address });
}

async function postResend({ apiKey, from }, { to, subject, text, idempotencyKey }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey.slice(0, 200) } : {}),
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw providerError(); });
  if (!response.ok) throw providerError();
  const result = await response.json().catch(() => null);
  if (typeof result?.id !== 'string' || !result.id.trim()) throw providerError();
  return true;
}
