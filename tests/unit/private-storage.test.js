import test from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const storage = await import('../../backend/src/storage/private-objects.js');
const documents = await import('../../backend/src/storage/private-documents.js');

test('S3-compatible signing is stable for a fixed request and rejects unsafe storage keys', () => {
  const config = { endpoint: 'https://objects.example.test', bucket: 'swm-private', region: 'auto', accessKey: 'synthetic-access', secretKey: 'synthetic-secret' };
  const options = { method: 'PUT', key: '123e4567-e89b-12d3-a456-426614174000.pdf', body: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', now: new Date('2026-12-09T12:00:00.000Z'), config };
  const first = storage.signS3Request(options);
  const second = storage.signS3Request(options);
  assert.equal(first.url.href, 'https://objects.example.test/swm-private/123e4567-e89b-12d3-a456-426614174000.pdf');
  assert.equal(first.headers.authorization, second.headers.authorization);
  assert.match(first.headers.authorization, /^AWS4-HMAC-SHA256 Credential=synthetic-access\//);
  assert.throws(() => storage.signS3Request({ ...options, key: '../private.pdf' }), /Invalid private object key/);
  assert.throws(() => storage.signS3Request({ ...options, config: { ...config, endpoint: 'http://objects.example.test' } }), /requires HTTPS/);
});

test('private document validation checks file signatures as well as claimed MIME type', () => {
  assert.equal(documents.detectPrivateDocument(Buffer.from('%PDF-synthetic'), 'application/pdf').ext, 'pdf');
  assert.equal(documents.detectPrivateDocument(Buffer.from('<html>not a pdf'), 'application/pdf'), null);
  assert.equal(documents.detectPrivateDocument(Buffer.from([0xff, 0x00, 0xff, 0x00]), 'image/jpeg'), null);
});
