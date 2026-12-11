export function configureTestEnvironment() {
  Object.assign(process.env, {
    NODE_ENV: 'test', PORT: '8080', APP_URL: 'http://127.0.0.1:8080', APP_TIMEZONE: 'Asia/Kolkata',
    DB_HOST: '127.0.0.1', DB_PORT: '3306', DB_NAME: 'swm_test', DB_USER: 'test_only', DB_PASS: 'test_only',
    DB_SSL_CA: '', DB_SSL_CA_BASE64: '', SESSION_SECRET: 'synthetic-test-secret-that-is-long-enough-123456',
    SESSION_TTL_HOURS: '1', TRUST_PROXY: '0',
    ENABLE_AI: 'false', AI_PROVIDER: 'none', AI_API_KEY: '', AI_MODEL: '',
  });
}
