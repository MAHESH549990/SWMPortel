import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requiredWasteDisclosureIssues, validateDynamicFields, wasteDisclosureSchema } from '../validators/waste-disclosure.js';

const router = Router();
router.use(requireUser, requireRole('client'));

function parseJson(value, fallback = {}) {
  if (value == null) return fallback;
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function snapshotFromRow(row) {
  return {
    categoryId: Number(row.category_id),
    estimatedGenerationKgDay: row.estimated_generation_kg_day == null ? null : Number(row.estimated_generation_kg_day),
    disposalMode: row.disposal_mode || '', agencyName: row.agency_name || '',
    ukpcbAuthorizationNumber: row.ukpcb_authorization_number || '', cpcbAuthorizationNumber: row.cpcb_authorization_number || '',
    authorizationDocumentReference: row.authorization_document_reference || '', disposalFrequency: row.disposal_frequency || null,
    customIntervalDays: row.custom_interval_days == null ? null : Number(row.custom_interval_days),
    weightThresholdKg: row.weight_threshold_kg == null ? null : Number(row.weight_threshold_kg),
    agencySelection: row.agency_selection || null, biddingFrequency: row.bidding_frequency || '',
    customFields: parseJson(row.custom_fields, {}), version: Number(row.version),
  };
}

function dbValues(value) {
  return [value.categoryId, value.estimatedGenerationKgDay, value.disposalMode || null, value.agencyName || null,
    value.ukpcbAuthorizationNumber || null, value.cpcbAuthorizationNumber || null, value.authorizationDocumentReference || null,
    value.disposalFrequency, value.customIntervalDays, value.weightThresholdKg, value.agencySelection,
    value.biddingFrequency || null, JSON.stringify(value.customFields || {})];
}

function profileView(row) {
  return { ...snapshotFromRow(row), id: Number(row.id), status: row.status, categoryName: row.category_name,
    customFieldsVersion: Number(row.custom_fields_version), reviewRemarks: row.review_remarks || '', updatedAt: row.updated_at,
    latestRequest: row.request_id ? {
      id: Number(row.request_id), requestType: row.request_type, requestStatus: row.request_status,
      reason: row.request_reason || '', reviewRemarks: row.request_review_remarks || '', createdAt: row.request_created_at,
      proposedSnapshot: parseJson(row.proposed_snapshot, null),
    } : null };
}

async function getDefinitions() {
  const [rows] = await pool.execute("SELECT field_key, schema_version, label, field_type, is_required, options, sort_order, active FROM dynamic_field_definitions WHERE form_key='form2' ORDER BY field_key,schema_version");
  return rows.map((row) => ({ ...row, options: parseJson(row.options, []), is_required: Boolean(row.is_required), active: Boolean(row.active) }));
}

async function parseDisclosureBody(req, intent) {
  const { intent: _intent, ...candidate } = req.body || {};
  const parsed = wasteDisclosureSchema.safeParse(candidate);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Check the disclosure values and try again.' };
  const definitions = await getDefinitions();
  const customIssues = validateDynamicFields(parsed.data.customFields, definitions);
  const validationIssues = intent === 'submit' ? requiredWasteDisclosureIssues(parsed.data) : [];
  const issues = [...validationIssues, ...customIssues];
  if (issues.length) return { error: issues[0] };
  const [[category]] = await pool.execute('SELECT id, name FROM waste_categories WHERE id=? AND enabled=1 LIMIT 1', [parsed.data.categoryId]);
  if (!category) return { error: 'Choose a waste category that is currently available.' };
  return { value: { ...parsed.data, reason: parsed.data.reason || '', categoryName: category.name }, customFieldsVersion: definitions.filter((item) => item.active).reduce((max, item) => Math.max(max, Number(item.schema_version || 1)), 1) };
}

router.get('/me/waste-disclosures', async (req, res, next) => {
  try {
    const [[categories], [rows], fields] = await Promise.all([
      pool.execute('SELECT id, category_code, name, description FROM waste_categories WHERE enabled=1 ORDER BY name'),
      pool.execute(
      `SELECT d.*, c.name AS category_name,
        r.id AS request_id, r.request_type, r.status AS request_status, r.reason AS request_reason,
        r.review_remarks AS request_review_remarks, r.proposed_snapshot, r.created_at AS request_created_at
       FROM client_waste_disclosures d JOIN waste_categories c ON c.id=d.category_id
       LEFT JOIN (
         SELECT disclosure_id, MAX(id) AS latest_request_id
         FROM waste_disclosure_requests GROUP BY disclosure_id
       ) latest ON latest.disclosure_id=d.id
       LEFT JOIN waste_disclosure_requests r ON r.id=latest.latest_request_id
       WHERE d.client_user_id=? ORDER BY d.created_at DESC, d.id DESC`, [req.user.id],
      ),
      getDefinitions(),
    ]);
    res.json({ data: {
      categories: categories.map((item) => ({ ...item, id: Number(item.id) })),
      fields: fields.filter((field) => field.active).map((field) => ({ key: field.field_key, label: field.label, type: field.field_type, required: field.is_required, options: field.options })),
      disclosures: rows.map(profileView),
    } });
  } catch (error) { next(error); }
});

router.post('/me/waste-disclosures', requireCsrf, async (req, res, next) => {
  const intent = req.body?.intent;
  if (!['draft','submit'].includes(intent)) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose save draft or submit for review.' } });
  try {
    const parsed = await parseDisclosureBody(req, intent);
    if (parsed.error) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } });
    const { value, customFieldsVersion } = parsed;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[duplicate]] = await connection.execute('SELECT id FROM client_waste_disclosures WHERE client_user_id=? AND category_id=? FOR UPDATE', [req.user.id, value.categoryId]);
      if (duplicate) { await connection.rollback(); return res.status(409).json({ error: { code: 'DISCLOSURE_EXISTS', message: 'A disclosure for this category already exists. Open it to edit or request a change.' } }); }
      const status = intent === 'submit' ? 'pending_review' : 'draft';
      const [result] = await connection.execute(
        `INSERT INTO client_waste_disclosures (client_user_id, category_id, estimated_generation_kg_day, disposal_mode, agency_name, ukpcb_authorization_number, cpcb_authorization_number, authorization_document_reference, disposal_frequency, custom_interval_days, weight_threshold_kg, agency_selection, bidding_frequency, custom_fields, custom_fields_version, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, ...dbValues(value), customFieldsVersion, status],
      );
      if (intent === 'submit') await connection.execute(
        "INSERT INTO waste_disclosure_requests (disclosure_id, requested_by, request_type, base_version, proposed_snapshot, reason) VALUES (?, ?, 'initial', 1, ?, ?)",
        [result.insertId, req.user.id, JSON.stringify({ ...value, customFieldsVersion }), value.reason || null],
      );
      await connection.commit();
      res.status(intent === 'submit' ? 202 : 201).json({ data: { id: Number(result.insertId), status }, message: intent === 'submit' ? 'Waste disclosure submitted for administrator review.' : 'Waste disclosure draft saved.' });
    } catch (error) { await connection.rollback(); if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'DISCLOSURE_EXISTS', message: 'A disclosure for this category already exists.' } }); throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
});

router.put('/me/waste-disclosures/:id', requireCsrf, async (req, res, next) => {
  const id = Number(req.params.id);
  const intent = req.body?.intent;
  if (!Number.isSafeInteger(id) || id < 1 || !['draft','submit'].includes(intent)) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose a valid disclosure and save action.' } });
  try {
    const parsed = await parseDisclosureBody(req, intent);
    if (parsed.error) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error } });
    const { value, customFieldsVersion } = parsed;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[existing]] = await connection.execute('SELECT * FROM client_waste_disclosures WHERE id=? AND client_user_id=? FOR UPDATE', [id, req.user.id]);
      if (!existing) { await connection.rollback(); return res.status(404).json({ error: { code: 'DISCLOSURE_NOT_FOUND', message: 'Waste disclosure not found.' } }); }
      if (Number(existing.category_id) !== value.categoryId) { await connection.rollback(); return res.status(409).json({ error: { code: 'CATEGORY_LOCKED', message: 'A submitted disclosure cannot be moved to another category.' } }); }
      const [[pending]] = await connection.execute("SELECT id FROM waste_disclosure_requests WHERE disclosure_id=? AND status='pending' LIMIT 1", [id]);
      if (pending) { await connection.rollback(); return res.status(409).json({ error: { code: 'DISCLOSURE_REVIEW_PENDING', message: 'This disclosure is already awaiting review.' } }); }
      if (existing.status === 'disabled') { await connection.rollback(); return res.status(403).json({ error: { code: 'DISCLOSURE_DISABLED', message: 'This disclosure is disabled. Contact your administrator.' } }); }
      if (existing.status === 'draft' && value.version !== Number(existing.version)) { await connection.rollback(); return res.status(409).json({ error: { code: 'STALE_DISCLOSURE', message: 'This disclosure changed since it was loaded. Reload before saving.' } }); }
      if (existing.status !== 'draft') {
        if (intent !== 'submit') { await connection.rollback(); return res.status(409).json({ error: { code: 'REVIEW_REQUIRED', message: 'Submitted changes must be sent for administrator review.' } }); }
        if (value.version !== Number(existing.version)) { await connection.rollback(); return res.status(409).json({ error: { code: 'STALE_DISCLOSURE', message: 'This disclosure changed since it was loaded. Reload before requesting an edit.' } }); }
        const [[lastRequest]] = await connection.execute('SELECT request_type FROM waste_disclosure_requests WHERE disclosure_id=? ORDER BY id DESC LIMIT 1', [id]);
        const requestType = existing.status === 'changes_requested' && lastRequest?.request_type === 'initial' ? 'initial' : 'edit';
        await connection.execute('INSERT INTO waste_disclosure_requests (disclosure_id, requested_by, request_type, base_version, proposed_snapshot, reason) VALUES (?, ?, ?, ?, ?, ?)', [id, req.user.id, requestType, existing.version, JSON.stringify({ ...value, customFieldsVersion }), value.reason || null]);
        await connection.commit();
        return res.status(202).json({ data: { id, status: 'pending_review' }, message: 'Your changes were sent for administrator review.' });
      }
      const nextStatus = intent === 'submit' ? 'pending_review' : 'draft';
      await connection.execute(
        `UPDATE client_waste_disclosures SET category_id=?, estimated_generation_kg_day=?, disposal_mode=?, agency_name=?, ukpcb_authorization_number=?, cpcb_authorization_number=?, authorization_document_reference=?, disposal_frequency=?, custom_interval_days=?, weight_threshold_kg=?, agency_selection=?, bidding_frequency=?, custom_fields=?, custom_fields_version=?, status=?, version=version+1 WHERE id=?`,
        [...dbValues(value), customFieldsVersion, nextStatus, id],
      );
      if (intent === 'submit') await connection.execute("INSERT INTO waste_disclosure_requests (disclosure_id, requested_by, request_type, base_version, proposed_snapshot, reason) VALUES (?, ?, 'initial', ?, ?, ?)", [id, req.user.id, Number(existing.version) + 1, JSON.stringify({ ...value, customFieldsVersion }), value.reason || null]);
      await connection.commit();
      res.status(intent === 'submit' ? 202 : 200).json({ data: { id, status: nextStatus }, message: intent === 'submit' ? 'Waste disclosure submitted for review.' : 'Waste disclosure draft saved.' });
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
});

export default router;
