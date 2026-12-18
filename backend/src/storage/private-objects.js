import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../config/env.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value, encoding) => createHmac('sha256', key).update(value).digest(encoding);
const localFile = (key) => {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png|webp|txt)$/.test(key)) throw Object.assign(new Error('Private file was not found.'), { status: 404 });
  return join(env.storage.localPath, key);
};

export function signS3Request({ method, key, body = Buffer.alloc(0), mimeType, now = new Date(), config = env.storage }) {
  const endpoint = new URL(config.endpoint);
  if (endpoint.protocol !== 'https:') throw new Error('Private object storage requires HTTPS.');
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png|webp|txt)$/.test(key)) throw new Error('Invalid private object key.');
  const normalizedTime = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = normalizedTime.slice(0, 8);
  const objectPath = `${endpoint.pathname.replace(/\/$/, '')}/${encodeURIComponent(config.bucket)}/${encodeURIComponent(key)}`;
  const url = new URL(`${endpoint.origin}${objectPath}`);
  const payloadHash = hash(body || Buffer.alloc(0));
  const headers = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': normalizedTime };
  if (method === 'PUT') headers['content-type'] = mimeType || 'application/octet-stream';
  const signedHeaders = Object.keys(headers).sort().join(';');
  const canonicalHeaders = Object.keys(headers).sort().map((name) => `${name}:${headers[name].trim()}\n`).join('');
  const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', normalizedTime, scope, hash(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretKey}`, date), config.region), 's3'), 'aws4_request');
  const signature = hmac(signingKey, stringToSign, 'hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { url, headers, body, stringToSign };
}

async function requestObject(method, key, body, mimeType) {
  if (!env.storage.bucket || !env.storage.endpoint || !env.storage.accessKey || !env.storage.secretKey) throw Object.assign(new Error('Private object storage is not configured.'), { status: 503 });
  const signed = signS3Request({ method, key, body: body || Buffer.alloc(0), mimeType });
  const response = await fetch(signed.url, { method, headers: signed.headers, body: method === 'GET' || method === 'DELETE' ? undefined : body, redirect: 'error', signal: AbortSignal.timeout(12000) }).catch(() => null);
  if (!response || !response.ok) throw Object.assign(new Error('Private object storage request failed.'), { status: 503, code: 'OBJECT_STORAGE_UNAVAILABLE' });
  return response;
}

export async function savePrivateObject(buffer, key, mimeType) {
  if (env.storage.provider === 'local') {
    if (env.production) throw Object.assign(new Error('Local private-file storage is development-only.'), { status: 503 });
    const file = localFile(key);
    await mkdir(env.storage.localPath, { recursive: true, mode: 0o700 });
    await writeFile(file, buffer, { flag: 'wx', mode: 0o600 });
    return key;
  }
  await requestObject('PUT', key, buffer, mimeType);
  return key;
}

export async function readPrivateObject(key) {
  if (env.storage.provider === 'local') {
    if (env.production) throw Object.assign(new Error('Local private-file storage is development-only.'), { status: 503 });
    return readFile(localFile(key));
  }
  const response = await requestObject('GET', key);
  return Buffer.from(await response.arrayBuffer());
}

export async function removePrivateObject(key) {
  if (env.storage.provider === 'local') {
    if (env.production) return;
    try { await rm(localFile(key), { force: true }); } catch { /* keep the original request failure */ }
    return;
  }
  await requestObject('DELETE', key).catch(() => {});
}
