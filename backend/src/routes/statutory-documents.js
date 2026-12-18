import { Router } from 'express';
import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { detectPrivateDocument, removePrivateDocument, savePrivateDocument } from '../storage/private-documents.js';
import { validPickupImage } from '../services/pickup-photo.js';
import { loadDynamicFieldDefinitions, validateDynamicFieldValues } from '../services/dynamic-fields.js';

const router = Router();
const dateValue = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}).nullable();
const metadataSchema = z.object({
  documentType: z.string().trim().min(2).max(100),
  documentName: z.string().trim().min(2).max(180),
  validFrom: dateValue,
  validUntil: dateValue,
  renewalApplied: z.boolean().default(false),
  customFields: z.record(z.string(), z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()])).default({}),
}).strict().superRefine((value, context) => {
  if (value.validFrom && value.validUntil && value.validFrom > value.validUntil) context.addIssue({ code: 'custom', path: ['validUntil'], message: 'Expiry date must be on or after the valid-from date.' });
});

router.use(requireUser, requireRole('client'));

router.get('/me/statutory-documents', async (req, res, next) => {
  try {
    const [[rows], [fields]] = await Promise.all([pool.execute(
      `SELECT id, document_type, document_name, valid_from, valid_until, renewal_applied, mime_type, byte_size, version, status, review_remarks, created_at, reviewed_at, custom_fields, custom_fields_version
       FROM client_statutory_documents WHERE client_user_id=? ORDER BY document_type, version DESC LIMIT 200`, [req.user.id],
    ), pool.execute("SELECT field_key,label,field_type,is_required,options,schema_version FROM dynamic_field_definitions WHERE form_key='form4' AND active=1 ORDER BY sort_order,id LIMIT 40")]);
    res.json({ data: { fields: fields.map((field) => ({ ...field, isRequired: Boolean(field.is_required), schemaVersion: Number(field.schema_version), options: typeof field.options === 'string' ? JSON.parse(field.options) : field.options || [] })), documents: rows.map((row) => ({ ...row, id: Number(row.id), version: Number(row.version), renewalApplied: Boolean(row.renewal_applied), byteSize: Number(row.byte_size), customFields: typeof row.custom_fields === 'string' ? JSON.parse(row.custom_fields) : row.custom_fields || {} })) } });
  } catch (error) { next(error); }
});

router.post('/me/statutory-documents', requireCsrf, express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], limit: '10mb' }), async (req, res, next) => {
  let metadata;
  try {
    const encoded = req.get('x-document-metadata') || '';
    metadata = metadataSchema.safeParse(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')));
  } catch { metadata = null; }
  if (!metadata?.success) return res.status(422).json({ error: { code: 'INVALID_DOCUMENT_METADATA', message: metadata?.error?.issues[0]?.message || 'Enter the document name, type and validity dates.' } });
  const detected = detectPrivateDocument(req.body, req.get('content-type')?.split(';')[0].trim().toLowerCase());
  if (!detected || (detected.mime === 'application/pdf' ? !req.body.subarray(-2048).includes(Buffer.from('%%EOF')) : !await validPickupImage(req.body,detected.mime))) return res.status(422).json({ error: { code: 'INVALID_DOCUMENT_FILE', message: 'Upload a valid PDF, JPEG, PNG or WebP file.' } });
  if (req.body.length > 10 * 1024 * 1024) return res.status(413).json({ error: { code: 'DOCUMENT_TOO_LARGE', message: 'The document must be 10 MB or smaller.' } });
  let storageKey, committing=false;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const definitions = await loadDynamicFieldDefinitions(connection, 'form4');
    const custom = validateDynamicFieldValues(definitions, metadata.data.customFields || {});
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [req.user.id]);
    const [[pending]] = await connection.execute("SELECT id FROM client_statutory_documents WHERE client_user_id=? AND document_type=? AND status='pending_review' LIMIT 1 FOR UPDATE", [req.user.id, metadata.data.documentType]);
    if (pending) { await connection.rollback(); return res.status(409).json({ error: { code: 'DOCUMENT_REVIEW_PENDING', message: 'A version of this document type is already awaiting review.' } }); }
    const [[versionRow]] = await connection.execute('SELECT COALESCE(MAX(version),0)+1 AS next_version FROM client_statutory_documents WHERE client_user_id=? AND document_type=?', [req.user.id, metadata.data.documentType]);
    storageKey = await savePrivateDocument(req.body, detected.ext);
    const sha256 = createHash('sha256').update(req.body).digest('hex');
    const [result] = await connection.execute(
      `INSERT INTO client_statutory_documents (client_user_id, document_type, document_name, valid_from, valid_until, renewal_applied, storage_key, mime_type, byte_size, sha256, version, custom_fields, custom_fields_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, metadata.data.documentType, metadata.data.documentName, metadata.data.validFrom, metadata.data.validUntil, metadata.data.renewalApplied ? 1 : 0, storageKey, detected.mime, req.body.length, sha256, Number(versionRow.next_version), JSON.stringify(custom.values), custom.schemaVersion],
    );
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, req.user.id, 'document.statutory_uploaded', JSON.stringify({ documentId: Number(result.insertId), documentType: metadata.data.documentType, version: Number(versionRow.next_version), sha256 }), req.requestId]);
    committing=true;
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId), version: Number(versionRow.next_version), status: 'pending_review' }, message: 'Statutory document submitted for administrator review.' });
  } catch (error) {
    await connection.rollback();
    if (storageKey && !committing) await removePrivateDocument(storageKey);
    next(error);
  } finally { connection.release(); }
});

export default router;
