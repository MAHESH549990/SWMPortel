import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../config/env.js';

function unavailable() {
  const error = new Error(env.production
    ? 'Private photo storage is not configured for production.'
    : 'The configured private photo storage provider is not supported.');
  error.status = 503;
  throw error;
}

function localOnly() {
  if (env.storage.provider !== 'local' || env.production) unavailable();
}

export async function savePrivatePhoto(buffer, extension) {
  localOnly();
  const key = `${randomUUID()}.${extension}`;
  await mkdir(env.storage.localPath, { recursive: true, mode: 0o700 });
  await writeFile(join(env.storage.localPath, key), buffer, { flag: 'wx', mode: 0o600 });
  return key;
}

export async function readPrivatePhoto(key) {
  localOnly();
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) {
    const error = new Error('Photo evidence was not found.');
    error.status = 404;
    throw error;
  }
  return readFile(join(env.storage.localPath, key));
}

export async function removePrivatePhoto(key) {
  if (env.storage.provider !== 'local' || env.production) return;
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) return;
  await rm(join(env.storage.localPath, key), { force: true });
}
