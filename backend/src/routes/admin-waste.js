import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';

const router = Router();
router.use(requireUser, requireRole('admin'));

const categorySchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,63}$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
}).strict();
const categoryPatchSchema = z.object({ enabled: z.boolean() }).strict();
const fieldSchema = z.object({
  formKey: z.enum(['form1','form2','form3','form4','form5']).default('form2'),
  fieldKey: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,63}$/),
  label: z.string().trim().min(2).max(120),
  fieldType: z.enum(['text','number','date','select','textarea','file']),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(100)).max(40).default([]),
}).strict().superRefine((field, context) => {
  if (field.fieldType === 'file' && field.formKey !== 'form5') context.addIssue({ code: 'custom', path: ['fieldType'], message: 'Private file fields are currently supported only by Form 5.' });
  if (field.fieldType === 'select' && field.options.length < 2) context.addIssue({ code: 'custom', path: ['options'], message: 'A select field needs at least two options.' });
  if (field.fieldType !== 'select' && field.options.length) context.addIssue({ code: 'custom', path: ['options'], message: 'Options are only valid for select fields.' });
  if (new Set(field.options).size !== field.options.length) context.addIssue({ code: 'custom', path: ['options'], message: 'Select options must be unique.' });
});
const reviewSchema = z.object({ decision: z.enum(['approved','rejected']), remarks: z.string().trim().max(1000).default('') }).strict();

router.get('/settings', async (_req, res, next) => {
  const formKey = _req.query.formKey || 'form2';
  if (!['form1','form2','form3','form4','form5'].includes(formKey)) return res.status(422).json({ error: { code: 'INVALID_FORM_KEY', message: 'Choose a supported form.' } });
  try {
    const [[categories], [fields]] = await Promise.all([
      pool.execute('SELECT id, category_code, name, description, enabled, created_at FROM waste_categories ORDER BY name'),
      pool.execute('SELECT id, field_key, schema_version, label, field_type, is_required, options, sort_order, active, created_at FROM dynamic_field_definitions WHERE form_key=? ORDER BY active DESC, sort_order, id', [formKey]),
    ]);
    res.json({ data: {
      categories: categories.map((row) => ({ ...row, id: Number(row.id), enabled: Boolean(row.enabled) })),
      fields: fields.map((row) => ({ ...row, id: Number(row.id), schemaVersion: Number(row.schema_version), isRequired: Boolean(row.is_required), active: Boolean(row.active), options: typeof row.options === 'string' ? JSON.parse(row.options) : row.options || [] })), formKey,
    } });
  } catch (error) { next(error); }
});

router.post('/categories', requireCsrf, async (req, res, next) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a unique category code, name, and description.' } });
  try {
    const [result] = await pool.execute('INSERT INTO waste_categories (category_code, name, description) VALUES (?, ?, ?)', [parsed.data.code, parsed.data.name, parsed.data.description || null]);
    await pool.execute('INSERT INTO audit_events (actor_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?)', [req.user.id, 'waste.category_created', JSON.stringify({ code: parsed.data.code, name: parsed.data.name }), req.requestId]);
    res.status(201).json({ data: { id: Number(result.insertId) }, message: 'Waste category added.' });
  } catch (error) { if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'CATEGORY_EXISTS', message: 'That category code or name is already in use.' } }); next(error); }
});

router.patch('/categories/:id', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = categoryPatchSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid category status.' } });
  try {
    const [result] = await pool.execute('UPDATE waste_categories SET enabled=? WHERE id=?', [parsed.data.enabled ? 1 : 0, id]);
    if (!result.affectedRows) return res.status(404).json({ error: { code: 'CATEGORY_NOT_FOUND', message: 'Waste category not found.' } });
    await pool.execute('INSERT INTO audit_events (actor_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?)', [req.user.id, parsed.data.enabled ? 'waste.category_enabled' : 'waste.category_archived', JSON.stringify({ categoryId: id }), req.requestId]);
    res.json({ data: { id, enabled: parsed.data.enabled }, message: parsed.data.enabled ? 'Waste category enabled.' : 'Waste category archived.' });
  } catch (error) { next(error); }
});

router.post('/fields', requireCsrf, async (req, res, next) => {
  const parsed = fieldSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Check the custom field settings.' } });
  const { formKey, fieldKey, label, fieldType, required, options } = parsed.data;
  try {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[active]] = await connection.execute('SELECT id FROM dynamic_field_definitions WHERE form_key=? AND field_key=? AND active=1 FOR UPDATE', [formKey, fieldKey]);
      if (active) { await connection.rollback(); return res.status(409).json({ error: { code: 'FIELD_ALREADY_ACTIVE', message: 'That custom field key is already active. Archive it before creating a new version.' } }); }
      const [[version]] = await connection.execute('SELECT COALESCE(MAX(schema_version),0)+1 AS next_version FROM dynamic_field_definitions WHERE form_key=? AND field_key=?', [formKey, fieldKey]);
      const [result] = await connection.execute(
        'INSERT INTO dynamic_field_definitions (form_key, field_key, schema_version, label, field_type, is_required, options, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [formKey, fieldKey, Number(version.next_version), label, fieldType, required ? 1 : 0, options.length ? JSON.stringify(options) : null, req.user.id],
      );
      await connection.execute('INSERT INTO audit_events (actor_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?)', [req.user.id, 'waste.field_created', JSON.stringify({ form: formKey, key: fieldKey, schemaVersion: Number(version.next_version), type: fieldType }), req.requestId]);
      await connection.commit();
      res.status(201).json({ data: { id: Number(result.insertId), formKey, schemaVersion: Number(version.next_version) }, message: `Form ${formKey.slice(-1)} custom field added.` });
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
});

