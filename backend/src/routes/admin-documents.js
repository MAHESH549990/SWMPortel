import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { dateInTimeZone, dateOnly } from '../services/compliance-utils.js';
import { executeQuery, pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { checkedFile, unreadablePage } from './document-readings.js';
import { analyzeStatutoryDocument } from '../services/document-ai.js';
import { detectPrivateDocument } from '../storage/private-documents.js';

const router = Router();
router.use(requireUser, requireRole('admin'));
const aiAnalysisLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });

async function recordAiAttempt({ req, document, result = null, failureCode = null }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [insert] = await connection.execute(
      `INSERT INTO statutory_document_ai_analyses (document_id, provider, model, status, result_json, failure_code, created_by, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [Number(document.id), 'openai', env.aiAnalysis.model, result ? 'completed' : 'failed', result ? JSON.stringify(result) : null, failureCode, req.user.id, req.requestId],
    );
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, document.client_user_id, result ? 'document.ai_analysis_completed' : 'document.ai_analysis_failed', JSON.stringify({ documentId: Number(document.id), analysisId: Number(insert.insertId), provider: 'openai', model: env.aiAnalysis.model, failureCode }), req.requestId],
    );
    await connection.commit();
    return Number(insert.insertId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

router.get('/', async (req, res, next) => {
  const todayIst = dateInTimeZone();
  const current = `d.status='approved' AND NOT EXISTS (
    SELECT 1 FROM client_statutory_documents newer WHERE newer.client_user_id=d.client_user_id
      AND newer.document_type=d.document_type AND newer.status='approved' AND newer.version>d.version)`;
  const filters = { pending: ["d.status='pending_review'", []], approved: ["d.status='approved'", []], changes_requested: ["d.status='changes_requested'", []], expired: [current + ' AND d.valid_until < ?', [todayIst]], expiring: [current + ' AND d.valid_until BETWEEN ? AND DATE_ADD(?, INTERVAL 90 DAY)', [todayIst, todayIst]] };
  const filter = req.query.status && req.query.status !== 'all' && Object.hasOwn(filters, req.query.status) ? filters[req.query.status] : null;
  if (req.query.status && req.query.status !== 'all' && !filter) return res.status(422).json({ error: { code: 'INVALID_FILTER', message: 'Choose a supported document status filter.' } });
  try {
    const whereSql = filter ? `WHERE ${filter[0]}` : '';
    const [rows] = await executeQuery(
      `SELECT d.id, d.client_user_id, d.document_type, d.document_name, d.valid_from, d.valid_until, d.renewal_applied, d.mime_type, d.byte_size, d.version, d.status, d.review_remarks, d.created_at, d.reviewed_at, d.custom_fields, d.custom_fields_version, reviewer.name AS reviewer_name, u.name AS client_name, u.email,
              ai.analysis_id, ai.ai_provider, ai.ai_model, ai.ai_status, ai.ai_result_json, ai.ai_failure_code, ai.ai_created_at
       FROM client_statutory_documents d JOIN users u ON u.id=d.client_user_id LEFT JOIN users reviewer ON reviewer.id=d.reviewer_user_id
       LEFT JOIN (
         SELECT latest.document_id, latest_analysis.id AS analysis_id, latest_analysis.provider AS ai_provider, latest_analysis.model AS ai_model,
                latest_analysis.status AS ai_status, latest_analysis.result_json AS ai_result_json, latest_analysis.failure_code AS ai_failure_code, latest_analysis.created_at AS ai_created_at
         FROM (SELECT document_id, MAX(id) AS latest_id FROM statutory_document_ai_analyses GROUP BY document_id) latest
         JOIN statutory_document_ai_analyses latest_analysis ON latest_analysis.id=latest.latest_id
       ) ai ON ai.document_id=d.id ${whereSql}
       ORDER BY CASE WHEN d.status='pending_review' THEN 0 ELSE 1 END, d.valid_until IS NULL, d.valid_until ASC, d.created_at DESC LIMIT 200`, filter?.[1] || [],
    );
    res.json({ data: { aiAnalysis: { enabled: env.aiAnalysis.enabled, provider: env.aiAnalysis.enabled ? 'OpenAI' : null }, documents: rows.map((row) => {
      const { analysis_id, ai_provider, ai_model, ai_status, ai_result_json, ai_failure_code, ai_created_at, ...documentRow } = row;
      return { ...documentRow, id: Number(row.id), clientUserId: Number(row.client_user_id), version: Number(row.version), byteSize: Number(row.byte_size), renewalApplied: Boolean(row.renewal_applied), customFields: typeof row.custom_fields === 'string' ? JSON.parse(row.custom_fields) : row.custom_fields || {}, customFieldsVersion: Number(row.custom_fields_version || 1), latestAiAnalysis: row.analysis_id ? { id: Number(row.analysis_id), provider: row.ai_provider, model: row.ai_model, status: row.ai_status, result: typeof row.ai_result_json === 'string' ? JSON.parse(row.ai_result_json) : row.ai_result_json, failureCode: row.ai_failure_code, createdAt: row.ai_created_at } : null };
    }) } });
  } catch (error) { next(error); }
});


// Read-only calendar: retain the last approved expiry even while a renewal
// awaits review. A submitted renewal never silently extends validity.
router.get('/calendar', async (req, res, next) => {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const d = new Date(value + 'T00:00:00Z');
    return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === value;
  });
  const parsed = z.object({ from: date, to: date, page: z.coerce.number().int().min(1).max(10000).default(1) }).strict().safeParse(req.query);
  if (!parsed.success || parsed.data.from > parsed.data.to || (Date.parse(parsed.data.to) - Date.parse(parsed.data.from)) / 86400000 > 366) {
    return res.status(422).json({ error: { code: 'INVALID_CALENDAR_RANGE', message: 'Choose a valid date range of at most 366 days.' } });
  }
  const { from, to, page } = parsed.data;
  const today = dateInTimeZone();
  try {
    const [rows] = await executeQuery(
      `SELECT latest.id AS latest_id, latest.client_user_id, u.name AS client_name,
              latest.document_type, latest.status AS latest_status, latest.renewal_applied,
              approved.id AS approved_id, DATE_FORMAT(approved.valid_until,'%Y-%m-%d') AS approved_expiry,
              DATE_FORMAT(latest.valid_until,'%Y-%m-%d') AS submitted_expiry
       FROM (
         SELECT client_user_id,document_type,MAX(version) AS latest_version,
           MAX(CASE WHEN status='approved' THEN version END) AS approved_version
         FROM client_statutory_documents
         GROUP BY client_user_id,document_type
       ) versions
       JOIN client_statutory_documents latest ON latest.client_user_id=versions.client_user_id
         AND latest.document_type=versions.document_type AND latest.version=versions.latest_version
       JOIN users u ON u.id=latest.client_user_id
       LEFT JOIN client_statutory_documents approved ON approved.client_user_id=versions.client_user_id
         AND approved.document_type=versions.document_type AND approved.version=versions.approved_version
       WHERE approved.valid_until BETWEEN ? AND ? OR latest.status='pending_review' OR latest.renewal_applied=1
       ORDER BY approved.valid_until IS NULL, approved.valid_until, latest.id
       LIMIT 101 OFFSET ${(page-1)*100}`, [from, to]);
    res.json({ data: { from, to, today, page, hasMore: rows.length > 100, documents: rows.slice(0, 100).map(row => ({
      ...row, renewalApplied: Boolean(row.renewal_applied),
      validity: !row.approved_id ? 'unverified' : !row.approved_expiry ? 'no_expiry_recorded' : row.approved_expiry < today ? 'expired' : 'current',
    })) } });
  } catch (error) { next(error); }
});

router.post('/:id/ai-analysis', aiAnalysisLimiter, requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = z.object({ confirmExternalProcessing: z.literal(true) }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: { code: 'DOCUMENT_NOT_FOUND', message: 'Document was not found.' } });
  if (!parsed.success) return res.status(422).json({ error: { code: 'EXTERNAL_PROCESSING_CONFIRMATION_REQUIRED', message: 'Confirm that this private document may be sent to the configured AI provider for advisory analysis.' } });
  if (!env.aiAnalysis.enabled || env.aiAnalysis.provider !== 'openai') return res.status(503).json({ error: { code: 'AI_ANALYSIS_DISABLED', message: 'AI document analysis is not enabled for this workspace.' } });

  try {
    const [[document]] = await pool.execute(
      `SELECT id, client_user_id, document_type, valid_from, valid_until, storage_key, mime_type, byte_size, sha256, status
       FROM client_statutory_documents WHERE id=? LIMIT 1`, [id],
    );
    if (!document) return res.status(404).json({ error: { code: 'DOCUMENT_NOT_FOUND', message: 'Document was not found.' } });
    if (document.status !== 'pending_review') return res.status(409).json({ error: { code: 'DOCUMENT_NOT_PENDING', message: 'Only documents awaiting human review can be analyzed.' } });
    if (Number(document.byte_size) > 10 * 1024 * 1024) return res.status(422).json({ error: { code: 'AI_DOCUMENT_SIZE_INVALID', message: 'The stored document exceeds the analysis limit.' } });

    const buffer = await checkedFile(document);
    if (!buffer) return res.status(409).json({ error: { code: 'SOURCE_UNAVAILABLE', message: 'The original file could not be verified. No file was sent for analysis.' } });
    if (!detectPrivateDocument(buffer, document.mime_type)) return res.status(422).json({ error: { code: 'AI_DOCUMENT_TYPE_UNSUPPORTED', message: 'The stored file does not match a supported document type.' } });
    let result;
    try {
      result = await analyzeStatutoryDocument({
        buffer,
        mimeType: document.mime_type,
        documentType: document.document_type,
        validFrom: dateOnly(document.valid_from),
        validUntil: dateOnly(document.valid_until),
        apiKey: env.aiAnalysis.apiKey,
        model: env.aiAnalysis.model,
      });
    } catch (providerError) {
      const code = String(providerError.code || 'AI_PROVIDER_UNAVAILABLE').slice(0, 80);
      await recordAiAttempt({ req, document, failureCode: code });
      return res.status(providerError.status || 502).json({ error: { code, message: providerError.message || 'Document analysis could not be completed.' } });
    }
    const analysisId = await recordAiAttempt({ req, document, result });
    return res.json({ data: { id: analysisId, documentId: id, provider: 'openai', model: env.aiAnalysis.model, status: 'completed', result, createdAt: new Date().toISOString(), humanDecisionRequired: true }, message: 'Advisory analysis saved. Verify the source document before deciding.' });
  } catch (error) { next(error); }
});

router.patch('/:id/review', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = z.object({ decision: z.enum(['approved', 'changes_requested']), datesChecked: z.boolean().optional(), remarks: z.string().trim().max(1000).default('') }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success || (parsed.data.decision === 'changes_requested' && !parsed.data.remarks)) return res.status(422).json({ error: { code: 'INVALID_DOCUMENT_REVIEW', message: 'Choose approve or request changes. A change request needs an explanation.' } });
  if (parsed.data.decision==='approved' && !parsed.data.datesChecked) {
    return res.status(422).json({error:{code:'CONFIRM_DOCUMENT_DATES',message:'Check the validity dates against the original before approval.'}});
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[document]] = await connection.execute('SELECT id, client_user_id, document_type, version, status, storage_key, sha256, byte_size FROM client_statutory_documents WHERE id=? FOR UPDATE', [id]);
    if (!document || document.status !== 'pending_review') { await connection.rollback(); return res.status(404).json({ error: { code: 'DOCUMENT_NOT_PENDING', message: 'This document is not awaiting review.' } }); }
    const decision = parsed.data.decision;
    if (decision==='approved') {
      const blockedPage=await unreadablePage(connection,id);
      if (blockedPage || !await checkedFile(document)) {
        await connection.rollback();
        return res.status(409).json({error:{code:'DOCUMENT_NEEDS_REVIEW',message:blockedPage
          ? 'Check page '+blockedPage+' manually or request a clearer copy.'
          : 'The source file could not be verified. Check storage before approval.'}});
      }
    }
    await connection.execute('UPDATE client_statutory_documents SET status=?, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [decision, parsed.data.remarks || null, req.user.id, id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, document.client_user_id, `document.statutory_${decision}`, JSON.stringify({ documentId: id, documentType: document.document_type, version: Number(document.version), datesChecked: decision==='approved', remarks: parsed.data.remarks || null }), req.requestId]);
    await connection.commit();
    res.json({ data: { id, status: decision }, message: decision === 'approved' ? 'Statutory document approved.' : 'Document returned with requested changes.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
