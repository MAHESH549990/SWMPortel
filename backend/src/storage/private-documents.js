import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../config/env.js';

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

function ensureLocalStorage() {
  if (env.storage.provider === 'local' && !env.production) return;
  const error = new Error(env.production ? 'Private document storage is not configured for production.' : 'The configured private document storage provider is not supported.');
  error.status = 503;
  throw error;
}

function filePath(key) {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/.test(key)) {
    const error = new Error('Document file was not found.'); error.status = 404; throw error;
  }
  return join(env.storage.localPath, key);
}

export async function savePrivateDocument(buffer, ext) {
  ensureLocalStorage();
  const key = `${randomUUID()}.${ext}`;
  await mkdir(env.storage.localPath, { recursive: true, mode: 0o700 });
  await writeFile(filePath(key), buffer, { flag: 'wx', mode: 0o600 });
  return key;
}

export async function readPrivateDocument(key) {
  ensureLocalStorage();
  return readFile(filePath(key));
}

export async function removePrivateDocument(key) {
  if (env.storage.provider !== 'local' || env.production) return;
  try { await rm(filePath(key), { force: true }); } catch { /* preserve original failure */ }
}
