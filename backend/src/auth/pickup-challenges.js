import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export function createPickupConfirmationCode() {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function digestPickupConfirmationCode(code, secret, { userId, pickupId, contactId, email }) {
  if (![userId, pickupId, contactId].every(id => Number.isSafeInteger(Number(id)) && Number(id) > 0) || !email) {
    throw new TypeError('A verified pickup recipient is required.');
  }
  const context = ['pickup-confirmation', String(userId), String(pickupId), String(contactId), email, code];
  return createHmac('sha256', secret).update(JSON.stringify(context)).digest('hex');
}

export function isPickupConfirmationCodeValid(code) {
  return typeof code === 'string' && /^\d{6}$/.test(code);
}

export function matchesPickupConfirmationCode(code, digest, secret, context) {
  if (!isPickupConfirmationCodeValid(code) || typeof digest !== 'string' || !/^[a-f\d]{64}$/i.test(digest)) return false;
  const expected = Buffer.from(digestPickupConfirmationCode(code, secret, context), 'hex');
  const actual = Buffer.from(digest, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
