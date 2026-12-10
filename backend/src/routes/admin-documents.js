import { Router } from 'express';
import { z } from 'zod';
import { executeQuery, pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';

const router = Router();
router.use(requireUser, requireRole('admin'));

router.get('/', async (req, res, next) => {
  const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const filters = { pending: ["d.status='pending_review'", []], approved: ["d.status='approved'", []], changes_requested: ["d.status='changes_requested'", []], expired: ['d.valid_until < ?', [todayIst]], expiring: ['d.valid_until BETWEEN ? AND DATE_ADD(?, INTERVAL 90 DAY)', [todayIst, todayIst]] };
  const filter = req.query.status && req.query.status !== 'all' && Object.hasOwn(filters, req.query.status) ? filters[req.query.status] : null;
  if (req.query.status && req.query.status !== 'all' && !filter) return res.status(422).json({ error: { code: 'INVALID_FILTER', message: 'Choose a supported document status filter.' } });
  try {
    const whereSql = filter ? `WHERE ${filter[0]}` : '';
    const [rows] = await executeQuery(
      `SELECT d.id, d.client_user_id, d.document_type, d.document_name, d.valid_from, d.valid_until, d.renewal_applied, d.mime_type, d.byte_size, d.version, d.status, d.review_remarks, d.created_at, d.reviewed_at, d.custom_fields, d.custom_fields_version, reviewer.name AS reviewer_name, u.name AS client_name, u.email
       FROM client_statutory_documents d JOIN users u ON u.id=d.client_user_id LEFT JOIN users reviewer ON reviewer.id=d.reviewer_user_id ${whereSql}
       ORDER BY CASE WHEN d.status='pending_review' THEN 0 ELSE 1 END, d.valid_until IS NULL, d.valid_until ASC, d.created_at DESC LIMIT 200`, filter?.[1] || [],
    );
    res.json({ data: { documents: rows.map((row) => ({ ...row, id: Number(row.id), clientUserId: Number(row.client_user_id), version: Number(row.version), byteSize: Number(row.byte_size), renewalApplied: Boolean(row.renewal_applied), customFields: typeof row.custom_fields === 'string' ? JSON.parse(row.custom_fields) : row.custom_fields || {}, customFieldsVersion: Number(row.custom_fields_version || 1) })) } });
  } catch (error) { next(error); }
});

router.patch('/:id/review', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = z.object({ decision: z.enum(['approved', 'changes_requested']), remarks: z.string().trim().max(1000).default('') }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success || (parsed.data.decision === 'changes_requested' && !parsed.data.remarks)) return res.status(422).json({ error: { code: 'INVALID_DOCUMENT_REVIEW', message: 'Choose approve or request changes. A change request needs an explanation.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[document]] = await connection.execute('SELECT id, client_user_id, document_type, version, status FROM client_statutory_documents WHERE id=? FOR UPDATE', [id]);
    if (!document || document.status !== 'pending_review') { await connection.rollback(); return res.status(404).json({ error: { code: 'DOCUMENT_NOT_PENDING', message: 'This document is not awaiting review.' } }); }
    const decision = parsed.data.decision;
    await connection.execute('UPDATE client_statutory_documents SET status=?, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [decision, parsed.data.remarks || null, req.user.id, id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, document.client_user_id, `document.statutory_${decision}`, JSON.stringify({ documentId: id, documentType: document.document_type, version: Number(document.version), remarks: parsed.data.remarks || null }), req.requestId]);
    await connection.commit();
    res.json({ data: { id, status: decision }, message: decision === 'approved' ? 'Statutory document approved.' : 'Document returned with requested changes.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
