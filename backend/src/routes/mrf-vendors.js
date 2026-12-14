import express, { Router } from 'express';
import { createHash } from 'node:crypto';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireRole } from '../middleware/authorization.js';
import { requireMrfFacilityScope } from '../middleware/mrf-access.js';
import { dateInTimeZone } from '../services/compliance-utils.js';
import { allocateFifoLots, kilogramsToMilli } from '../services/mrf-ledger.js';
import { authorizationState, vendorSchema, reviewVendorSchema, dispatchSchema } from '../validators/dispatch.js';
import { detectPrivateDocument, readPrivateDocument, removePrivateDocument, savePrivateDocument } from '../storage/private-documents.js';
import { validPickupImage } from '../services/pickup-photo.js';

const upload = express.raw({ type: ['image/jpeg','image/webp','image/png','application/pdf'], limit:'10mb' });
const metadataScope = requireMrfFacilityScope(req => req.form?.facilityId);
const digest = b => createHash('sha256').update(b).digest('hex');
const vendorColumns = `v.id,v.facility_id AS facilityId,v.category_id AS categoryId,v.recipient_name AS recipientName,
  v.recipient_address AS address,v.recipient_contact AS contact,v.pcb_number AS pcbNumber,
  DATE_FORMAT(v.valid_from,'%Y-%m-%d') AS validFrom,DATE_FORMAT(v.valid_until,'%Y-%m-%d') AS validUntil,
  v.status,v.reviewed_by AS reviewedBy,v.reviewed_at AS reviewedAt,v.review_note AS reviewNote,
  v.revocation_note AS revocationNote,v.proof_file_id AS proofFileId`;
const validate = schema => (req,res,next) => {
  let form;
  try { form = JSON.parse(Buffer.from(req.get('x-document-metadata') || '', 'base64').toString('utf8')); }
  catch { return res.status(422).json({error:{code:'PROOF_REQUIRED',message:'Upload a private file with the required record details.'}}); }
  const parsed = schema.safeParse(form);
  if (!parsed.success) return res.status(422).json({error:{code:'INVALID_DETAILS',message:'Check the recipient, dates, weight and document references.'}});
  req.form = parsed.data;
  next();
};

class DispatchError extends Error {
  constructor(status,code,message) { super(message); this.status=status; this.code=code; }
}
const unavailable = () => new DispatchError(404,'MRF_RECORD_NOT_FOUND','Record unavailable in this facility.');
const blocked = message => new DispatchError(409,'DISPATCH_RESTRICTED',message);
async function audit(db,req,event,details) {
  await db.execute('INSERT INTO audit_events (actor_user_id,event_type,details,request_id) VALUES (?,?,?,?)',
    [req.user.id,event,JSON.stringify(details),req.requestId]);
}

async function verifyFile(row) {
  if (!row?.storage_key) throw blocked('Missing proof. Ask the administrator to review this record.');
  const bytes = await readPrivateDocument(row.storage_key);
  if (bytes.length !== Number(row.byte_size) || digest(bytes) !== row.sha256) throw blocked('Evidence integrity check failed. Review the private file before proceeding.');
  return bytes;
}

