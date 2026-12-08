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
  STORAGE_PROVIDER: z.string().trim().default('local'),
  STORAGE_LOCAL_PATH: z.string().trim().min(1).default('var/private-uploads'),
}).superRefine((values, context) => {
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
  }),
});
