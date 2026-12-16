import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  APP_URL: z.string().url().default('http://localhost:8080'),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DB_NAME: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASS: z.string().min(1),
  DB_SSL_CA: z.string().optional().default(''),
  DB_SSL_CA_BASE64: z.string().optional().default(''),
  SESSION_SECRET: z.string().min(32).refine((value) => !/^(replace|change|your|example)[-_ ]/i.test(value), 'Use a generated random session secret.'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(8),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  APP_TIMEZONE: z.string().default('Asia/Kolkata'),
  ALLOW_DEGRADED_PRODUCTION: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_PATH: z.string().trim().min(1).default('var/private-uploads'),
  STORAGE_BUCKET: z.string().trim().default(''),
  STORAGE_ENDPOINT: z.string().trim().default(''),
  STORAGE_REGION: z.string().trim().default('auto'),
  STORAGE_ACCESS_KEY: z.string().default(''),
  STORAGE_SECRET_KEY: z.string().default(''),
  ENABLE_EMAIL: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  EMAIL_PROVIDER: z.enum(['none', 'resend']).default('none'),
  EMAIL_API_KEY: z.string().trim().default(''),
  RESEND_TEST_INBOX: z.string().trim().toLowerCase().default(''),
  RESEND_TEST_API_KEY: z.string().trim().default(''),
  MAIL_FROM: z.string().trim().default(''),
  REQUIRE_PICKUP_OTP: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  ENABLE_COMPLIANCE_REMINDERS: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  ENABLE_AI: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  AI_PROVIDER: z.string().trim().default('none').transform((value) => value || 'none'),
  AI_API_KEY: z.string().trim().default(''),
  AI_MODEL: z.string().trim().default(''),
}).superRefine((values, context) => {
  if (!['none', 'openai'].includes(values.AI_PROVIDER)) {
    context.addIssue({ code: 'custom', path: ['AI_PROVIDER'], message: 'AI_PROVIDER must be none or openai.' });
  }
  if (values.ENABLE_AI && (values.AI_PROVIDER !== 'openai' || !values.AI_API_KEY || !values.AI_MODEL)) {
    context.addIssue({ code: 'custom', path: ['ENABLE_AI'], message: 'AI document analysis requires AI_PROVIDER=openai, AI_API_KEY and AI_MODEL.' });
  }
  if (values.NODE_ENV === 'production') {
    if (new URL(values.APP_URL).protocol !== 'https:') {
      context.addIssue({ code: 'custom', path: ['APP_URL'], message: 'Production APP_URL must use HTTPS.' });
    }
    if (!values.DB_SSL_CA && !values.DB_SSL_CA_BASE64) {
      context.addIssue({ code: 'custom', path: ['DB_SSL_CA'], message: 'Production database TLS requires a CA certificate.' });
    }
    if (values.TRUST_PROXY < 1) {
      context.addIssue({ code: 'custom', path: ['TRUST_PROXY'], message: 'Set the number of trusted reverse proxies in production.' });
    }
    const storageConfigured = values.STORAGE_PROVIDER === 's3' && values.STORAGE_BUCKET && values.STORAGE_ENDPOINT && values.STORAGE_ACCESS_KEY && values.STORAGE_SECRET_KEY;
    if (!storageConfigured && !values.ALLOW_DEGRADED_PRODUCTION) {
      context.addIssue({ code: 'custom', path: ['STORAGE_PROVIDER'], message: 'Production requires a configured private S3-compatible object store.' });
    }
    if (values.STORAGE_ENDPOINT) {
      try { if (new URL(values.STORAGE_ENDPOINT).protocol !== 'https:') throw new Error(); }
      catch { context.addIssue({ code: 'custom', path: ['STORAGE_ENDPOINT'], message: 'S3 storage endpoint must be an HTTPS URL.' }); }
    }
    const emailConfigured = values.ENABLE_EMAIL && values.EMAIL_PROVIDER === 'resend' && values.EMAIL_API_KEY && values.MAIL_FROM;
    if (!emailConfigured && !values.ALLOW_DEGRADED_PRODUCTION) {
      context.addIssue({ code: 'custom', path: ['ENABLE_EMAIL'], message: 'Production requires a configured transactional email provider for verification and recovery.' });
    }
    if (!values.REQUIRE_PICKUP_OTP) {
      context.addIssue({ code: 'custom', path: ['REQUIRE_PICKUP_OTP'], message: 'Production pickup completion requires verified-recipient OTP.' });
    }
  }
  if (values.STORAGE_PROVIDER === 's3') {
    for (const [key, value] of [['STORAGE_BUCKET', values.STORAGE_BUCKET], ['STORAGE_ENDPOINT', values.STORAGE_ENDPOINT], ['STORAGE_ACCESS_KEY', values.STORAGE_ACCESS_KEY], ['STORAGE_SECRET_KEY', values.STORAGE_SECRET_KEY]]) {
      if (!value) context.addIssue({ code: 'custom', path: [key], message: `${key} is required when S3 storage is enabled.` });
    }
    if (values.STORAGE_ENDPOINT) {
      try { if (new URL(values.STORAGE_ENDPOINT).protocol !== 'https:') throw new Error(); }
      catch { context.addIssue({ code: 'custom', path: ['STORAGE_ENDPOINT'], message: 'S3 storage endpoint must be an HTTPS URL.' }); }
    }
  }
  if (values.RESEND_TEST_INBOX || values.RESEND_TEST_API_KEY) {
    if (values.NODE_ENV !== 'development' || values.ENABLE_EMAIL || !values.RESEND_TEST_API_KEY ||
        !z.email().safeParse(values.RESEND_TEST_INBOX).success) {
      context.addIssue({ code: 'custom', path: ['RESEND_TEST_INBOX'], message: 'The inbox test requires development, disabled organization email, a single address and a test key.' });
    }
  }
  if (values.ENABLE_EMAIL && /@resend\.dev\b/i.test(values.MAIL_FROM)) {
    context.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'The Resend test sender is limited to the local inbox test.' });
  }
  if (values.ENABLE_EMAIL && (values.EMAIL_PROVIDER !== 'resend' || !values.EMAIL_API_KEY || !values.MAIL_FROM)) {
    context.addIssue({ code: 'custom', path: ['ENABLE_EMAIL'], message: 'Enabled email requires EMAIL_PROVIDER=resend, EMAIL_API_KEY and MAIL_FROM.' });
  }
});

