import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { executeQuery, pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { detectPrivateDocument, savePrivateDocument, removePrivateDocument } from '../storage/private-documents.js';
import { loadDynamicFieldDefinitions, validateDynamicFieldValues } from '../services/dynamic-fields.js';
import { documentaryEvidenceSchema } from '../validators/documentary-evidence.js';

const clientRouter = Router();
clientRouter.use(requireUser, requireRole('client'));
const adminRouter = Router();
adminRouter.use(requireUser, requireRole('admin'));

const fileMetadataSchema = z.object({
  documentType: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,63}$/),
  originalName: z.string().trim().min(1).max(180),
}).strict();
const reviewSchema = z.object({ decision: z.enum(['approved', 'changes_requested']), remarks: z.string().trim().max(1000).default('') }).strict().superRefine((value, context) => {
  if (value.decision === 'changes_requested' && !value.remarks) context.addIssue({ code: 'custom', path: ['remarks'], message: 'Explain what needs to be changed.' });
});
const validDate = (value) => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value; };
function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function cleanFilename(name) {
  const final = String(name).replaceAll('\\', '/').split('/').at(-1).replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '_').trim();
  return final.slice(0, 180) || 'supporting-document';
}
function parseForm(body) {
  const parsed = documentaryEvidenceSchema.safeParse(body);
  return parsed.success ? { data: parsed.data } : { error: parsed.error.issues[0]?.message || 'Check the documentary evidence fields.' };
}
async function validateLinks(connection, userId, data) {
  const [[category]] = await connection.execute('SELECT id FROM waste_categories WHERE id=?', [data.categoryId]);
  if (!category) return 'Choose an existing waste category.';
  if (data.dailyWasteLogId) {
    const [[log]] = await connection.execute(
      `SELECT l.id,d.category_id FROM client_daily_waste_logs l JOIN client_waste_disclosures d ON d.id=l.disclosure_id
       WHERE l.id=? AND l.client_user_id=?`, [data.dailyWasteLogId, userId],
    );
    if (!log || Number(log.category_id) !== data.categoryId) return 'The measured daily log must belong to your organization and match the evidence category.';
  }
  if (data.pickupId) {
    const [[pickup]] = await connection.execute('SELECT id FROM pickups WHERE id=? AND client_user_id=?', [data.pickupId, userId]);
    if (!pickup) return 'The pickup reference must belong to your organization.';
  }
  if (data.pickupId && data.dailyWasteLogId) {
    const [[allocation]] = await connection.execute('SELECT id FROM pickup_log_allocations WHERE pickup_id=? AND daily_waste_log_id=? LIMIT 1', [data.pickupId, data.dailyWasteLogId]);
    if (!allocation) return 'The selected pickup is not allocated to the selected measured log.';
  }
  if (data.mrfMovementId) {
    const [[movement]] = await connection.execute(
      `SELECT m.id,m.pickup_id,m.category_id FROM mrf_inventory_movements m JOIN pickups p ON p.id=m.pickup_id
       WHERE m.id=? AND p.client_user_id=? AND m.movement_type='receipt'`, [data.mrfMovementId, userId],
    );
    if (!movement || Number(movement.category_id) !== data.categoryId) return 'Choose an MRF receipt linked to your organization and the same waste category.';
    if (data.pickupId && Number(movement.pickup_id) !== data.pickupId) return 'The selected MRF receipt and pickup must refer to the same collection.';
    if (data.dailyWasteLogId) {
      const [[allocation]] = await connection.execute('SELECT id FROM pickup_log_allocations WHERE pickup_id=? AND daily_waste_log_id=? LIMIT 1', [movement.pickup_id, data.dailyWasteLogId]);
      if (!allocation) return 'The MRF receipt is not linked to the selected measured log.';
    }
  }
  return null;
}