function withUpload(action) {
  return async (req,res) => {
    const type = detectPrivateDocument(req.body,req.get('content-type')?.split(';')[0].trim().toLowerCase());
    if (!type || (type.mime === 'application/pdf'
      ? !req.body.subarray(-2048).includes(Buffer.from('%%EOF'))
      : !await validPickupImage(req.body,type.mime))) {
      throw new DispatchError(422,'INVALID_PROOF','Upload a readable PDF, PNG, JPEG or WebP file up to 10 MB.');
    }
    const db = await pool.getConnection();
    let key;
    let committing = false;
    try {
      const f = req.form;
      const [[target]] = await db.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active'",[f.facilityId]);
      if (!target) throw unavailable();
      key = await savePrivateDocument(req.body,type.ext);
      await db.beginTransaction();
      const [[facility]] = await db.execute("SELECT id FROM mrf_facilities WHERE id=? AND status='active' FOR UPDATE",[f.facilityId]);
      const [[category]] = await db.execute('SELECT id FROM waste_categories WHERE id=? AND enabled=1',[f.categoryId]);
      if (!facility || !category) throw unavailable();
      if (req.user.role === 'supervisor') {
        const [[permission]] = await db.execute(`SELECT s.user_id FROM user_facility_scopes s
          JOIN user_tab_permissions p ON p.user_id=s.user_id AND p.tab_key='mrf_operations'
          WHERE s.user_id=? AND s.facility_id=? FOR UPDATE`,[req.user.id,f.facilityId]);
        if (!permission) throw unavailable();
      }
      const attach = async (entity,entityId) => {
        const [file] = await db.execute(`INSERT INTO private_evidence_files
          (owner_user_id,entity_type,entity_id,storage_key,original_name,document_type,version,mime_type,byte_size,sha256,created_by)
          VALUES (?,?,?,?,?,?,1,?,?,?,?)`,
          [req.user.id,entity,entityId,key,f.originalName.replace(/["\\/]/g,'_'),entity,type.mime,req.body.length,digest(req.body),req.user.id]);
        return Number(file.insertId);
      };
      const result = await action(db,req,attach);
      committing = true;
      await db.commit();
      res.status(201).json(result);
    } catch (err) {
      if (key) {
        await db.rollback();
        // An ambiguous COMMIT may already reference the object. Preserve it for reconciliation.
        if (!committing) await removePrivateDocument(key);
      }
      if (err.code === 'ER_DUP_ENTRY') throw blocked('Duplicate request, invoice or weighbridge slip. Refresh the dispatch register.');
      throw err;
    } finally { db.release(); }
  };
}

async function submitVendor(db,req,attach) {
  const f = req.form;
  const [[duplicate]] = await db.execute(`SELECT id FROM mrf_vendor_authorizations
    WHERE facility_id=? AND category_id=? AND pcb_number=? AND status IN ('pending','approved')
    AND valid_from<=? AND valid_until>=? LIMIT 1 FOR UPDATE`,[f.facilityId,f.categoryId,f.pcbNumber,f.validUntil,f.validFrom]);
  if (duplicate) throw blocked('This authorization already has an overlapping application or approval.');
  const [row] = await db.execute(`INSERT INTO mrf_vendor_authorizations
    (facility_id,category_id,recipient_name,recipient_address,recipient_contact,pcb_number,valid_from,valid_until,submitted_by)
    VALUES (?,?,?,?,?,?,?,?,?)`,[f.facilityId,f.categoryId,f.recipientName,f.address,f.contact,f.pcbNumber,f.validFrom,f.validUntil,req.user.id]);
  const id = Number(row.insertId);
  const proofFileId = await attach('mrf_vendor_authorization',id);
  await db.execute('UPDATE mrf_vendor_authorizations SET proof_file_id=? WHERE id=?',[proofFileId,id]);
  await audit(db,req,'mrf.vendor_submitted',{id,proofFileId,facilityId:f.facilityId,categoryId:f.categoryId});
  return {data:{id,proofFileId},message:'Authorization submitted for administrator review.'};
}

async function reviewVendor(req,res) {
  const id = Number(req.params.id);
  const parsed = reviewVendorSchema.safeParse(req.body);
  if (!Number.isSafeInteger(id) || id <= 0 || !parsed.success) throw new DispatchError(422,'INVALID_VENDOR_REVIEW','Choose a decision and include the reason.');
  const {decision,note} = parsed.data;
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[v]] = await db.execute('SELECT ' + vendorColumns + ' FROM mrf_vendor_authorizations v WHERE v.id=? FOR UPDATE',[id]);
    if (!v) throw unavailable();
    if (v.status !== (decision === 'revoked' ? 'approved':'pending')) throw blocked('The authorization has already changed. Reload the register.');
    if (decision === 'approved') {
      if (v.validUntil < dateInTimeZone()) throw blocked('An expired authorization cannot be approved.');
      const [[proof]] = await db.execute(`SELECT storage_key,sha256,byte_size FROM private_evidence_files
        WHERE id=? AND entity_type='mrf_vendor_authorization' AND entity_id=?`,[v.proofFileId,id]);
      await verifyFile(proof);
      const [[view]] = await db.execute(`SELECT id FROM audit_events WHERE actor_user_id=? AND event_type='mrf.proof_downloaded'
        AND JSON_UNQUOTE(JSON_EXTRACT(details,'$.fileId'))=? LIMIT 1`, [req.user.id,String(v.proofFileId)]);
      if (!view) throw blocked('Download and inspect the authorization document before approval.');
    }
    if (decision === 'revoked') {
      await db.execute("UPDATE mrf_vendor_authorizations SET status='revoked',revoked_by=?,revoked_at=UTC_TIMESTAMP(),revocation_note=? WHERE id=?",[req.user.id,note,id]);
    } else {
      await db.execute('UPDATE mrf_vendor_authorizations SET status=?,reviewed_by=?,reviewed_at=UTC_TIMESTAMP(),review_note=? WHERE id=?',[decision,req.user.id,note,id]);
    }
    await audit(db,req,'mrf.vendor_' + decision,{id,proofFileId:v.proofFileId,facilityId:v.facilityId});
    await db.commit();
    res.json({data:{id,status:decision},message:'Authorization ' + decision + '.'});
  } catch (err) {await db.rollback(); throw err;}
  finally {db.release();}
}

async function downloadProof(req,res) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw unavailable();
  const admin = req.user.role === 'admin';
  const [[file]] = await pool.execute(`SELECT f.id,f.storage_key,f.mime_type,f.byte_size,f.sha256,f.original_name,
      COALESCE(v.facility_id,d.facility_id) AS facilityId
    FROM private_evidence_files f
    LEFT JOIN mrf_vendor_authorizations v ON f.entity_type='mrf_vendor_authorization' AND v.id=f.entity_id AND v.proof_file_id=f.id
    LEFT JOIN mrf_dispatch_evidence d ON f.entity_type='mrf_dispatch' AND d.movement_id=f.entity_id AND d.proof_file_id=f.id
    WHERE f.id=? AND COALESCE(v.facility_id,d.facility_id) IS NOT NULL
      ${admin ? '' : 'AND EXISTS (SELECT 1 FROM user_facility_scopes x WHERE x.facility_id=COALESCE(v.facility_id,d.facility_id) AND x.user_id=?)'}`,
    admin ? [id] : [id,req.user.id]);
  if (!file) throw unavailable();
  const bytes = await verifyFile(file);
  await audit(pool,req,'mrf.proof_downloaded',{fileId:id,facilityId:file.facilityId});
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Disposition','attachment; filename="' + file.original_name.replace(/[^a-zA-Z0-9_.-]/g,'_') + '"');
  res.type(file.mime_type).send(bytes);
}

async function register(req,res) {
  const facilityId = Number(req.params.facilityId);
  if (!Number.isSafeInteger(facilityId) || facilityId < 1) throw unavailable();
  const [vendors] = await pool.execute(`SELECT ${vendorColumns}, c.name AS categoryName FROM mrf_vendor_authorizations v
    JOIN waste_categories c ON c.id=v.category_id WHERE v.facility_id=? ORDER BY v.id DESC`,[facilityId]);
  const [dispatches] = await pool.execute(`SELECT m.id,m.created_at AS dispatchedAt,m.counterparty AS recipientName,
      c.name AS categoryName,m.quantity_kg AS kg,m.reference_number AS invoice,o.invoice_date AS invoiceDate,
      o.vehicle_number AS vehicle,o.pcb_authorization AS pcbNumber,o.weighbridge_slip_number AS slip,o.eway_bill_number AS ewayBill,
      o.po_number AS po,o.so_number AS so,d.proof_file_id AS proofFileId,d.authorization_id AS authorizationId,
      v.proof_file_id AS vendorFileId, v.reviewed_at AS verifiedAt,
      r.receipt_reference AS receipt,cr.id AS correctionId
    FROM mrf_inventory_movements m JOIN waste_categories c ON c.id=m.category_id
    LEFT JOIN mrf_operations o ON o.id=m.operation_id
    LEFT JOIN mrf_operations cr ON cr.corrects_operation_id=o.id
    LEFT JOIN mrf_dispatch_evidence d ON d.movement_id=m.id
    LEFT JOIN mrf_vendor_authorizations v ON v.id=d.authorization_id
    LEFT JOIN mrf_recycler_receipts r ON r.dispatch_movement_id=m.id
    WHERE m.facility_id=? AND m.movement_type='dispatch' ORDER BY m.id DESC LIMIT 100`,[facilityId]);
  const ids = dispatches.map(d=>d.id);
  const [lots] = ids.length ? await pool.execute(`SELECT a.dispatch_movement_id AS movementId,a.receipt_movement_id AS lotId,
      a.quantity_kg AS kg, r.movement_type AS sourceType, ${req.user.role==='admin' ? 'p.client_user_id' : 'scope.client_user_id'} AS clientId
    FROM mrf_dispatch_allocations a JOIN mrf_inventory_movements r ON r.id=a.receipt_movement_id
    LEFT JOIN pickups p ON p.id=r.pickup_id
    ${req.user.role==='admin' ? '' : 'LEFT JOIN user_client_scopes scope ON scope.client_user_id=p.client_user_id AND scope.user_id=?'}
    WHERE a.dispatch_movement_id IN (${ids.map(()=>'?').join(',')}) ORDER BY a.id`,
    req.user.role==='admin' ? ids : [req.user.id,...ids]) : [[]];
  const today = dateInTimeZone();
  res.json({data:{today,vendors:vendors.map(v=>({...v,state:authorizationState(v,today)})),
    dispatches:dispatches.map(d=>({...d,lots:lots.filter(l=>l.movementId===d.id)}))}});
}

async function dispatch(db,req,attach,lockAvailableLots) {
  const f = req.form;
  const [[vendor]] = await db.execute(`SELECT ${vendorColumns},pf.storage_key,pf.sha256,pf.byte_size
    FROM mrf_vendor_authorizations v JOIN private_evidence_files pf ON pf.id=v.proof_file_id
      AND pf.entity_type='mrf_vendor_authorization' AND pf.entity_id=v.id
    WHERE v.id=? AND v.facility_id=? AND v.category_id=? FOR UPDATE`,[f.authorizationId,f.facilityId,f.categoryId]);
  if (!vendor) throw unavailable();
  const today = dateInTimeZone();
  if (f.invoiceDate > today) throw new DispatchError(422,'FUTURE_INVOICE','Invoice date cannot be in the future.');
  if (authorizationState(vendor,today) !== 'approved') throw blocked('Dispatch requires current, reviewed authorization for this facility and waste category.');
  const [[prior]] = await db.execute(`SELECT movement_id FROM mrf_dispatch_evidence
    WHERE request_key=? OR (facility_id=? AND (invoice_number=? OR slip_number=?)) LIMIT 1 FOR UPDATE`,
    [f.requestKey,f.facilityId,f.invoice,f.slip]);
  if (prior) throw blocked('Duplicate request, invoice or weighbridge slip. Check the register.');
  await verifyFile(vendor);
  const plan = allocateFifoLots(await lockAvailableLots(db,f.facilityId,f.categoryId),kilogramsToMilli(f.quantityKg));
  if (plan.remainingMilliKg > 0n) throw new DispatchError(409,'INSUFFICIENT_MRF_STOCK','Dispatch quantity exceeds available stock for this facility and waste stream.');
  const [operation] = await db.execute(`INSERT INTO mrf_operations
    (facility_id,transaction_type,category_id,accepted_kg,counterparty,recipient_address,recipient_contact,
     pcb_authorization,po_number,so_number,invoice_number,invoice_date,weighbridge_slip_number,eway_bill_number,vehicle_number,remarks,created_by)
    VALUES (?,'dispatch',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [f.facilityId,f.categoryId,f.quantityKg,vendor.recipientName,vendor.address,vendor.contact,vendor.pcbNumber,
      f.po||null,f.so||null,f.invoice,f.invoiceDate,f.slip,f.ewayBill,f.vehicle,f.remarks||null,req.user.id]);
  const [movement] = await db.execute(`INSERT INTO mrf_inventory_movements
    (facility_id,category_id,movement_type,stock_effect,operation_id,quantity_kg,counterparty,reference_number,remarks,created_by)
    VALUES (?,?,'dispatch','out',?,?,?,?,?,?)`,
    [f.facilityId,f.categoryId,operation.insertId,f.quantityKg,vendor.recipientName,f.invoice,f.remarks||null,req.user.id]);
  const id = Number(movement.insertId);
  for (const lot of plan.allocations) {
    await db.execute("INSERT INTO mrf_dispatch_allocations (dispatch_movement_id,receipt_movement_id,quantity_kg,allocation_type) VALUES (?,?,?,'dispatch')",
      [id,lot.movementId,lot.quantityKg]);
  }
  const proofFileId = await attach('mrf_dispatch',id);
  await db.execute(`INSERT INTO mrf_dispatch_evidence
    (movement_id,facility_id,authorization_id,proof_file_id,invoice_number,slip_number,request_key)
    VALUES (?,?,?,?,?,?,?)`,[id,f.facilityId,vendor.id,proofFileId,f.invoice,f.slip,f.requestKey]);
  await audit(db,req,'mrf.stock_dispatched',{movementId:id,facilityId:f.facilityId,categoryId:f.categoryId,
    authorizationId:vendor.id,proofFileId,quantityKg:f.quantityKg,allocationCount:plan.allocations.length});
  return {data:{id,proofFileId},message:'Dispatch recorded with supporting evidence and source lots.'};
}

export function vendorRoutes(requireMrfRead,lockAvailableLots) {
  const router = Router();
  router.get('/vendors/:facilityId',requireMrfFacilityScope(req=>req.params.facilityId),register);
  router.post('/vendors',requireCsrf,requireMrfRead,validate(vendorSchema),metadataScope,upload,withUpload(submitVendor));
  router.patch('/vendors/:id/review',requireRole('admin'),requireCsrf,reviewVendor);
  router.get('/proofs/:id',requireMrfRead,downloadProof);
  router.post('/dispatches',requireCsrf,requireMrfRead,validate(dispatchSchema),metadataScope,upload,
    withUpload((db,req,attach)=>dispatch(db,req,attach,lockAvailableLots)));
  router.use((err,req,res,next)=>{
    if (err instanceof DispatchError) return res.status(err.status).json({error:{code:err.code,message:err.message}});
    next(err);
  });
  return router;
}