const result = schema.safeParse(process.env);
if (!result.success) {
  const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
  throw new Error(`Invalid or missing environment configuration: ${fields}`);
}

const values = result.data;
let ssl;
if (values.DB_SSL_CA_BASE64) {
  const ca = Buffer.from(values.DB_SSL_CA_BASE64, 'base64');
  if (!ca.length) throw new Error('DB_SSL_CA_BASE64 is not valid base64 certificate data.');
  ssl = { ca, rejectUnauthorized: true };
} else if (values.DB_SSL_CA) {
  const { readFileSync } = await import('node:fs');
  try {
    ssl = { ca: readFileSync(values.DB_SSL_CA), rejectUnauthorized: true };
  } catch {
    throw new Error('DB_SSL_CA must point to a readable CA certificate file.');
  }
}

export const env = Object.freeze({
  mode: values.NODE_ENV,
  production: values.NODE_ENV === 'production',
  allowDegradedProduction: values.ALLOW_DEGRADED_PRODUCTION,
  port: values.PORT,
  appUrl: values.APP_URL,
  appTimezone: values.APP_TIMEZONE,
  database: Object.freeze({
    host: values.DB_HOST,
    port: values.DB_PORT,
    name: values.DB_NAME,
    user: values.DB_USER,
    password: values.DB_PASS,
    ssl,
  }),
  session: Object.freeze({
    secret: values.SESSION_SECRET,
    ttlMs: values.SESSION_TTL_HOURS * 60 * 60 * 1000,
  }),
  trustProxy: values.TRUST_PROXY,
  storage: Object.freeze({
    provider: values.STORAGE_PROVIDER,
    localPath: (await import('node:path')).resolve(process.cwd(), values.STORAGE_LOCAL_PATH),
    bucket: values.STORAGE_BUCKET,
    endpoint: values.STORAGE_ENDPOINT,
    region: values.STORAGE_REGION,
    accessKey: values.STORAGE_ACCESS_KEY,
    secretKey: values.STORAGE_SECRET_KEY,
  }),
  email: Object.freeze({ enabled: values.ENABLE_EMAIL, provider: values.EMAIL_PROVIDER, apiKey: values.EMAIL_API_KEY, from: values.MAIL_FROM }),
  inboxTest: values.RESEND_TEST_INBOX
    ? Object.freeze({ address: values.RESEND_TEST_INBOX, apiKey: values.RESEND_TEST_API_KEY })
    : null,
  requirePickupOtp: values.REQUIRE_PICKUP_OTP,
  complianceRemindersEnabled: values.ENABLE_COMPLIANCE_REMINDERS,
  aiAnalysis: Object.freeze({ enabled: values.ENABLE_AI, provider: values.AI_PROVIDER, apiKey: values.AI_API_KEY, model: values.AI_MODEL }),
});
