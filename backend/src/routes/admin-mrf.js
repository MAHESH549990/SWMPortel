import { Router } from 'express';
import express from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireMrfFacilityScope } from '../middleware/mrf-access.js';
import { allocateFifoLots, kilogramsToMilli, milliToKilograms } from '../services/mrf-ledger.js';
import { kilogramsToMilliExact, mrfEvidenceMetadataSchema, qualityAssessmentSchema, recyclerReceiptSchema } from '../validators/mrf-quality.js';
import { detectPrivateDocument, removePrivateDocument, savePrivateDocument } from '../storage/private-documents.js';

import { checkHandover, labelList, stampBags } from '../services/bags.js';

const router = Router();
router.use(requireUser);
const quantityPattern = /^(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/;
const facilitySchema = z.object({ facilityName: z.string().trim().min(2).max(190), address: z.string().trim().max(500).default('') }).strict();

const receiptSchema = z.object({ bagCodes: labelList, facilityId: z.number().int().positive() }).strict();
const dispatchSchema = z.object({ facilityId: z.number().int().positive(), categoryId: z.number().int().positive(), quantityKg: z.string().regex(quantityPattern).refine((value) => /[1-9]/.test(value), 'Dispatch quantity must be greater than zero.'), counterparty: z.string().trim().min(2).max(190), referenceNumber: z.string().trim().max(100).default(''), remarks: z.string().trim().max(1000).default('') }).strict();
const preAcceptanceRejectionSchema = z.object({ facilityId: z.number().int().positive(), pickupId: z.number().int().positive(), categoryId: z.number().int().positive(), quantityKg: z.string().regex(quantityPattern).refine((value) => /[1-9]/.test(value)), destination: z.enum(['return_to_source','transfer_elsewhere','authorized_disposal']), counterparty: z.string().trim().max(190).default(''), recipientAddress: z.string().trim().max(500).default(''), weighbridgeSlipNumber: z.string().trim().max(120).default(''), reason: z.string().trim().min(3).max(1000) }).strict();
const postAcceptanceRejectionSchema = z.object({ facilityId: z.number().int().positive(), categoryId: z.number().int().positive(), quantityKg: z.string().regex(quantityPattern).refine((value) => /[1-9]/.test(value)), destination: z.enum(['return_to_source','transfer_elsewhere','authorized_disposal']), counterparty: z.string().trim().min(2).max(190), recipientAddress: z.string().trim().max(500).default(''), weighbridgeSlipNumber: z.string().trim().max(120).default(''), reason: z.string().trim().min(3).max(1000) }).strict();
const processingSchema = z.object({ facilityId: z.number().int().positive(), inputCategoryId: z.number().int().positive(), outputCategoryId: z.number().int().positive(), inputKg: z.string().regex(quantityPattern).refine((value) => /[1-9]/.test(value)), recoveredKg: z.string().regex(quantityPattern), lossKg: z.string().regex(quantityPattern), counterparty: z.string().trim().max(190).default(''), referenceNumber: z.string().trim().max(120).default(''), remarks: z.string().trim().max(1000).default('') }).strict().superRefine((value, context) => {
  if (milliSafe(value.recoveredKg) + milliSafe(value.lossKg) !== milliSafe(value.inputKg)) context.addIssue({ code: 'custom', path: ['lossKg'], message: 'Processing input must equal recovered output plus process loss.' });
});
const correctionSchema = z.object({ reason: z.string().trim().min(3).max(1000) }).strict();
function milliSafe(value) { const [whole, fraction = ''] = String(value).split('.'); return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0')); }
const milli = kilogramsToMilli;
const kgString = milliToKilograms;
function signedKgString(value) {
  const amount = BigInt(value); const sign = amount < 0n ? '-' : ''; const absolute = amount < 0n ? -amount : amount;
  return `${sign}${absolute / 1000n}.${String(absolute % 1000n).padStart(3, '0')}`;
}

async function lockAvailableLots(connection, facilityId, categoryId) {
  const [rows] = await connection.execute(
    `SELECT m.id AS movementId, CAST(m.quantity_kg AS CHAR) AS quantityKg,
       CAST(COALESCE((SELECT SUM(a.quantity_kg) FROM mrf_dispatch_allocations a WHERE a.receipt_movement_id=m.id),0) AS CHAR) AS allocatedKg
     FROM mrf_inventory_movements m
     WHERE m.facility_id=? AND m.category_id=? AND m.movement_type IN ('receipt','processing_in','adjustment_in')
     ORDER BY m.id FOR UPDATE`, [facilityId, categoryId],
  );
  return rows;
}

const facilityFromBody = (req) => req.body?.facilityId;
const positiveIdentifier = (value) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const facilityFromOperation = async (req) => {
  const id = positiveIdentifier(req.params.operationId);
  if (!id) return null;
  const [[row]] = await pool.execute('SELECT facility_id FROM mrf_operations WHERE id=? LIMIT 1', [id]);
  return row?.facility_id;
};
const facilityFromSourceMovement = async (req) => {
  const id = positiveIdentifier(req.body?.sourceMovementId);
  if (!id) return null;
  const [[row]] = await pool.execute('SELECT facility_id FROM mrf_inventory_movements WHERE id=? LIMIT 1', [id]);
  return row?.facility_id;
};
const facilityFromDispatchMovement = async (req) => {
  const id = positiveIdentifier(req.body?.dispatchMovementId);
  if (!id) return null;
  const [[row]] = await pool.execute('SELECT facility_id FROM mrf_inventory_movements WHERE id=? LIMIT 1', [id]);
  return row?.facility_id;
};
const facilityFromEvidenceRecord = async (req) => {
  const entityId = positiveIdentifier(req.params.entityId);
  if (!entityId) return null;
  if (req.params.entityType === 'mrf_quality_assessment') {
    const [[row]] = await pool.execute('SELECT facility_id FROM mrf_quality_assessments WHERE id=? LIMIT 1', [entityId]);
    return row?.facility_id;
  }
  if (req.params.entityType === 'mrf_recycler_receipt') {
    const [[row]] = await pool.execute(`SELECT m.facility_id FROM mrf_recycler_receipts r
      JOIN mrf_inventory_movements m ON m.id=r.dispatch_movement_id WHERE r.id=? LIMIT 1`, [entityId]);
    return row?.facility_id;
  }
  return null;
};
const clientFromReceiptPickup = async (req) => {
  const id = positiveIdentifier(req.params.pickupId);
  if (!id) return null;
  const [[row]] = await pool.execute('SELECT client_user_id FROM pickups WHERE id=? LIMIT 1', [id]);
  return row?.client_user_id;
};
const clientFromPreAcceptancePickup = async (req) => {
  const id = positiveIdentifier(req.body?.pickupId);
  if (!id) return null;
  const [[row]] = await pool.execute('SELECT client_user_id FROM pickups WHERE id=? LIMIT 1', [id]);
  return row?.client_user_id;
};
const directFacilityScope = requireMrfFacilityScope(facilityFromBody);
const receiptScope = requireMrfFacilityScope(facilityFromBody, { resolveClientUserId: clientFromReceiptPickup });
const preAcceptanceScope = requireMrfFacilityScope(facilityFromBody, { resolveClientUserId: clientFromPreAcceptancePickup });
const operationScope = requireMrfFacilityScope(facilityFromOperation);
const sourceMovementScope = requireMrfFacilityScope(facilityFromSourceMovement);
const dispatchMovementScope = requireMrfFacilityScope(facilityFromDispatchMovement);
const evidenceScope = requireMrfFacilityScope(facilityFromEvidenceRecord);

async function requireMrfRead(req, res, next) {
  if (req.user.role === 'admin') return next();
  if (req.user.role !== 'supervisor') return res.status(403).json({ error: { code: 'MRF_ACCESS_DENIED', message: 'This MRF workspace is not available to this staff role.' } });
  try {
    const [[permission]] = await pool.execute("SELECT user_id FROM user_tab_permissions WHERE user_id=? AND tab_key='mrf_operations' LIMIT 1", [req.user.id]);
    if (!permission) return res.status(403).json({ error: { code: 'MRF_ACCESS_DENIED', message: 'An administrator has not granted MRF operator access to this account.' } });
    return next();
  } catch (error) { return next(error); }
}

router.get('/', requireMrfRead, async (req, res, next) => {
  const supervisor = req.user.role === 'supervisor';
  try {
    const [scopeRows] = supervisor
      ? await pool.execute('SELECT facility_id FROM user_facility_scopes WHERE user_id=? ORDER BY facility_id', [req.user.id])
      : [[]];
    const facilityIds = scopeRows.map((row) => Number(row.facility_id));
    if (supervisor && !facilityIds.length) {
      const [categories] = await pool.execute('SELECT id,name FROM waste_categories WHERE enabled=1 ORDER BY name');
      return res.json({ data: { facilities: [], categories, inventory: [], movements: [], eligiblePickups: [], operations: [], qualityAssessments: [], recyclerReceipts: [], qualitySources: [], pendingRecyclerDispatches: [] } });
    }
    const marks = facilityIds.map(() => '?').join(',');
    const facilityWhere = supervisor ? `WHERE f.id IN (${marks})` : '';
    const movementWhere = supervisor ? `WHERE m.facility_id IN (${marks})` : '';
    const operationWhere = supervisor ? `WHERE o.facility_id IN (${marks})` : '';
    const qualityWhere = supervisor ? `WHERE q.facility_id IN (${marks})` : '';
    const recyclerWhere = supervisor ? `WHERE m.facility_id IN (${marks})` : '';
    const pickupClientScope = supervisor ? 'AND EXISTS (SELECT 1 FROM user_client_scopes cs WHERE cs.user_id=? AND cs.client_user_id=p.client_user_id)' : '';
    const evidenceScopeFilter = supervisor ? `AND (
      (entity_type='mrf_quality_assessment' AND EXISTS (SELECT 1 FROM mrf_quality_assessments q WHERE q.id=private_evidence_files.entity_id AND q.facility_id IN (${marks})))
      OR (entity_type='mrf_recycler_receipt' AND EXISTS (SELECT 1 FROM mrf_recycler_receipts r JOIN mrf_inventory_movements m ON m.id=r.dispatch_movement_id WHERE r.id=private_evidence_files.entity_id AND m.facility_id IN (${marks})))
    )` : '';
    const [[facilities], [categories], [inventory], [movements], [eligiblePickups], [operations], [qualityAssessments], [recyclerReceipts], [evidenceFiles], [qualitySources], [pendingRecyclerDispatches]] = await Promise.all([
      pool.execute(`SELECT f.id, f.facility_name AS facilityName, f.address, f.status FROM mrf_facilities f ${facilityWhere} ORDER BY f.facility_name`, supervisor ? facilityIds : []),
      pool.execute('SELECT id, name FROM waste_categories WHERE enabled=1 ORDER BY name'),
      pool.execute(`SELECT f.id AS facilityId, f.facility_name AS facilityName, c.id AS categoryId, c.name AS categoryName,
        CAST(SUM(CASE WHEN m.stock_effect='in' THEN m.quantity_kg WHEN m.stock_effect='out' THEN -m.quantity_kg ELSE CASE WHEN m.movement_type IN ('receipt','adjustment_in','processing_in') THEN m.quantity_kg ELSE -m.quantity_kg END END) AS CHAR) AS onHandKg
        FROM mrf_inventory_movements m JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id
        ${supervisor ? `WHERE m.facility_id IN (${marks})` : ''}
        GROUP BY f.id, f.facility_name, c.id, c.name HAVING SUM(CASE WHEN m.stock_effect='in' THEN m.quantity_kg WHEN m.stock_effect='out' THEN -m.quantity_kg ELSE CASE WHEN m.movement_type IN ('receipt','adjustment_in','processing_in') THEN m.quantity_kg ELSE -m.quantity_kg END END) <> 0
        ORDER BY f.facility_name, c.name`, supervisor ? facilityIds : []),
      pool.execute(`SELECT m.id, m.facility_id AS facilityId, f.facility_name AS facilityName, c.name AS categoryName, m.movement_type AS movementType,
        CAST(m.quantity_kg AS CHAR) AS quantityKg, m.pickup_id AS pickupId, m.operation_id AS operationId, m.stock_effect AS stockEffect, m.counterparty, m.reference_number AS referenceNumber,
        m.remarks, m.created_at AS createdAt, u.name AS createdBy
        FROM mrf_inventory_movements m JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id JOIN users u ON u.id=m.created_by
        ${movementWhere} ORDER BY m.id DESC LIMIT 100`, supervisor ? facilityIds : []),
      pool.execute(`SELECT p.id, u.name AS clientName, (SELECT COUNT(*) FROM waste_bags b WHERE b.pickup_id=p.id) AS bagCount, COUNT(a.id) AS streamCount, CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) AS collectedKg
        FROM pickups p JOIN users u ON u.id=p.client_user_id JOIN pickup_driver_submissions s ON s.pickup_id=p.id
        JOIN pickup_log_allocations a ON a.pickup_id=p.id
        WHERE p.status='completed' AND s.review_status='accepted' AND s.client_confirmation_status='confirmed' AND s.photo_status='uploaded'
        AND NOT EXISTS (SELECT 1 FROM mrf_inventory_movements m WHERE m.pickup_id=p.id AND m.movement_type='receipt')
        ${pickupClientScope} GROUP BY p.id, u.name ORDER BY p.id DESC LIMIT 100`, supervisor ? [req.user.id] : []),
      pool.execute(`SELECT o.id,o.transaction_type AS transactionType,o.pickup_id AS pickupId,o.category_id AS categoryId,
        o.output_category_id AS outputCategoryId,o.received_kg AS receivedKg,o.accepted_kg AS acceptedKg,o.rejected_kg AS rejectedKg,
        o.processing_input_kg AS processingInputKg,o.recovered_kg AS recoveredKg,o.loss_kg AS lossKg,o.rejection_destination AS rejectionDestination,
        o.counterparty,o.reason,o.remarks,o.corrects_operation_id AS correctsOperationId,o.created_at AS createdAt,
        EXISTS(SELECT 1 FROM mrf_operations correction WHERE correction.corrects_operation_id=o.id) AS corrected,
        f.facility_name AS facilityName,c.name AS categoryName,outc.name AS outputCategoryName,u.name AS createdBy
        FROM mrf_operations o JOIN mrf_facilities f ON f.id=o.facility_id LEFT JOIN waste_categories c ON c.id=o.category_id
        LEFT JOIN waste_categories outc ON outc.id=o.output_category_id JOIN users u ON u.id=o.created_by ${operationWhere} ORDER BY o.id DESC LIMIT 100`, supervisor ? facilityIds : []),
      pool.execute(`SELECT q.id,q.facility_id AS facilityId,q.source_movement_id AS sourceMovementId,q.grade,
        CAST(q.sampled_kg AS CHAR) AS sampledKg,CAST(q.contaminated_kg AS CHAR) AS contaminatedKg,
        q.moisture_percent AS moisturePercent,q.sample_method AS sampleMethod,q.findings,q.assessed_at AS assessedAt,
        f.facility_name AS facilityName,c.name AS categoryName,u.name AS assessedBy
        FROM mrf_quality_assessments q JOIN mrf_facilities f ON f.id=q.facility_id
        JOIN mrf_inventory_movements m ON m.id=q.source_movement_id JOIN waste_categories c ON c.id=m.category_id
        JOIN users u ON u.id=q.assessed_by ${qualityWhere} ORDER BY q.id DESC LIMIT 100`, supervisor ? facilityIds : []),
      pool.execute(`SELECT r.id,r.dispatch_movement_id AS dispatchMovementId,r.recycler_name AS recyclerName,
        r.recycler_authorization AS recyclerAuthorization,r.receipt_reference AS receiptReference,r.received_on AS receivedOn,
        CAST(r.dispatched_kg AS CHAR) AS dispatchedKg,CAST(r.received_kg AS CHAR) AS receivedKg,
        CAST(r.variance_kg AS CHAR) AS varianceKg,r.variance_reason AS varianceReason,r.remarks,
        f.facility_name AS facilityName,c.name AS categoryName,r.created_at AS createdAt,u.name AS recordedBy
        FROM mrf_recycler_receipts r JOIN mrf_inventory_movements m ON m.id=r.dispatch_movement_id
        JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id
        JOIN users u ON u.id=r.recorded_by ${recyclerWhere} ORDER BY r.id DESC LIMIT 100`, supervisor ? facilityIds : []),
      pool.execute(`SELECT id,entity_type AS entityType,entity_id AS entityId,original_name AS originalName,document_type AS documentType
        FROM private_evidence_files WHERE entity_type IN ('mrf_quality_assessment','mrf_recycler_receipt') ${evidenceScopeFilter} ORDER BY id DESC LIMIT 500`, supervisor ? [...facilityIds, ...facilityIds] : []),
      pool.execute(`SELECT m.id,m.facility_id AS facilityId,f.facility_name AS facilityName,c.name AS categoryName,
        m.movement_type AS movementType,m.stock_effect AS stockEffect,CAST(m.quantity_kg AS CHAR) AS quantityKg
        FROM mrf_inventory_movements m JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id
        WHERE m.stock_effect='in' ${supervisor ? `AND m.facility_id IN (${marks})` : ''} ORDER BY m.id DESC LIMIT 500`, supervisor ? facilityIds : []),
      pool.execute(`SELECT m.id,m.facility_id AS facilityId,f.facility_name AS facilityName,c.name AS categoryName,
        m.movement_type AS movementType,m.stock_effect AS stockEffect,CAST(m.quantity_kg AS CHAR) AS quantityKg,m.counterparty
        FROM mrf_inventory_movements m JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id
        WHERE m.movement_type='dispatch' AND m.stock_effect='out'
          AND NOT EXISTS (SELECT 1 FROM mrf_recycler_receipts r WHERE r.dispatch_movement_id=m.id)
          ${supervisor ? `AND m.facility_id IN (${marks})` : ''} ORDER BY m.id DESC LIMIT 500`, supervisor ? facilityIds : []),
    ]);
    const filesByEntity = new Map();
    for (const file of evidenceFiles) {
      const key = `${file.entityType}:${file.entityId}`;
      filesByEntity.set(key, [...(filesByEntity.get(key) || []), { id: Number(file.id), originalName: file.originalName, documentType: file.documentType, url: `/api/v1/evidence-files/${file.id}` }]);
    }
    res.json({ data: {
      facilities, categories, inventory, movements, eligiblePickups, operations,
      qualityAssessments: qualityAssessments.map((row) => ({ ...row, files: filesByEntity.get(`mrf_quality_assessment:${row.id}`) || [] })),
      recyclerReceipts: recyclerReceipts.map((row) => ({ ...row, files: filesByEntity.get(`mrf_recycler_receipt:${row.id}`) || [] })),
      qualitySources, pendingRecyclerDispatches,
    } });
  } catch (error) { next(error); }
});

router.post('/quality-assessments', requireCsrf, sourceMovementScope, async (req, res, next) => {
  const parsed = qualityAssessmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_QUALITY_ASSESSMENT', message: parsed.error.issues[0]?.message || 'Check the quality assessment.' } });
  const sampled = kilogramsToMilliExact(parsed.data.sampledKg); const contaminated = kilogramsToMilliExact(parsed.data.contaminatedKg);
  if (contaminated > sampled) return res.status(422).json({ error: { code: 'INVALID_QUALITY_ASSESSMENT', message: 'Contaminated weight cannot exceed the sampled quantity.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[source]] = await connection.execute(`SELECT m.id,m.facility_id AS facilityId,m.category_id AS categoryId,m.quantity_kg AS quantityKg,
      m.stock_effect AS stockEffect,f.status AS facilityStatus FROM mrf_inventory_movements m
      JOIN mrf_facilities f ON f.id=m.facility_id WHERE m.id=? FOR UPDATE`, [parsed.data.sourceMovementId]);
    if (!source || source.facilityStatus !== 'active' || source.stockEffect !== 'in') { await connection.rollback(); return res.status(404).json({ error: { code: 'MRF_SOURCE_NOT_FOUND', message: 'Choose an inbound movement from an active facility.' } }); }
    if (sampled > kilogramsToMilliExact(String(source.quantityKg))) { await connection.rollback(); return res.status(422).json({ error: { code: 'SAMPLE_EXCEEDS_SOURCE', message: 'Sampled quantity cannot exceed the source movement weight.' } }); }
    const [result] = await connection.execute(`INSERT INTO mrf_quality_assessments
      (facility_id,source_movement_id,grade,sampled_kg,contaminated_kg,moisture_percent,sample_method,findings,assessed_by,assessed_at)
      VALUES (?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())`, [source.facilityId, source.id, parsed.data.grade, parsed.data.sampledKg, parsed.data.contaminatedKg,
      parsed.data.moisturePercent, parsed.data.sampleMethod || null, parsed.data.findings || null, req.user.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'mrf.quality_assessed', JSON.stringify({ assessmentId: Number(result.insertId), facilityId: Number(source.facilityId), sourceMovementId: Number(source.id), categoryId: Number(source.categoryId), grade: parsed.data.grade, sampledKg: parsed.data.sampledKg, contaminatedKg: parsed.data.contaminatedKg }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId) }, message: 'MRF quality assessment recorded.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/recycler-receipts', requireCsrf, dispatchMovementScope, async (req, res, next) => {
  const parsed = recyclerReceiptSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_RECYCLER_RECEIPT', message: parsed.error.issues[0]?.message || 'Check the recycler receipt.' } });
  const received = kilogramsToMilliExact(parsed.data.receivedKg);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[dispatch]] = await connection.execute(`SELECT m.id,m.quantity_kg AS quantityKg,m.movement_type AS movementType,m.stock_effect AS stockEffect
      FROM mrf_inventory_movements m WHERE m.id=? FOR UPDATE`, [parsed.data.dispatchMovementId]);
    if (!dispatch || dispatch.movementType !== 'dispatch' || dispatch.stockEffect !== 'out') { await connection.rollback(); return res.status(404).json({ error: { code: 'MRF_DISPATCH_NOT_FOUND', message: 'Choose a recorded dispatch movement.' } }); }
    const sent = kilogramsToMilliExact(String(dispatch.quantityKg)); const variance = received - sent;
    if (variance !== 0n && !parsed.data.varianceReason) { await connection.rollback(); return res.status(422).json({ error: { code: 'RECEIPT_VARIANCE_REASON_REQUIRED', message: 'Explain the difference between dispatched and recycler-received weight.' } }); }
    const [result] = await connection.execute(`INSERT INTO mrf_recycler_receipts
      (dispatch_movement_id,recycler_name,recycler_authorization,receipt_reference,received_on,dispatched_kg,received_kg,variance_kg,variance_reason,remarks,recorded_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [dispatch.id, parsed.data.recyclerName, parsed.data.recyclerAuthorization || null, parsed.data.receiptReference,
      parsed.data.receivedOn, String(dispatch.quantityKg), parsed.data.receivedKg, signedKgString(variance), parsed.data.varianceReason || null, parsed.data.remarks || null, req.user.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'mrf.recycler_receipt_recorded', JSON.stringify({ receiptId: Number(result.insertId), dispatchMovementId: Number(dispatch.id), dispatchedKg: String(dispatch.quantityKg), receivedKg: parsed.data.receivedKg, varianceKg: signedKgString(variance), recyclerName: parsed.data.recyclerName }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId), varianceKg: signedKgString(variance) }, message: variance === 0n ? 'Recycler receipt confirmed with matching weight.' : 'Recycler receipt recorded with a weight discrepancy.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: { code: 'RECYCLER_RECEIPT_ALREADY_RECORDED', message: 'A receipt already exists for this dispatch, or the receipt reference is already in use.' } });
    next(error);
  } finally { connection.release(); }
});

const cleanMrfFilename = (value) => String(value).replace(/[\r\n"\\/]/g, '_').slice(0, 170) || 'mrf-evidence';
router.post('/evidence/:entityType/:entityId', requireCsrf, evidenceScope,
  express.raw({ type: ['application/pdf','image/jpeg','image/png','image/webp'], limit: '10mb' }), async (req, res, next) => {
    const metadataText = req.get('x-document-metadata') || '';
    let metadata;
    try { metadata = mrfEvidenceMetadataSchema.safeParse(JSON.parse(Buffer.from(metadataText, 'base64').toString('utf8'))); } catch { metadata = null; }
    const entityId = Number(req.params.entityId);
    if (!Number.isSafeInteger(entityId) || entityId < 1 || !metadata?.success || metadata.data.entityType !== req.params.entityType) return res.status(422).json({ error: { code: 'INVALID_MRF_EVIDENCE', message: 'Choose a valid MRF record and enter a filename and evidence type.' } });
    const mime = req.get('content-type')?.split(';')[0].trim().toLowerCase(); const detected = detectPrivateDocument(req.body, mime);
    if (!detected) return res.status(422).json({ error: { code: 'INVALID_MRF_EVIDENCE', message: 'Upload a valid PDF, JPEG, PNG or WebP file.' } });
    let storageKey; const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const table = metadata.data.entityType === 'mrf_quality_assessment' ? 'mrf_quality_assessments' : 'mrf_recycler_receipts';
      const [[entity]] = await connection.execute(`SELECT id FROM ${table} WHERE id=? FOR UPDATE`, [entityId]);
      if (!entity) { await connection.rollback(); return res.status(404).json({ error: { code: 'MRF_RECORD_NOT_FOUND', message: 'The MRF record was not found.' } }); }
      storageKey = await savePrivateDocument(req.body, detected.ext);
      const digest = createHash('sha256').update(req.body).digest('hex');
      const [file] = await connection.execute(`INSERT INTO private_evidence_files
        (owner_user_id,entity_type,entity_id,storage_key,original_name,document_type,version,mime_type,byte_size,sha256,created_by)
        VALUES (?,?,?,?,?,?,1,?,?,?,?)`, [req.user.id, metadata.data.entityType, entityId, storageKey, cleanMrfFilename(metadata.data.originalName), metadata.data.documentType, detected.mime, req.body.length, digest, req.user.id]);
      await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id, req.user.id, 'mrf.evidence_uploaded', JSON.stringify({ entityType: metadata.data.entityType, entityId, fileId: Number(file.insertId), sha256: digest }), req.requestId]);
      await connection.commit();
      res.status(201).json({ data: { id: Number(file.insertId), url: `/api/v1/evidence-files/${file.insertId}` }, message: 'Private MRF evidence attached.' });
    } catch (error) { await connection.rollback(); if (storageKey) await removePrivateDocument(storageKey); next(error); }
    finally { connection.release(); }
  });

router.post('/facilities', requireCsrf, requireRole('admin'), async (req, res, next) => {
  const parsed = facilitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_FACILITY', message: parsed.error.issues[0]?.message || 'Check the facility details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute('INSERT INTO mrf_facilities (facility_name, address, created_by) VALUES (?, ?, ?)', [parsed.data.facilityName, parsed.data.address || null, req.user.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, req.user.id, 'mrf.facility_created', JSON.stringify({ facilityId: Number(result.insertId), facilityName: parsed.data.facilityName }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId) }, message: 'MRF facility created.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/receipts/:pickupId', requireCsrf, receiptScope, async (req, res, next) => {
  const pickupId = Number(req.params.pickupId);
  const parsed = receiptSchema.safeParse(req.body);
  if (!Number.isSafeInteger(pickupId) || pickupId < 1 || !parsed.success) return res.status(422).json({ error: { code: 'INVALID_RECEIPT', message: 'Choose a valid pickup and MRF facility.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[facility]] = await connection.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE", [parsed.data.facilityId]);
    if (!facility) { await connection.rollback(); return res.status(422).json({ error: { code: 'FACILITY_UNAVAILABLE', message: 'Choose an active MRF facility.' } }); }
    const [[pickup]] = await connection.execute(`SELECT p.id, p.client_user_id, p.status, s.review_status, s.client_confirmation_status, s.photo_status
      FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id WHERE p.id=? FOR UPDATE`, [pickupId]);
    if (!pickup || pickup.status !== 'completed' || pickup.review_status !== 'accepted' || pickup.client_confirmation_status !== 'confirmed' || pickup.photo_status !== 'uploaded') {
      await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NOT_RECEIVABLE', message: 'Only a completed pickup with accepted driver evidence, uploaded photo and client confirmation can be received.' } });
    }
    const [already] = await connection.execute("SELECT id FROM mrf_inventory_movements WHERE pickup_id=? AND movement_type='receipt' LIMIT 1", [pickupId]);
    if (already.length) { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_ALREADY_RECEIVED', message: 'This completed pickup has already been entered in the MRF ledger.' } }); }
    await checkHandover(connection, pickupId, parsed.data.bagCodes);
    await stampBags(connection, pickupId, req.user.id, 'facility_checked');
    const [[preRejectFacility]] = await connection.execute("SELECT facility_id FROM mrf_operations WHERE pickup_id=? AND transaction_type='rejection_pre_acceptance' LIMIT 1", [pickupId]);
    if (preRejectFacility && Number(preRejectFacility.facility_id) !== Number(facility.id)) { await connection.rollback(); return res.status(409).json({ error: { code: 'REJECTION_FACILITY_MISMATCH', message: 'Receive this pickup at the same facility where its pre-acceptance rejection was recorded.' } }); }
    const [sources] = await connection.execute(`SELECT wd.category_id AS categoryId, CAST(SUM(a.collected_weight_kg) AS CHAR) AS collectedKg,
      CAST(COALESCE((SELECT SUM(o.rejected_kg) FROM mrf_operations o WHERE o.pickup_id=? AND o.category_id=wd.category_id AND o.transaction_type='rejection_pre_acceptance'),0) AS CHAR) AS preRejectedKg
      FROM pickup_log_allocations a JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id
      JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id
      WHERE a.pickup_id=? GROUP BY wd.category_id`, [pickupId, pickupId]);
    const sourceBalances = sources.map((source) => ({ ...source, acceptedKg: milli(source.collectedKg) - milli(source.preRejectedKg) }));
    const acceptedSources = sourceBalances.filter((source) => source.acceptedKg > 0n);
    if (!sources.length || sourceBalances.some((source) => source.acceptedKg < 0n) || acceptedSources.length === 0) { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NO_MEASURED_WEIGHT', message: 'No positive accepted weight remains after recorded pre-acceptance rejections.' } }); }
    for (const source of acceptedSources) {
      const [operation] = await connection.execute(`INSERT INTO mrf_operations (facility_id,pickup_id,transaction_type,category_id,received_kg,accepted_kg,rejected_kg,counterparty,created_by)
        VALUES (?,?,'receipt',?,?,?,?,?,?)`, [facility.id, pickupId, source.categoryId, source.collectedKg, kgString(source.acceptedKg), source.preRejectedKg, `Pickup #${pickupId}`, req.user.id]);
      await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,pickup_id,counterparty,created_by)
        VALUES (?,?,'receipt','in',?,?,?, ?,?)`, [facility.id, source.categoryId, operation.insertId, kgString(source.acceptedKg), pickupId, `Pickup #${pickupId}`, req.user.id]);
    }
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, pickup.client_user_id, 'mrf.pickup_received', JSON.stringify({ pickupId, facilityId: Number(facility.id), streams: sources.length }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { pickupId }, message: 'Confirmed pickup recorded as MRF stock.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/rejections/pre-acceptance', requireCsrf, preAcceptanceScope, async (req, res, next) => {
  const parsed = preAcceptanceRejectionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_PRE_ACCEPTANCE_REJECTION', message: parsed.error.issues[0]?.message || 'Check the rejection details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[facility]] = await connection.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE", [parsed.data.facilityId]);
    if (!facility) { await connection.rollback(); return res.status(422).json({ error: { code: 'FACILITY_UNAVAILABLE', message: 'Choose an active MRF facility.' } }); }
    const [[pickup]] = await connection.execute(`SELECT p.id,p.client_user_id,p.status,s.review_status,s.client_confirmation_status,s.photo_status
      FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id WHERE p.id=? FOR UPDATE`, [parsed.data.pickupId]);
    if (!pickup || pickup.status!=='completed' || pickup.review_status!=='accepted' || pickup.client_confirmation_status!=='confirmed' || pickup.photo_status!=='uploaded') { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_NOT_REJECTABLE', message: 'Only a completed, evidence-reviewed, photo-backed and client-confirmed pickup can be recorded as rejected at the MRF.' } }); }
    const [[receipt]] = await connection.execute("SELECT id FROM mrf_inventory_movements WHERE pickup_id=? AND movement_type='receipt' LIMIT 1", [pickup.id]);
    const [[priorFacility]] = await connection.execute("SELECT facility_id FROM mrf_operations WHERE pickup_id=? AND transaction_type='rejection_pre_acceptance' LIMIT 1", [pickup.id]);
    if (receipt || (priorFacility && Number(priorFacility.facility_id)!==Number(facility.id))) { await connection.rollback(); return res.status(409).json({ error: { code: 'PICKUP_ALREADY_ACCEPTED', message: 'Pre-acceptance rejection must be recorded before receipt and at one facility.' } }); }
    const [[source]] = await connection.execute(`SELECT CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) AS collectedKg,
      CAST(COALESCE((SELECT SUM(o.rejected_kg) FROM mrf_operations o WHERE o.pickup_id=? AND o.category_id=? AND o.transaction_type='rejection_pre_acceptance'),0) AS CHAR) AS rejectedKg
      FROM pickup_log_allocations a JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id JOIN client_waste_disclosures d ON d.id=l.disclosure_id
      WHERE a.pickup_id=? AND d.category_id=?`, [pickup.id, parsed.data.categoryId, pickup.id, parsed.data.categoryId]);
    if (milli(parsed.data.quantityKg) > milli(source.collectedKg) - milli(source.rejectedKg)) { await connection.rollback(); return res.status(409).json({ error: { code: 'REJECTION_EXCEEDS_COLLECTED', message: 'Rejected quantity exceeds the remaining collected amount for this waste stream.' } }); }
    const [operation] = await connection.execute(`INSERT INTO mrf_operations (facility_id,pickup_id,transaction_type,category_id,rejected_kg,rejection_destination,counterparty,recipient_address,weighbridge_slip_number,reason,created_by)
      VALUES (?,?, 'rejection_pre_acceptance',?,?,?,?,?,?,?,?)`, [facility.id, pickup.id, parsed.data.categoryId, parsed.data.quantityKg, parsed.data.destination, parsed.data.counterparty || null, parsed.data.recipientAddress || null, parsed.data.weighbridgeSlipNumber || null, parsed.data.reason, req.user.id]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id,pickup.client_user_id,'mrf.pre_acceptance_rejection',JSON.stringify({operationId:Number(operation.insertId),pickupId:Number(pickup.id),facilityId:Number(facility.id),categoryId:parsed.data.categoryId,quantityKg:parsed.data.quantityKg,destination:parsed.data.destination}),req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { operationId: Number(operation.insertId) }, message: 'Pre-acceptance rejection recorded; the rejected quantity will be excluded from the later MRF receipt.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/rejections/post-acceptance', requireCsrf, directFacilityScope, async (req, res, next) => {
  const parsed = postAcceptanceRejectionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_POST_ACCEPTANCE_REJECTION', message: parsed.error.issues[0]?.message || 'Check the rejection details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[facility]] = await connection.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE", [parsed.data.facilityId]);
    if (!facility) { await connection.rollback(); return res.status(422).json({ error: { code: 'FACILITY_UNAVAILABLE', message: 'Choose an active MRF facility.' } }); }
    const amount = milli(parsed.data.quantityKg);
    const plan = allocateFifoLots(await lockAvailableLots(connection, facility.id, parsed.data.categoryId), amount);
    if (plan.remainingMilliKg > 0n) { await connection.rollback(); return res.status(409).json({ error: { code: 'INSUFFICIENT_MRF_STOCK', message: 'Rejected quantity exceeds available stock for this facility and waste stream.' } }); }
    const [operation] = await connection.execute(`INSERT INTO mrf_operations (facility_id,transaction_type,category_id,rejected_kg,rejection_destination,counterparty,recipient_address,weighbridge_slip_number,reason,created_by)
      VALUES (?,'rejection_post_acceptance',?,?,?,?,?,?,?,?)`, [facility.id, parsed.data.categoryId, parsed.data.quantityKg, parsed.data.destination, parsed.data.counterparty, parsed.data.recipientAddress || null, parsed.data.weighbridgeSlipNumber || null, parsed.data.reason, req.user.id]);
    const [movement] = await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,counterparty,reference_number,remarks,created_by)
      VALUES (?,?,'adjustment_out','out',?,?,?,?,?,?)`, [facility.id, parsed.data.categoryId, operation.insertId, parsed.data.quantityKg, parsed.data.counterparty, parsed.data.weighbridgeSlipNumber || null, parsed.data.reason, req.user.id]);
    for (const allocation of plan.allocations) await connection.execute("INSERT INTO mrf_dispatch_allocations (dispatch_movement_id,receipt_movement_id,quantity_kg,allocation_type) VALUES (?,?,?,'rejection')", [movement.insertId, allocation.movementId, allocation.quantityKg]);
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id,req.user.id,'mrf.post_acceptance_rejection',JSON.stringify({operationId:Number(operation.insertId),movementId:Number(movement.insertId),facilityId:Number(facility.id),categoryId:parsed.data.categoryId,quantityKg:parsed.data.quantityKg,destination:parsed.data.destination,allocationCount:plan.allocations.length}),req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { operationId:Number(operation.insertId),movementId:Number(movement.insertId) }, message: 'Post-acceptance rejection recorded as an audited stock outflow.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/processing', requireCsrf, directFacilityScope, async (req, res, next) => {
  const parsed = processingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_PROCESSING', message: parsed.error.issues[0]?.message || 'Check the processing details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[facility]] = await connection.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE", [parsed.data.facilityId]);
    if (!facility) { await connection.rollback(); return res.status(422).json({ error: { code: 'FACILITY_UNAVAILABLE', message: 'Choose an active MRF facility.' } }); }
    const [categories] = await connection.execute('SELECT id FROM waste_categories WHERE enabled=1 AND id IN (?,?)', [parsed.data.inputCategoryId,parsed.data.outputCategoryId]);
    if (!new Set(categories.map((row)=>Number(row.id))).has(parsed.data.inputCategoryId) || !new Set(categories.map((row)=>Number(row.id))).has(parsed.data.outputCategoryId)) { await connection.rollback(); return res.status(422).json({ error: { code: 'CATEGORY_UNAVAILABLE', message: 'Choose active input and output waste streams.' } }); }
    const input = milli(parsed.data.inputKg); const recovered = milli(parsed.data.recoveredKg); const loss = milli(parsed.data.lossKg);
    const plan = allocateFifoLots(await lockAvailableLots(connection, facility.id, parsed.data.inputCategoryId), input);
    if (plan.remainingMilliKg > 0n) { await connection.rollback(); return res.status(409).json({ error: { code: 'INSUFFICIENT_MRF_STOCK', message: 'Processing input exceeds available stock.' } }); }
    const [operation] = await connection.execute(`INSERT INTO mrf_operations (facility_id,transaction_type,category_id,output_category_id,processing_input_kg,recovered_kg,loss_kg,counterparty,po_number,remarks,created_by)
      VALUES (?,'processing',?,?,?,?,?,?,?,?,?)`, [facility.id,parsed.data.inputCategoryId,parsed.data.outputCategoryId,parsed.data.inputKg,parsed.data.recoveredKg,parsed.data.lossKg,parsed.data.counterparty||null,parsed.data.referenceNumber||null,parsed.data.remarks||null,req.user.id]);
    const [outflow] = await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,counterparty,reference_number,remarks,created_by)
      VALUES (?,?,'processing_out','out',?,?,?,?,?,?)`, [facility.id,parsed.data.inputCategoryId,operation.insertId,parsed.data.inputKg,parsed.data.counterparty||null,parsed.data.referenceNumber||null,parsed.data.remarks||null,req.user.id]);
    for (const allocation of plan.allocations) await connection.execute("INSERT INTO mrf_dispatch_allocations (dispatch_movement_id,receipt_movement_id,quantity_kg,allocation_type) VALUES (?,?,?,'processing')", [outflow.insertId,allocation.movementId,allocation.quantityKg]);
    let inflowId = null;
    if (recovered > 0n) {
      const [inflow] = await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,counterparty,reference_number,remarks,created_by)
        VALUES (?,?,'processing_in','in',?,?,?,?,?,?)`, [facility.id,parsed.data.outputCategoryId,operation.insertId,parsed.data.recoveredKg,parsed.data.counterparty||null,parsed.data.referenceNumber||null,parsed.data.remarks||null,req.user.id]);
      inflowId = Number(inflow.insertId);
    }
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id,req.user.id,'mrf.processing_recorded',JSON.stringify({operationId:Number(operation.insertId),inputMovementId:Number(outflow.insertId),outputMovementId:inflowId,facilityId:Number(facility.id),inputCategoryId:parsed.data.inputCategoryId,outputCategoryId:parsed.data.outputCategoryId,inputKg:parsed.data.inputKg,recoveredKg:parsed.data.recoveredKg,lossKg:parsed.data.lossKg}),req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { operationId:Number(operation.insertId),inputMovementId:Number(outflow.insertId),outputMovementId:inflowId }, message: 'Processing inputs, recovered output and loss recorded with receipt-lot allocation.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/operations/:operationId/corrections', requireCsrf, operationScope, async (req, res, next) => {
  const operationId = Number(req.params.operationId); const parsed = correctionSchema.safeParse(req.body);
  if (!Number.isSafeInteger(operationId)||operationId<1||!parsed.success) return res.status(422).json({ error: { code:'INVALID_MRF_CORRECTION',message:parsed.success?'Invalid operation identifier.':parsed.error.issues[0]?.message||'Add a correction reason.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[original]] = await connection.execute('SELECT id,facility_id,pickup_id,transaction_type FROM mrf_operations WHERE id=? FOR UPDATE',[operationId]);
    if (!original || original.transaction_type==='correction') { await connection.rollback(); return res.status(404).json({ error:{code:'MRF_OPERATION_NOT_FOUND',message:'Correctable MRF operation was not found.'} }); }
    const [[prior]] = await connection.execute('SELECT id FROM mrf_operations WHERE corrects_operation_id=? LIMIT 1 FOR UPDATE',[operationId]);
    if (prior) { await connection.rollback(); return res.status(409).json({ error:{code:'MRF_OPERATION_ALREADY_CORRECTED',message:'This operation already has a compensating correction.'} }); }
    const [movements] = await connection.execute('SELECT id,facility_id,category_id,movement_type,stock_effect,quantity_kg,pickup_id FROM mrf_inventory_movements WHERE operation_id=? ORDER BY id FOR UPDATE',[operationId]);
    if (!movements.length) { await connection.rollback(); return res.status(409).json({ error:{code:'MRF_OPERATION_HAS_NO_STOCK_MOVEMENT',message:'This record has no stock movement to reverse. Record a new compensating operation instead.'} }); }
    await connection.execute('SELECT id FROM mrf_facilities WHERE id=? FOR UPDATE',[original.facility_id]);
    for (const movement of movements) {
      const effect = movement.stock_effect || (['receipt','processing_in','adjustment_in'].includes(movement.movement_type)?'in':'out');
      if (effect==='in') {
        const [[allocation]] = await connection.execute('SELECT COALESCE(SUM(quantity_kg),0) AS allocated FROM mrf_dispatch_allocations WHERE receipt_movement_id=?',[movement.id]);
        if (milli(allocation.allocated)>0n) { await connection.rollback(); return res.status(409).json({ error:{code:'MRF_OPERATION_ALREADY_ALLOCATED',message:'This stock has already been allocated. Correct the downstream operation first, then retry.'} }); }
      }
    }
    const [correction] = await connection.execute(`INSERT INTO mrf_operations (facility_id,pickup_id,transaction_type,category_id,reason,corrects_operation_id,created_by)
      VALUES (?,?, 'correction',?,?,?,?)`, [original.facility_id,original.pickup_id,movements[0].category_id,parsed.data.reason,operationId,req.user.id]);
    for (const movement of movements) {
      const effect = movement.stock_effect || (['receipt','processing_in','adjustment_in'].includes(movement.movement_type)?'in':'out');
      const inverse = effect==='in'?'out':'in'; const inverseType=inverse==='in'?'adjustment_in':'adjustment_out';
      const [reversal] = await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,pickup_id,counterparty,reference_number,remarks,created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [movement.facility_id,movement.category_id,inverseType,inverse,correction.insertId,movement.quantity_kg,movement.pickup_id,`Correction of operation #${operationId}`,String(operationId),parsed.data.reason,req.user.id]);
      if (effect==='in') await connection.execute("INSERT INTO mrf_dispatch_allocations (dispatch_movement_id,receipt_movement_id,quantity_kg,allocation_type) VALUES (?,?,?,'correction')", [reversal.insertId,movement.id,movement.quantity_kg]);
    }
    await connection.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)', [req.user.id,req.user.id,'mrf.operation_corrected',JSON.stringify({correctionId:Number(correction.insertId),correctsOperationId:operationId,movementCount:movements.length,reason:parsed.data.reason}),req.requestId]);
    await connection.commit();
    res.status(201).json({ data:{id:Number(correction.insertId),correctsOperationId:operationId},message:'A compensating stock correction was appended; the original operation remains in the ledger.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

router.post('/dispatches', requireCsrf, directFacilityScope, async (req, res, next) => {
  const parsed = dispatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: { code: 'INVALID_DISPATCH', message: parsed.error.issues[0]?.message || 'Check the dispatch details.' } });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[facility]] = await connection.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE", [parsed.data.facilityId]);
    if (!facility) { await connection.rollback(); return res.status(422).json({ error: { code: 'FACILITY_UNAVAILABLE', message: 'Choose an active MRF facility.' } }); }
    const amount = milli(parsed.data.quantityKg);
    const allocationPlan = allocateFifoLots(await lockAvailableLots(connection, facility.id, parsed.data.categoryId), amount);
    if (allocationPlan.remainingMilliKg > 0n) { await connection.rollback(); return res.status(409).json({ error: { code: 'INSUFFICIENT_MRF_STOCK', message: 'Dispatch quantity exceeds available stock for this facility and waste stream.' } }); }
    const [operation] = await connection.execute(`INSERT INTO mrf_operations (facility_id,transaction_type,category_id,accepted_kg,counterparty,invoice_number,remarks,created_by)
      VALUES (?,'dispatch',?,?,?,?,?,?)`, [facility.id, parsed.data.categoryId, parsed.data.quantityKg, parsed.data.counterparty, parsed.data.referenceNumber || null, parsed.data.remarks || null, req.user.id]);
    const [movement] = await connection.execute(`INSERT INTO mrf_inventory_movements (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,counterparty,reference_number,remarks,created_by)
      VALUES (?,?,'dispatch','out',?,?,?,?,?,?)`, [facility.id, parsed.data.categoryId, operation.insertId, parsed.data.quantityKg, parsed.data.counterparty, parsed.data.referenceNumber || null, parsed.data.remarks || null, req.user.id]);
    for (const allocation of allocationPlan.allocations) await connection.execute("INSERT INTO mrf_dispatch_allocations (dispatch_movement_id,receipt_movement_id,quantity_kg,allocation_type) VALUES (?,?,?,'dispatch')", [movement.insertId, allocation.movementId, allocation.quantityKg]);
    await connection.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, req.user.id, 'mrf.stock_dispatched', JSON.stringify({ movementId: Number(movement.insertId), facilityId: Number(facility.id), categoryId: parsed.data.categoryId, quantityKg: parsed.data.quantityKg, counterparty: parsed.data.counterparty, allocationCount: allocationPlan.allocations.length }), req.requestId]);
    await connection.commit();
    res.status(201).json({ data: { id: Number(movement.insertId) }, message: 'Stock dispatch recorded and allocated to receipt lots.' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});

export default router;