router.patch('/fields/:id', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const parsed = z.object({ active: z.literal(false) }).strict().safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Archive a valid custom field.' } });
  try {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[field]] = await connection.execute('SELECT form_key,field_key FROM dynamic_field_definitions WHERE id=? AND active=1 FOR UPDATE', [id]);
      if (!field) { await connection.rollback(); return res.status(404).json({ error: { code: 'FIELD_NOT_FOUND', message: 'Active custom field not found.' } }); }
      await connection.execute('UPDATE dynamic_field_definitions SET active=0, archived_at=UTC_TIMESTAMP() WHERE id=?', [id]);
      await connection.execute('INSERT INTO audit_events (actor_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?)', [req.user.id, 'waste.field_archived', JSON.stringify({ form: field.form_key, key: field.field_key }), req.requestId]);
      await connection.commit();
      res.json({ data: { id, active: false }, message: 'Custom field archived; saved disclosure history is retained.' });
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
});

router.get('/disclosure-requests', async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT r.id AS request_id, r.request_type, r.reason, r.proposed_snapshot, r.created_at,
        d.id AS disclosure_id, d.version, d.status AS disclosure_status,
        u.id AS client_user_id, u.name AS client_name, u.email, c.name AS category_name
       FROM waste_disclosure_requests r JOIN client_waste_disclosures d ON d.id=r.disclosure_id
       JOIN users u ON u.id=d.client_user_id JOIN waste_categories c ON c.id=d.category_id
       WHERE r.status='pending' ORDER BY r.created_at ASC, r.id ASC LIMIT 100`,
    );
    res.json({ data: { requests: rows.map((row) => ({ ...row, requestId: Number(row.request_id), disclosureId: Number(row.disclosure_id), clientUserId: Number(row.client_user_id), version: Number(row.version), proposed: typeof row.proposed_snapshot === 'string' ? JSON.parse(row.proposed_snapshot) : row.proposed_snapshot })) } });
  } catch (error) { next(error); }
});

router.patch('/disclosure-requests/:requestId/review', requireCsrf, async (req, res, next) => {
  const requestId = Number(req.params.requestId);
  const parsed = reviewSchema.safeParse(req.body);
  if (!Number.isSafeInteger(requestId) || requestId < 1 || !parsed.success || (parsed.data.decision === 'rejected' && !parsed.data.remarks)) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose approve or reject. A rejection requires review remarks.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[request]] = await connection.execute('SELECT * FROM waste_disclosure_requests WHERE id=? FOR UPDATE', [requestId]);
    if (!request || request.status !== 'pending') { await connection.rollback(); return res.status(404).json({ error: { code: 'REQUEST_NOT_PENDING', message: 'This waste disclosure request is no longer pending.' } }); }
    const [[disclosure]] = await connection.execute('SELECT * FROM client_waste_disclosures WHERE id=? FOR UPDATE', [request.disclosure_id]);
    if (Number(request.base_version) !== Number(disclosure.version)) { await connection.rollback(); return res.status(409).json({ error: { code: 'STALE_DISCLOSURE', message: 'The disclosure changed after this request was created.' } }); }
    const decision = parsed.data.decision;
    if (decision === 'approved') {
      const proposed = typeof request.proposed_snapshot === 'string' ? JSON.parse(request.proposed_snapshot) : request.proposed_snapshot;
      await connection.execute(
        `UPDATE client_waste_disclosures SET category_id=?, estimated_generation_kg_day=?, disposal_mode=?, agency_name=?, ukpcb_authorization_number=?, cpcb_authorization_number=?, authorization_document_reference=?, disposal_frequency=?, custom_interval_days=?, weight_threshold_kg=?, agency_selection=?, bidding_frequency=?, custom_fields=?, custom_fields_version=?, status='approved', version=version+1, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?`,
        [proposed.categoryId, proposed.estimatedGenerationKgDay, proposed.disposalMode || null, proposed.agencyName || null, proposed.ukpcbAuthorizationNumber || null, proposed.cpcbAuthorizationNumber || null, proposed.authorizationDocumentReference || null, proposed.disposalFrequency, proposed.customIntervalDays, proposed.weightThresholdKg, proposed.agencySelection, proposed.biddingFrequency || null, JSON.stringify(proposed.customFields || {}), Number(proposed.customFieldsVersion || disclosure.custom_fields_version), parsed.data.remarks || null, req.user.id, disclosure.id],
      );
    } else {
      const status = request.request_type === 'initial' ? 'changes_requested' : disclosure.status;
      await connection.execute('UPDATE client_waste_disclosures SET status=?, review_remarks=?, reviewer_user_id=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [status, parsed.data.remarks, req.user.id, disclosure.id]);
    }
    await connection.execute('UPDATE waste_disclosure_requests SET status=?, reviewed_by=?, review_remarks=?, reviewed_at=UTC_TIMESTAMP() WHERE id=?', [decision, req.user.id, parsed.data.remarks || null, requestId]);
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, disclosure.client_user_id, `client.waste_disclosure_${decision}`, JSON.stringify({ disclosureId: Number(disclosure.id), requestId, requestType: request.request_type, remarks: parsed.data.remarks || null }), req.requestId]);
    await connection.commit();
    res.json({ data: { requestId, status: decision }, message: decision === 'approved' ? 'Waste disclosure approved.' : 'Waste disclosure returned with remarks.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
