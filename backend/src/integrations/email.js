import { env } from '../config/env.js';

const providerError = () => Object.assign(new Error('Email delivery is unavailable.'), { code: 'EMAIL_PROVIDER_UNAVAILABLE' });

export async function sendEmail({ to, subject, text, idempotencyKey }) {
  if (!env.email.enabled || env.email.provider !== 'resend' || !env.email.apiKey || !env.email.from) throw providerError();
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.email.apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey.slice(0, 200) } : {}),
    },
    body: JSON.stringify({ from: env.email.from, to: [to], subject, text }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw providerError(); });
  if (!response.ok) throw providerError();
  return true;
}
