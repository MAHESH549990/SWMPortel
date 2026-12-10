import { randomUUID } from 'node:crypto';
import { removePrivateObject, savePrivateObject, readPrivateObject } from './private-objects.js';

const signatures = [
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-' },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', test: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])) },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
];

export function detectPrivateDocument(buffer, declaredMime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return null;
  return signatures.find((item) => item.mime === declaredMime && item.test(buffer)) || null;
}

export async function savePrivateDocument(buffer, ext) {
  const key = `${randomUUID()}.${ext}`;
  const mime = ({ pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' })[ext];
  if (!mime) throw new TypeError('Unsupported private document extension.');
  await savePrivateObject(buffer, key, mime);
  return key;
}

export async function readPrivateDocument(key) {
  return readPrivateObject(key);
}

export async function removePrivateDocument(key) {
  return removePrivateObject(key);
}
