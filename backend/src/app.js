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
import adminBroadcastRoutes from './routes/admin-broadcast.js';
import adminRoutes from './routes/admin.js';
import profileRoutes from './routes/profiles.js';
import wasteDisclosureRoutes from './routes/waste-disclosures.js';
import adminWasteRoutes from './routes/admin-waste.js';
import dailyWasteLogRoutes from './routes/daily-waste-logs.js';
import pickupRoutes from './routes/pickups.js';
import adminPickupRoutes from './routes/admin-pickups.js';
import driverPickupRoutes from './routes/driver-pickups.js';
import driverLocationIngestRoutes from './routes/driver-location-ingest.js';
import pickupEvidenceRoutes from './routes/pickup-evidence.js';
import statutoryDocumentRoutes from './routes/statutory-documents.js';
import adminDocumentRoutes from './routes/admin-documents.js';
import documentFileRoutes from './routes/document-files.js';
import documentCalendarRoutes from './routes/document-calendar.js';
import renewalRoutes from './routes/renewals.js';
import adminMrfRoutes from './routes/admin-mrf.js';
import adminInsightsRoutes from './routes/admin-insights.js';
import notificationRoutes from './routes/notifications.js';
import staffRoutes from './routes/staff.js';
import adminAccessRoutes from './routes/admin-access.js';
import adminComplianceRoutes from './routes/admin-compliance.js';
import evidenceFileAccessRoutes from './routes/evidence-file-access.js';
import { documentaryEvidenceAdminRoutes, documentaryEvidenceClientRoutes } from './routes/documentary-evidence.js';

import bagRoutes from './routes/bags.js';
import { BagError } from './services/bags.js';