clientRouter.get('/me/documentary-evidence', async (req, res, next) => {
  try {
    const [[evidence], [categories], [logs], [pickups], [movements], [fields]] = await Promise.all([
      executeQuery(
        `SELECT e.id,e.evidence_date AS evidenceDate,e.category_id AS categoryId,c.name AS categoryName,e.quantity_kg AS quantityKg,
          e.daily_waste_log_id AS dailyWasteLogId,e.pickup_id AS pickupId,e.mrf_movement_id AS mrfMovementId,
          e.weighbridge_slip_number AS weighbridgeSlipNumber,e.recycler_name AS recyclerName,e.pcb_registration AS pcbRegistration,
          e.gst_invoice_number AS gstInvoiceNumber,e.eway_bill_number AS ewayBillNumber,e.custom_fields AS customFields,
          e.custom_fields_version AS customFieldsVersion,e.version,e.status,e.review_remarks AS reviewRemarks,e.created_at AS createdAt,
          COUNT(f.id) AS fileCount
         FROM client_documentary_evidence e JOIN waste_categories c ON c.id=e.category_id
         LEFT JOIN private_evidence_files f ON f.entity_type='client_documentary_evidence' AND f.entity_id=e.id
         WHERE e.client_user_id=? GROUP BY e.id,c.name ORDER BY e.evidence_date DESC,e.id DESC LIMIT 100`, [req.user.id],
      ),
      executeQuery('SELECT id,name FROM waste_categories WHERE enabled=1 ORDER BY name'),
      executeQuery(
        `SELECT l.id,l.measured_on AS measuredOn,l.measured_weight_kg AS measuredWeightKg,c.name AS categoryName,d.category_id AS categoryId
         FROM client_daily_waste_logs l JOIN client_waste_disclosures d ON d.id=l.disclosure_id JOIN waste_categories c ON c.id=d.category_id
         WHERE l.client_user_id=? ORDER BY l.measured_on DESC,l.id DESC LIMIT 100`, [req.user.id],
      ),
      executeQuery("SELECT id,status,desired_date AS desiredDate FROM pickups WHERE client_user_id=? AND status IN ('completed','supervisor_reviewed','exception') ORDER BY id DESC LIMIT 100", [req.user.id]),
      executeQuery(
        `SELECT m.id,m.pickup_id AS pickupId,m.category_id AS categoryId,c.name AS categoryName,m.quantity_kg AS quantityKg,m.created_at AS createdAt
         FROM mrf_inventory_movements m JOIN pickups p ON p.id=m.pickup_id JOIN waste_categories c ON c.id=m.category_id
         WHERE p.client_user_id=? AND m.movement_type='receipt' ORDER BY m.id DESC LIMIT 100`, [req.user.id],
      ),
      executeQuery("SELECT field_key,label,field_type,is_required,options,schema_version FROM dynamic_field_definitions WHERE form_key='form5' AND active=1 ORDER BY sort_order,id LIMIT 40"),
    ]);
    const ids = evidence.map((row) => Number(row.id));
    let files = [];
    if (ids.length) [files] = await executeQuery(
      `SELECT id,entity_id AS evidenceId,document_type AS documentType,original_name AS originalName,byte_size AS byteSize,version,created_at AS createdAt
       FROM private_evidence_files WHERE entity_type='client_documentary_evidence' AND owner_user_id=? AND entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
      [req.user.id, ...ids],
    );
    const fileMap = new Map();
    for (const file of files) {
      const key = Number(file.evidenceId);
      if (!fileMap.has(key)) fileMap.set(key, []);
      fileMap.get(key).push({ ...file, id: Number(file.id), evidenceId: key, byteSize: Number(file.byteSize), url: `/api/v1/evidence-files/${file.id}` });
    }
    res.json({ data: {
      evidence: evidence.map((row) => ({ ...row, id: Number(row.id), categoryId: Number(row.categoryId), quantityKg: String(row.quantityKg), version: Number(row.version), fileCount: Number(row.fileCount), customFields: typeof row.customFields === 'string' ? JSON.parse(row.customFields) : row.customFields || {}, files: fileMap.get(Number(row.id)) || [] })),
      categories: categories.map((row) => ({ ...row, id: Number(row.id) })),
      dailyLogs: logs.map((row) => ({ ...row, id: Number(row.id), categoryId: Number(row.categoryId), measuredWeightKg: String(row.measuredWeightKg) })),
      pickups: pickups.map((row) => ({ ...row, id: Number(row.id) })),
      mrfReceipts: movements.map((row) => ({ ...row, id: Number(row.id), pickupId: Number(row.pickupId), categoryId: Number(row.categoryId), quantityKg: String(row.quantityKg) })),
      fields: fields.map((row) => ({ ...row, isRequired: Boolean(row.is_required), schemaVersion: Number(row.schema_version), options: typeof row.options === 'string' ? JSON.parse(row.options) : row.options || [] })),
    } });
  } catch (error) { next(error); }
});

clientRouter.post('/me/documentary-evidence', requireCsrf, async (req, res, next) => {
  const parsed = parseForm(req.body);
  if (parsed.error) return res.status(422).json({ error: { code: 'INVALID_FORM5', message: parsed.error } });
  if (parsed.data.evidenceDate > todayInIndia()) return res.status(422).json({ error: { code: 'FUTURE_EVIDENCE_DATE', message: 'Evidence date cannot be in the future.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const linkError = await validateLinks(connection, req.user.id, parsed.data);
    if (linkError) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_REFERENCE', message: linkError } }); }
    const definitions = await loadDynamicFieldDefinitions(connection, 'form5');
    const custom = validateDynamicFieldValues(definitions, parsed.data.customFields, { requireRequired: false });
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    const [result] = await connection.execute(
      `INSERT INTO client_documentary_evidence
        (client_user_id,evidence_date,category_id,quantity_kg,daily_waste_log_id,pickup_id,mrf_movement_id,weighbridge_slip_number,recycler_name,pcb_registration,gst_invoice_number,eway_bill_number,custom_fields,custom_fields_version,status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'draft')`,
      [req.user.id, parsed.data.evidenceDate, parsed.data.categoryId, parsed.data.quantityKg, parsed.data.dailyWasteLogId || null, parsed.data.pickupId || null,
        parsed.data.mrfMovementId || null, parsed.data.weighbridgeSlipNumber || null, parsed.data.recyclerName, parsed.data.pcbRegistration || null,
        parsed.data.gstInvoiceNumber || null, parsed.data.ewayBillNumber || null, JSON.stringify(custom.values), custom.schemaVersion],
    );
    const evidenceId = Number(result.insertId);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'evidence.form5_draft_created', JSON.stringify({ evidenceId }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { id: evidenceId, status: 'draft' }, message: 'Form 5 draft created. Attach supporting files, then submit it for review.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'DUPLICATE_EVIDENCE_REFERENCE', message: 'That weighbridge slip or GST invoice number has already been used in your organization.' } });
    next(error);
  } finally { connection.release(); }
});

clientRouter.put('/me/documentary-evidence/:id', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = parseForm(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || parsed.error) return res.status(422).json({ error: { code: 'INVALID_FORM5', message: parsed.error || 'Choose a valid evidence record.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[existing]] = await connection.execute('SELECT id,status FROM client_documentary_evidence WHERE id=? AND client_user_id=? FOR UPDATE', [id, req.user.id]);
    if (!existing || !['draft','changes_requested'].includes(existing.status)) { await connection.rollback(); return res.status(409).json({ error: { code: 'FORM5_NOT_EDITABLE', message: 'Only a draft or returned evidence record can be edited.' } }); }
    if (parsed.data.evidenceDate > todayInIndia()) { await connection.rollback(); return res.status(422).json({ error: { code: 'FUTURE_EVIDENCE_DATE', message: 'Evidence date cannot be in the future.' } }); }
    const linkError = await validateLinks(connection, req.user.id, parsed.data);
    if (linkError) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_REFERENCE', message: linkError } }); }
    const definitions = await loadDynamicFieldDefinitions(connection, 'form5');
    const custom = validateDynamicFieldValues(definitions, parsed.data.customFields, { requireRequired: false });
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    await connection.execute(
      `UPDATE client_documentary_evidence SET evidence_date=?,category_id=?,quantity_kg=?,daily_waste_log_id=?,pickup_id=?,mrf_movement_id=?,weighbridge_slip_number=?,recycler_name=?,pcb_registration=?,gst_invoice_number=?,eway_bill_number=?,custom_fields=?,custom_fields_version=?,review_remarks=NULL WHERE id=?`,
      [parsed.data.evidenceDate, parsed.data.categoryId, parsed.data.quantityKg, parsed.data.dailyWasteLogId || null, parsed.data.pickupId || null, parsed.data.mrfMovementId || null,
        parsed.data.weighbridgeSlipNumber || null, parsed.data.recyclerName, parsed.data.pcbRegistration || null, parsed.data.gstInvoiceNumber || null, parsed.data.ewayBillNumber || null,
        JSON.stringify(custom.values), custom.schemaVersion, id],
    );
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'evidence.form5_updated', JSON.stringify({ evidenceId: id, fromStatus: existing.status }), req.requestId]);
    await connection.commit();
    res.json({ data: { id, status: existing.status }, message: 'Form 5 draft updated.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'DUPLICATE_EVIDENCE_REFERENCE', message: 'That weighbridge slip or GST invoice number has already been used in your organization.' } });
    next(error);
  } finally { connection.release(); }
});

clientRouter.post('/me/documentary-evidence/:id/attachments', requireCsrf,
  express.raw({ type: ['application/pdf','image/jpeg','image/png','image/webp'], limit: '10mb' }), async (req, res, next) => {
    const id = Number(req.params.id);
    let metadata;
    try { metadata = fileMetadataSchema.safeParse(JSON.parse(Buffer.from(req.get('x-document-metadata') || '', 'base64').toString('utf8'))); }
    catch { metadata = null; }
    if (!Number.isSafeInteger(id) || id < 1 || !metadata?.success) return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_FILE', message: 'Choose a valid evidence record and enter the document type and filename.' } });
    const declaredMime = req.get('content-type')?.split(';')[0].trim().toLowerCase();
    const detected = detectPrivateDocument(req.body, declaredMime);
    if (!detected) return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_FILE', message: 'Upload a valid PDF, JPEG, PNG or WebP file.' } });
    let storageKey;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[evidence]] = await connection.execute('SELECT id,status,version FROM client_documentary_evidence WHERE id=? AND client_user_id=? FOR UPDATE', [id, req.user.id]);
      if (!evidence || !['draft','changes_requested'].includes(evidence.status)) { await connection.rollback(); return res.status(409).json({ error: { code: 'FORM5_NOT_EDITABLE', message: 'Attachments can only be added to a draft or returned evidence record.' } }); }
      const definitions = await loadDynamicFieldDefinitions(connection, 'form5');
      const matched = metadata.data.documentType === 'weighbridge_slip' || metadata.data.documentType === 'supporting_document' || definitions.some((field) => field.field_type === 'file' && field.field_key === metadata.data.documentType);
      if (!matched) { await connection.rollback(); return res.status(422).json({ error: { code: 'UNKNOWN_DOCUMENT_TYPE', message: 'Choose a configured Form 5 file field or a weighbridge slip/supporting document.' } }); }
      storageKey = await savePrivateDocument(req.body, detected.ext);
      const sha256 = createHash('sha256').update(req.body).digest('hex');
      const [result] = await connection.execute(
        `INSERT INTO private_evidence_files (owner_user_id,entity_type,entity_id,storage_key,original_name,document_type,version,mime_type,byte_size,sha256,created_by)
         VALUES (?,'client_documentary_evidence',?,?,?,?,?,?,?, ?,?)`,
        [req.user.id, id, storageKey, cleanFilename(metadata.data.originalName), metadata.data.documentType, Number(evidence.version), detected.mime, req.body.length, sha256, req.user.id],
      );
      await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'evidence.form5_file_uploaded', JSON.stringify({ evidenceId: id, fileId: Number(result.insertId), documentType: metadata.data.documentType, version: Number(evidence.version), sha256 }), req.requestId]);
      await connection.commit();
      res.status(201).json({ data: { id: Number(result.insertId), documentType: metadata.data.documentType, version: Number(evidence.version) }, message: 'Private supporting file attached.' });
    } catch (error) {
      await connection.rollback();
      if (storageKey) await removePrivateDocument(storageKey);
      next(error);
    } finally { connection.release(); }
  });

clientRouter.post('/me/documentary-evidence/:id/submit', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_ID', message: 'Choose a valid evidence record.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[evidence]] = await connection.execute('SELECT id,status,version,custom_fields FROM client_documentary_evidence WHERE id=? AND client_user_id=? FOR UPDATE', [id, req.user.id]);
    if (!evidence || !['draft','changes_requested'].includes(evidence.status)) { await connection.rollback(); return res.status(409).json({ error: { code: 'FORM5_NOT_SUBMITTABLE', message: 'Only a draft or returned evidence record can be submitted.' } }); }
    const definitions = await loadDynamicFieldDefinitions(connection, 'form5');
    const customFields = typeof evidence.custom_fields === 'string' ? JSON.parse(evidence.custom_fields) : evidence.custom_fields || {};
    const custom = validateDynamicFieldValues(definitions, customFields);
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    for (const fileField of custom.requiredFiles.filter((field) => field.required)) {
      const [[file]] = await connection.execute("SELECT id FROM private_evidence_files WHERE entity_type='client_documentary_evidence' AND entity_id=? AND owner_user_id=? AND document_type=? LIMIT 1", [id, req.user.id, fileField.key]);
      if (!file) { await connection.rollback(); return res.status(422).json({ error: { code: 'REQUIRED_ATTACHMENT_MISSING', message: `Attach the required file “${fileField.key}” before submitting.` } }); }
    }
    const [[slipFile]] = await connection.execute("SELECT id FROM private_evidence_files WHERE entity_type='client_documentary_evidence' AND entity_id=? AND owner_user_id=? AND document_type='weighbridge_slip' LIMIT 1", [id, req.user.id]);
    if (!slipFile) { await connection.rollback(); return res.status(422).json({ error: { code: 'WEIGHBRIDGE_SLIP_REQUIRED', message: 'Attach the weighbridge slip before submitting Form 5.' } }); }
    const nextVersion = evidence.status === 'changes_requested' ? Number(evidence.version) + 1 : Number(evidence.version);
    await connection.execute("UPDATE client_documentary_evidence SET status='pending_review',version=?,review_remarks=NULL WHERE id=?", [nextVersion, id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'evidence.form5_submitted', JSON.stringify({ evidenceId: id, version: nextVersion }), req.requestId]);
    await connection.commit();
    res.status(202).json({ data: { id, version: nextVersion, status: 'pending_review' }, message: 'Form 5 evidence submitted for administrator review.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

adminRouter.get('/', async (req, res, next) => {
  const { status = 'all', q = '', clientId = '', dateFrom = '', dateTo = '', page = '1' } = req.query;
  if (!['all','draft','pending_review','approved','changes_requested'].includes(status)) return res.status(422).json({ error: { code: 'INVALID_FILTER', message: 'Choose a supported Form 5 status.' } });
  if ((dateFrom && !validDate(dateFrom)) || (dateTo && !validDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) return res.status(422).json({ error: { code: 'INVALID_DATE_RANGE', message: 'Enter a valid evidence date range.' } });
  if (clientId && (!/^\d+$/.test(String(clientId)) || Number(clientId) < 1 || !Number.isSafeInteger(Number(clientId)))) return res.status(422).json({ error: { code: 'INVALID_CLIENT', message: 'Choose a valid client.' } });
  const pageNo = /^\d+$/.test(String(page)) ? Math.min(100000, Math.max(1, Number(page))) : 1;
  const limit = 50;
  const offset = (pageNo - 1) * limit;
  const search = String(q).trim().slice(0, 120);
  const like = search ? `%${search}%` : null;
  const where = ["u.role='client'"];
  const params = [];
  if (status !== 'all') { where.push('e.status=?'); params.push(status); }
  if (clientId) { where.push('e.client_user_id=?'); params.push(Number(clientId)); }
  if (dateFrom) { where.push('e.evidence_date>=?'); params.push(dateFrom); }
  if (dateTo) { where.push('e.evidence_date<=?'); params.push(dateTo); }
  if (like) { where.push('(u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ? OR e.weighbridge_slip_number LIKE ? OR e.gst_invoice_number LIKE ? OR e.eway_bill_number LIKE ? OR e.recycler_name LIKE ? OR CAST(e.id AS CHAR) LIKE ?)'); params.push(...Array(8).fill(like)); }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  try {
    const [[rows], [countRows]] = await Promise.all([
      executeQuery(
        `SELECT e.id,e.client_user_id AS clientUserId,u.name AS clientName,u.email,e.evidence_date AS evidenceDate,e.category_id AS categoryId,c.name AS categoryName,e.quantity_kg AS quantityKg,e.daily_waste_log_id AS dailyWasteLogId,e.pickup_id AS pickupId,e.mrf_movement_id AS mrfMovementId,e.weighbridge_slip_number AS weighbridgeSlipNumber,e.recycler_name AS recyclerName,e.pcb_registration AS pcbRegistration,e.gst_invoice_number AS gstInvoiceNumber,e.eway_bill_number AS ewayBillNumber,e.custom_fields AS customFields,e.custom_fields_version AS customFieldsVersion,e.version,e.status,e.review_remarks AS reviewRemarks,e.created_at AS createdAt,e.reviewed_at AS reviewedAt,reviewer.name AS reviewerName,COUNT(DISTINCT f.id) AS fileCount
         FROM client_documentary_evidence e JOIN users u ON u.id=e.client_user_id JOIN waste_categories c ON c.id=e.category_id LEFT JOIN users reviewer ON reviewer.id=e.reviewer_user_id
         LEFT JOIN private_evidence_files f ON f.entity_type='client_documentary_evidence' AND f.entity_id=e.id ${whereSql}
         GROUP BY e.id,u.name,u.email,c.name,reviewer.name ORDER BY CASE e.status WHEN 'pending_review' THEN 0 WHEN 'changes_requested' THEN 1 ELSE 2 END,e.evidence_date DESC,e.id DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      executeQuery(`SELECT COUNT(*) AS total FROM client_documentary_evidence e JOIN users u ON u.id=e.client_user_id JOIN waste_categories c ON c.id=e.category_id ${whereSql}`, params),
    ]);
    const ids = rows.map((row) => Number(row.id));
    let files = [];
    if (ids.length) [files] = await executeQuery(`SELECT id,entity_id AS evidenceId,document_type AS documentType,original_name AS originalName,byte_size AS byteSize,version,created_at AS createdAt FROM private_evidence_files WHERE entity_type='client_documentary_evidence' AND entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
    const fileMap = new Map();
    for (const file of files) { const key = Number(file.evidenceId); if (!fileMap.has(key)) fileMap.set(key, []); fileMap.get(key).push({ ...file, id: Number(file.id), evidenceId: key, byteSize: Number(file.byteSize), url: `/api/v1/evidence-files/${file.id}` }); }
    res.json({ data: { records: rows.map((row) => ({ ...row, id: Number(row.id), clientUserId: Number(row.clientUserId), categoryId: Number(row.categoryId), quantityKg: String(row.quantityKg), version: Number(row.version), customFieldsVersion: Number(row.customFieldsVersion), fileCount: Number(row.fileCount), customFields: typeof row.customFields === 'string' ? JSON.parse(row.customFields) : row.customFields || {}, files: fileMap.get(Number(row.id)) || [] })), pagination: { page: pageNo, limit, total: Number(countRows[0]?.total || 0) } } });
  } catch (error) { next(error); }
});

adminRouter.patch('/:id/review', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = reviewSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) return res.status(422).json({ error: { code: 'INVALID_FORM5_REVIEW', message: parsed.success ? 'Choose a valid evidence record.' : parsed.error.issues[0]?.message || 'Check the review decision.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[record]] = await connection.execute('SELECT id,client_user_id,status,version FROM client_documentary_evidence WHERE id=? FOR UPDATE', [id]);
    if (!record || record.status !== 'pending_review') { await connection.rollback(); return res.status(404).json({ error: { code: 'FORM5_NOT_PENDING', message: 'This Form 5 record is not awaiting review.' } }); }
    if (parsed.data.decision === 'approved') {
      const [[slip]] = await connection.execute("SELECT id FROM private_evidence_files WHERE entity_type='client_documentary_evidence' AND entity_id=? AND document_type='weighbridge_slip' LIMIT 1", [id]);
      if (!slip) { await connection.rollback(); return res.status(409).json({ error: { code: 'FORM5_INCOMPLETE', message: 'The required weighbridge slip is missing; request changes instead of approving.' } }); }
    }
    await connection.execute('UPDATE client_documentary_evidence SET status=?,review_remarks=?,reviewer_user_id=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?', [parsed.data.decision, parsed.data.remarks || null, req.user.id, id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, record.client_user_id, `evidence.form5_${parsed.data.decision}`, JSON.stringify({ evidenceId: id, version: Number(record.version), remarks: parsed.data.remarks || null }), req.requestId]);
    const [userRows] = await connection.execute('SELECT role FROM users WHERE id=?', [record.client_user_id]);
    if (userRows[0]?.role === 'client') await connection.execute(
      `INSERT INTO notifications (user_id,event_key,severity,title,message,href) VALUES (?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE event_key=VALUES(event_key)`,
      [record.client_user_id, `form5-review:${id}:${req.requestId}`, parsed.data.decision === 'approved' ? 'success' : 'warning', parsed.data.decision === 'approved' ? 'Form 5 evidence approved' : 'Form 5 changes requested', parsed.data.decision === 'approved' ? 'Your documentary evidence has been approved.' : `Please update the Form 5 record: ${parsed.data.remarks}`, '/client/evidence'],
    );
    await connection.commit();
    res.json({ data: { id, status: parsed.data.decision }, message: parsed.data.decision === 'approved' ? 'Form 5 evidence approved.' : 'Form 5 returned with requested changes.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

adminRouter.post('/export.csv', requireCsrf, async (req, res, next) => {
  const status = String(req.body?.status || 'all');
  const q = String(req.body?.q || '').trim().slice(0, 120);
  if (!['all','draft','pending_review','approved','changes_requested'].includes(status)) return res.status(422).json({ error: { code: 'INVALID_FILTER', message: 'Choose a supported Form 5 status.' } });
  const like = q ? `%${q}%` : null;
  const params = [];
  const where = [];
  if (status !== 'all') { where.push('e.status=?'); params.push(status); }
  if (like) { where.push('(u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ? OR e.weighbridge_slip_number LIKE ? OR e.gst_invoice_number LIKE ? OR e.eway_bill_number LIKE ? OR e.recycler_name LIKE ? OR CAST(e.id AS CHAR) LIKE ?)'); params.push(...Array(8).fill(like)); }
  try {
    const [rows] = await executeQuery(
      `SELECT e.id,u.name AS client_name,u.email,e.evidence_date,c.name AS category_name,e.quantity_kg,e.weighbridge_slip_number,e.recycler_name,e.pcb_registration,e.gst_invoice_number,e.eway_bill_number,e.status,e.review_remarks,e.version,e.created_at
       FROM client_documentary_evidence e JOIN users u ON u.id=e.client_user_id JOIN waste_categories c ON c.id=e.category_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY e.evidence_date DESC,e.id DESC LIMIT 2000`, params,
    );
    const safe = (value) => { let text = value == null ? '' : String(value); if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"','""')}"`; };
    const lines = [['ID','Client','Email','Evidence date','Category','Quantity kg','Weighbridge slip','Recycler','PCB registration','GST invoice','E-way bill','Status','Review remarks','Version','Created at'], ...rows.map((row) => Object.values(row))].map((row) => row.map(safe).join(','));
    await executeQuery('INSERT INTO audit_events (actor_user_id,event_type,details,request_id) VALUES (?,?,?,?)', [req.user.id, 'evidence.form5_csv_exported', JSON.stringify({ rowCount: rows.length, status, searched: Boolean(q) }), req.requestId]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="form5-evidence.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) { next(error); }
});

export { clientRouter as documentaryEvidenceClientRoutes, adminRouter as documentaryEvidenceAdminRoutes };
