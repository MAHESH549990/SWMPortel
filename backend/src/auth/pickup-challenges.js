import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export function createPickupConfirmationCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function digestPickupConfirmationCode(code, secret) {
  return createHmac('sha256', secret).update(`pickup-confirmation:${code}`).digest('hex');
}

export function isPickupConfirmationCodeValid(code) {
  return typeof code === 'string' && /^\d{6}$/.test(code);
}

export function matchesPickupConfirmationCode(code, digest, secret) {
  if (!isPickupConfirmationCodeValid(code) || typeof digest !== 'string' || !/^[a-f\d]{64}$/i.test(digest)) return false;
  const expected = Buffer.from(digestPickupConfirmationCode(code, secret), 'hex');
  const actual = Buffer.from(digest, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
