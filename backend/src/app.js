import { randomUUID } from 'node:crypto';
import express from 'express';
import session from 'express-session';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { MySqlSessionStore } from './db/session-store.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import profileRoutes from './routes/profiles.js';
import wasteDisclosureRoutes from './routes/waste-disclosures.js';
import adminWasteRoutes from './routes/admin-waste.js';
import dailyWasteLogRoutes from './routes/daily-waste-logs.js';
import pickupRoutes from './routes/pickups.js';
import adminPickupRoutes from './routes/admin-pickups.js';
import driverPickupRoutes from './routes/driver-pickups.js';
import pickupEvidenceRoutes from './routes/pickup-evidence.js';
import statutoryDocumentRoutes from './routes/statutory-documents.js';
import adminDocumentRoutes from './routes/admin-documents.js';
import documentFileRoutes from './routes/document-files.js';

export function createApp() {
  const app = express();
  if (env.trustProxy > 0) app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });
  app.use(helmet());
  app.use(express.json({ limit: '256kb', strict: true }));
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Liveness does not depend on database availability. Readiness does.
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/ready', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      await pool.query('SELECT 1 FROM users LIMIT 1');
      await pool.query('SELECT 1 FROM web_sessions LIMIT 1');
      await pool.query('SELECT 1 FROM audit_events LIMIT 1');
      await pool.query('SELECT 1 FROM client_profiles LIMIT 1');
      await pool.query('SELECT 1 FROM client_profile_requests LIMIT 1');
      await pool.query('SELECT 1 FROM client_waste_disclosures LIMIT 1');
      await pool.query('SELECT 1 FROM waste_disclosure_requests LIMIT 1');
      await pool.query('SELECT 1 FROM waste_categories LIMIT 1');
      await pool.query('SELECT 1 FROM dynamic_field_definitions LIMIT 1');
      await pool.query('SELECT 1 FROM client_daily_waste_logs LIMIT 1');
      await pool.query('SELECT 1 FROM pickups LIMIT 1');
      await pool.query('SELECT 1 FROM pickup_log_allocations LIMIT 1');
      await pool.query('SELECT 1 FROM pickup_driver_submissions LIMIT 1');
      await pool.query('SELECT 1 FROM pickup_photos LIMIT 1');
      await pool.query('SELECT client_confirmation_remarks, client_confirmed_at FROM pickup_driver_submissions LIMIT 1');
      await pool.query('SELECT id FROM client_statutory_documents LIMIT 1');
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'not_ready' });
    }
  });

  app.use(session({
    name: 'swm.sid',
    secret: env.session.secret,
    store: new MySqlSessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      secure: env.production,
      sameSite: 'lax',
      path: '/',
      maxAge: env.session.ttlMs,
    },
  }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Wait a few minutes and try again.' } },
  });
  app.use('/api/v1/auth', authLimiter, authRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/admin/documents', adminDocumentRoutes);
  app.use('/api/v1/document-files', documentFileRoutes);
  app.use('/api/v1/admin/pickups', adminPickupRoutes);
  app.use('/api/v1/driver/pickups', driverPickupRoutes);
  app.use('/api/v1/pickup-evidence', pickupEvidenceRoutes);
  app.use('/api/v1/admin/waste', adminWasteRoutes);
  app.use('/api/v1/clients', profileRoutes);
  app.use('/api/v1/clients', wasteDisclosureRoutes);
  app.use('/api/v1/clients', dailyWasteLogRoutes);
  app.use('/api/v1/clients', pickupRoutes);
  app.use('/api/v1/clients', statutoryDocumentRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.', requestId: req.requestId } }));
  const frontendDist = resolve(fileURLToPath(new URL('../../frontend/dist', import.meta.url)));
  if (existsSync(frontendDist)) {
    app.use(express.static(frontendDist, { index: false, maxAge: env.production ? '1h' : 0 }));
    // Express 5 uses a named wildcard. The braces make it include `/` as well as nested SPA routes.
    app.get('/{*splat}', (_req, res) => res.sendFile(resolve(frontendDist, 'index.html')));
  }
  app.use((error, req, res, _next) => {
    // Keep secrets, SQL and personal data out of application logs and responses.
    console.error(JSON.stringify({ level: 'error', event: 'request_failed', requestId: req.requestId, code: error.code || 'INTERNAL_ERROR' }));
    if (res.headersSent) return;
    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: {
      code: status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
      message: status === 500 ? 'The request could not be completed.' : error.message,
      requestId: req.requestId,
    } });
  });
  return app;
}
