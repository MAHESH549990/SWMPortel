import test from 'node:test';
import assert from 'node:assert/strict';

test('production configuration refuses HTTP, unverified DB TLS, untrusted proxy, and placeholders', async () => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    APP_URL: 'http://portal.example.org',
    DB_HOST: 'db.example.org', DB_PORT: '4000', DB_NAME: 'swm_portal',
    DB_USER: 'app_user', DB_PASS: 'synthetic-test-password', DB_SSL_CA: '', DB_SSL_CA_BASE64: '',
    SESSION_SECRET: 'synthetic-session-secret-that-is-not-a-placeholder',
    SESSION_TTL_HOURS: '8', TRUST_PROXY: '0',
  });
  await assert.rejects(
    import('../../backend/src/config/env.js'),
    /Invalid or missing environment configuration:.*APP_URL.*DB_SSL_CA.*TRUST_PROXY/,
  );
});