function readinessFailure(res, error, migration) {
  const errorCode = String(error?.code || '');
  if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_BAD_TABLE_ERROR'].includes(errorCode)) {
    return res.status(503).json({ status: 'not_ready', code: 'MIGRATION_REQUIRED', requiredMigration: migration });
  }
  if (['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR'].includes(errorCode)) {
    return res.status(503).json({ status: 'not_ready', code: 'DATABASE_ACCESS_DENIED' });
  }
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'PROTOCOL_CONNECTION_LOST', 'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR'].includes(errorCode)) {
    return res.status(503).json({ status: 'not_ready', code: 'DATABASE_UNAVAILABLE' });
  }
  return res.status(503).json({ status: 'not_ready', code: 'DATABASE_CHECK_FAILED' });
}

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
      await pool.query('SELECT id FROM mrf_facilities LIMIT 1');
      await pool.query('SELECT id FROM mrf_inventory_movements LIMIT 1');
      await pool.query('SELECT id FROM mrf_dispatch_allocations LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, null);
    }
    try {
      // Phase 7 schema is required by password recovery, email verification,
      // scoped staff access, Form 5, durable reminders, and MRF operations.
      await pool.query('SELECT email_verified_at FROM users LIMIT 1');
      await pool.query('SELECT custom_fields_version FROM client_profiles LIMIT 1');
      await pool.query('SELECT custom_fields, custom_fields_version FROM client_daily_waste_logs LIMIT 1');
      await pool.query('SELECT custom_fields, custom_fields_version FROM client_statutory_documents LIMIT 1');
      await pool.query('SELECT user_id FROM user_client_scopes LIMIT 1');
      await pool.query('SELECT user_id FROM user_facility_scopes LIMIT 1');
      await pool.query('SELECT user_id FROM user_tab_permissions LIMIT 1');
      await pool.query('SELECT id FROM dynamic_field_values LIMIT 1');
      await pool.query('SELECT id FROM client_documentary_evidence LIMIT 1');
      await pool.query('SELECT stock_effect, operation_id FROM mrf_inventory_movements LIMIT 1');
      await pool.query('SELECT allocation_type FROM mrf_dispatch_allocations LIMIT 1');
      await pool.query('SELECT id FROM mrf_operations LIMIT 1');
      await pool.query('SELECT document_type, version FROM private_evidence_files LIMIT 1');
      await pool.query('SELECT id FROM auth_challenges LIMIT 1');
      await pool.query('SELECT id FROM notifications LIMIT 1');
      await pool.query('SELECT id FROM email_outbox LIMIT 1');
      await pool.query('SELECT id FROM alert_rules LIMIT 1');
      await pool.query('SELECT id FROM reminder_runs LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '011_remaining_workflows.sql');
    }
    try {
      const [columns] = await pool.query("SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND ((TABLE_NAME='mrf_operations' AND COLUMN_NAME='transaction_type') OR (TABLE_NAME='mrf_dispatch_allocations' AND COLUMN_NAME='allocation_type'))");
      const operationType = columns.find((column) => column.TABLE_NAME === 'mrf_operations' && column.COLUMN_NAME === 'transaction_type')?.COLUMN_TYPE || '';
      const allocationType = columns.find((column) => column.TABLE_NAME === 'mrf_dispatch_allocations' && column.COLUMN_NAME === 'allocation_type')?.COLUMN_TYPE || '';
      if (!operationType.includes('dispatch') || !allocationType.includes('correction')) {
        return res.status(503).json({ status: 'not_ready', code: 'MIGRATION_REQUIRED', requiredMigration: '012_mrf_dispatch_corrections.sql' });
      }
    } catch (error) {
      return readinessFailure(res, error, '012_mrf_dispatch_corrections.sql');
    }
    try {
      await pool.query('SELECT id FROM mrf_quality_assessments LIMIT 1');
      await pool.query('SELECT id FROM mrf_recycler_receipts LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '013_mrf_quality_and_recycler_receipts.sql');
    }
    try {
      await pool.query('SELECT id FROM pickup_location_tracking_sessions LIMIT 1');
      await pool.query('SELECT id FROM pickup_location_points LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '014_driver_live_location.sql');
    }
    try {
      await pool.query('SELECT id, status, result_json FROM statutory_document_ai_analyses LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '015_statutory_document_ai_analysis.sql');
    }
    try {
      await pool.query('SELECT t.capacity_kg,e.reference_code,b.label_code,s.stage FROM waste_bag_types t, waste_bag_events e, waste_bags b, waste_bag_stamps s WHERE 1=0');
    } catch (error) {
      return readinessFailure(res, error, '016_bag_custody.sql');
    }
    try {
      await pool.query('SELECT id,pickup_id,submission_json,allocations_json,storage_key FROM pickup_corrections LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '017_pickup_corrections.sql');
    }
    try {
      await pool.query('SELECT v.proof_file_id,v.pcb_number,v.reviewed_at,d.movement_id,d.authorization_id,d.proof_file_id,d.request_key FROM mrf_vendor_authorizations v, mrf_dispatch_evidence d WHERE 1=0');
    } catch (error) {
      return readinessFailure(res, error, '018_dispatch_evidence.sql');
    }
    try {
      await pool.query('SELECT id,document_id,attempt,status,pause_reminders,reviewer_id,sha256 FROM statutory_renewals LIMIT 1');
    } catch (error) {
      return readinessFailure(res, error, '019_statutory_renewals.sql');
    }
    res.json({ status: 'ready' });
  });

  // The SPA and its assets contain no account data. Only API requests
  // need to load or refresh a session in TiDB.
  app.use('/api', session({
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
  // Page reloads and CSRF reads should never exhaust the sign-in budget
  // for other people using the same office connection.
  const sessionReadLimiter = rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many session checks. Try again shortly.' } },
  });
  // A shared IP can exhaust the sign-in or verification budget. Drivers
  // still need to revoke mobile sessions and stop active location sharing.
  const logoutLimiter = rateLimit({
    windowMs:60_000, limit:30, skipSuccessfulRequests:true, standardHeaders:'draft-8', legacyHeaders:false,
    message: { error: { code:'RATE_LIMITED', message:'Too many failed sign-out requests. Try again shortly.' } },
  });
  app.use('/api/v1/auth', (req, res, next) => {
    if (req.method === 'POST' && /^\/(?:mobile\/)?logout\/?$/i.test(req.path)) return logoutLimiter(req,res,next);
    const limiter = ['GET', 'HEAD'].includes(req.method) ? sessionReadLimiter : authLimiter;
    return limiter(req, res, next);
  }, authRoutes);
  app.use('/api/v1/bags', bagRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  // The MRF router authorizes both admins and scoped supervisors. Mount
  // it before the admin-only catch-all so its scope checks can run.
  app.use('/api/v1/admin/mrf', adminMrfRoutes);
  app.use('/api/v1/admin/broadcast', adminBroadcastRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/admin/insights', adminInsightsRoutes);
  app.use('/api/v1/admin/staff-access', adminAccessRoutes);
  app.use('/api/v1/admin/compliance', adminComplianceRoutes);
  app.use('/api/v1/admin/documentary-evidence', documentaryEvidenceAdminRoutes);
  app.use('/api/v1/evidence-files', evidenceFileAccessRoutes);
  app.use('/api/v1/staff', staffRoutes);
  app.use('/api/v1/admin/documents', adminDocumentRoutes);
  app.use('/api/v1/document-files', documentFileRoutes);
  app.use('/api/v1/document-calendar', documentCalendarRoutes);
  app.use('/api/v1/document-renewals', renewalRoutes);
  app.use('/api/v1/admin/pickups', adminPickupRoutes);
  app.use('/api/v1/driver/pickups', driverPickupRoutes);
  app.use('/api/v1/location-ingest', driverLocationIngestRoutes);
  app.use('/api/v1/pickup-evidence', pickupEvidenceRoutes);
  app.use('/api/v1/admin/waste', adminWasteRoutes);
  app.use('/api/v1/clients', profileRoutes);
  app.use('/api/v1/clients', wasteDisclosureRoutes);
  app.use('/api/v1/clients', dailyWasteLogRoutes);
  app.use('/api/v1/clients', pickupRoutes);
  app.use('/api/v1/clients', statutoryDocumentRoutes);
  app.use('/api/v1/clients', documentaryEvidenceClientRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.', requestId: req.requestId } }));
  const frontendDist = resolve(fileURLToPath(new URL('../../frontend/dist', import.meta.url)));
  if (existsSync(frontendDist)) {
    // Only the isolated OCR worker needs WebAssembly. Keep the application
    // policy unchanged and limit language and script requests to our origin.
    app.get('/document-tools/worker.min.js', (_req,res,next) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
      next();
    });
    app.use(express.static(frontendDist, { index: false, maxAge: env.production ? '1h' : 0 }));
    // Express 5 uses a named wildcard. The braces make it include `/` as well as nested SPA routes.
    app.get('/{*splat}', (_req, res) => res.sendFile(resolve(frontendDist, 'index.html')));
  }
  app.use((error, req, res, _next) => {
    if (error instanceof BagError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    // Keep secrets, SQL and personal data out of application logs and responses.
    const diagnostic = { level: 'error', event: 'request_failed', requestId: req.requestId, code: error.code || 'INTERNAL_ERROR' };
    // INTERNAL_ERROR alone is too coarse to diagnose development failures such
    // as JSON decoding or unexpected row shapes. Add only route and stack
    // frames locally; never log SQL, parameters, request bodies, or raw messages.
    if (!env.production) {
      diagnostic.method = req.method;
      diagnostic.path = req.path;
      diagnostic.errorName = error?.name || 'Error';
      if (String(error?.code || '').startsWith('ER_') && typeof error?.stack === 'string') {
        diagnostic.stack = error.stack.split('\n').slice(1, 5).map((frame) => frame.trim()).join(' | ').slice(0, 800);
      }
      if (!error?.code && typeof error?.stack === 'string') {
        diagnostic.stack = error.stack.split('\n').slice(1, 5).map((frame) => frame.trim()).join(' | ').slice(0, 800);
      }
    }
    // In development, expose only the database's schema diagnostic for missing columns.
    // This helps keep schema drift actionable without logging queries, values, or credentials.
    if (!env.production && error.code === 'ER_BAD_FIELD_ERROR' && typeof error.sqlMessage === 'string') {
      diagnostic.databaseMessage = error.sqlMessage.slice(0, 240);
    }
    // The live-location admin read has no request parameters or user-supplied
    // SQL values. Keep TiDB's otherwise opaque 1105 diagnostic available in
    // local development so a failed tracking query can be corrected safely.
    if (!env.production && req.path === '/api/v1/admin/pickups/tracking' && error.code === 'ER_UNKNOWN_ERROR') {
      const databaseMessage = error.sqlMessage || error.message;
      if (typeof databaseMessage === 'string') diagnostic.databaseMessage = databaseMessage.slice(0, 240);
    }
    console.error(JSON.stringify(diagnostic));
    if (res.headersSent) return;
    if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR', 'ER_BAD_DB_ERROR'].includes(error.code)) {
      return res.status(503).json({ error: {
        code: 'DATABASE_SCHEMA_OUTDATED',
        message: 'The database is missing a required SWM Portal schema update. Check /ready and apply its required migration before retrying.',
        requestId: req.requestId,
      } });
    }
    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: {
      code: status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
      message: status === 500 ? 'The request could not be completed.' : error.message,
      requestId: req.requestId,
    } });
  });
  return app;
}
