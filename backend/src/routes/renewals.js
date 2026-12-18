import express, { Router } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validPickupImage } from '../services/pickup-photo.js';
import { detectPrivateDocument, readPrivateDocument, removePrivateDocument, savePrivateDocument } from '../storage/private-documents.js';

const router = Router();
const upload = express.raw({ type:['application/pdf','image/jpeg','image/png','image/webp'], limit:'10mb' });
const id = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());
const review = z.object({
  decision:z.enum(['verified','rejected']),
  remarks:z.string().trim().min(1).max(1000),
  pauseReminders:z.boolean(),
  checkedProof:z.literal(true),
}).strict().refine(v => !v.pauseReminders || v.decision==='verified');
const hash = data => createHash('sha256').update(data).digest('hex');

class RenewalError extends Error {
  constructor(status,code,message) { super(message); this.status=status; this.code=code; }
}
const missing = () => new RenewalError(404,'RENEWAL_NOT_FOUND','This document or renewal is unavailable.');
const stale = () => new RenewalError(409,'RENEWAL_CHANGED','The document or review has changed. Refresh the calendar and check its current status.');
const invalidProof = () => new RenewalError(409,'RENEWAL_PROOF_UNAVAILABLE','The private file could not be verified. Ask your administrator to check the stored copy.');
async function audit(db,req,clientId,event,details) {
  await db.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
    [req.user.id,clientId,'document.renewal_'+event,JSON.stringify(details),req.requestId]);
}

// Lock the certificate before reading its attempts. A new approval supersedes
// older versions, which stay available for authorized history and downloads.
async function certificate(db, req, documentId, lock=false) {
  const client = req.user.role==='client';
  const [[doc]] = await db.execute(
    `SELECT id,client_user_id,document_type,version FROM client_statutory_documents
     WHERE id=? AND status='approved' ${client?'AND client_user_id=?':''} ${lock?'FOR UPDATE':''}`,
    client ? [documentId,req.user.id] : [documentId]);
  if (!doc) throw missing();
  if (lock) {
    const [[newer]] = await db.execute(
      "SELECT id FROM client_statutory_documents WHERE client_user_id=? AND document_type=? AND version>? AND status='approved' LIMIT 1 FOR UPDATE",
      [doc.client_user_id,doc.document_type,doc.version]);
    if (newer) throw stale();
  }
  return doc;
}

async function verifiedBytes(row) {
  const file = await readPrivateDocument(row.storage_key).catch(()=>{throw invalidProof();});
  if (file.length!==Number(row.byte_size) || hash(file)!==row.sha256) throw invalidProof();
  return file;
}

router.use(requireUser,requireRole('client','admin'));
router.param('documentId',(req,res,next,value)=>{
  const parsed=id.safeParse(value);
  if (!parsed.success) return next(missing());
  req.certificateId=parsed.data;
  next();
});
router.param('attemptId',(req,res,next,value)=>{
  const parsed=id.safeParse(value);
  if (!parsed.success) return next(missing());
  req.attemptId=parsed.data;
  next();
});

router.get('/:documentId',async (req,res)=>{
  await certificate(pool,req,req.certificateId);
  const [rows] = await pool.execute(
    `SELECT id,attempt,status,submitted_at AS submittedAt,reviewed_at AS reviewedAt,
       review_note AS remarks,pause_reminders AS paused FROM statutory_renewals
     WHERE document_id=? ORDER BY attempt DESC`,[req.certificateId]);
  res.set('Cache-Control','private, no-store').json({data:rows.map(r=>({...r,paused:Boolean(Number(r.paused))}))});
});

router.get('/:documentId/:attemptId/file',async (req,res)=>{
  const doc = await certificate(pool,req,req.certificateId);
  const [[row]] = await pool.execute(
    'SELECT storage_key,mime_type,byte_size,sha256 FROM statutory_renewals WHERE document_id=? AND id=?',
    [doc.id,req.attemptId]);
  if (!row) throw missing();
  const file = await verifiedBytes(row);
  await audit(pool,req,doc.client_user_id,'downloaded',{documentId:doc.id,renewalId:req.attemptId});
  const extension = row.storage_key.split('.').at(-1);
  res.set({'Content-Type':row.mime_type,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store',
    'Content-Disposition':`attachment; filename="renewal-${req.attemptId}.${extension}"`}).send(file);
});

router.post('/:documentId',requireRole('client'),requireCsrf,upload,async (req,res)=>{
  const type=detectPrivateDocument(req.body,req.get('content-type')?.split(';')[0].trim().toLowerCase());
  if (!type || (type.mime==='application/pdf' ? !req.body.subarray(-2048).includes(Buffer.from('%%EOF'))
    : !await validPickupImage(req.body,type.mime))) {
    throw new RenewalError(422,'INVALID_RENEWAL_PROOF','Choose a readable PDF, JPG, PNG or WebP file up to 10 MB.');
  }
  const db=await pool.getConnection();
  let key, committing=false;
  try {
    await db.beginTransaction();
    const doc=await certificate(db,req,req.certificateId,true);
    const [[last]]=await db.execute(
      'SELECT attempt,status FROM statutory_renewals WHERE document_id=? ORDER BY attempt DESC LIMIT 1 FOR UPDATE',[doc.id]);
    if (last && last.status!=='rejected') throw stale();
    const attempt=Number(last?.attempt||0)+1;
    key=await savePrivateDocument(req.body,type.ext);
    const [row]=await db.execute(
      `INSERT INTO statutory_renewals (document_id,attempt,submitted_by,storage_key,mime_type,byte_size,sha256)
       VALUES (?,?,?,?,?,?,?)`,[doc.id,attempt,req.user.id,key,type.mime,req.body.length,hash(req.body)]);
    const renewalId=Number(row.insertId);
    await audit(db,req,doc.client_user_id,'submitted',{documentId:doc.id,renewalId,attempt});
    committing=true;
    await db.commit();
    res.status(201).json({data:{id:renewalId,attempt},message:'Proof sent for review. The certificate expiry date is unchanged.'});
  } catch (error) {
    await db.rollback();
    // A lost commit acknowledgement is ambiguous. Never remove a potentially referenced file.
    if (key && !committing) await removePrivateDocument(key);
    if (error.code==='ER_DUP_ENTRY') throw stale();
    throw error;
  } finally { db.release(); }
});

router.patch('/:documentId/:attemptId/review',requireRole('admin'),requireCsrf,async (req,res)=>{
  const parsed=review.safeParse(req.body);
  if (!parsed.success) throw new RenewalError(422,'INVALID_RENEWAL_REVIEW','Check the proof, give a reason and choose a decision. Only verified submissions can pause reminders.');
  const { decision,remarks,pauseReminders }=parsed.data;
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();
    const doc=await certificate(db,req,req.certificateId,true);
    const [[row]]=await db.execute(
      'SELECT id,status,storage_key,byte_size,sha256 FROM statutory_renewals WHERE document_id=? AND id=? FOR UPDATE',
      [doc.id,req.attemptId]);
    if (!row) throw missing();
    if (row.status!=='pending') throw stale();
    await verifiedBytes(row);
    await db.execute(
      `UPDATE statutory_renewals SET status=?,review_note=?,reviewer_id=?,reviewed_at=UTC_TIMESTAMP(),pause_reminders=?
       WHERE id=? AND status='pending'`,[decision,remarks,req.user.id,pauseReminders?1:0,row.id]);
    await audit(db,req,doc.client_user_id,decision,{documentId:doc.id,renewalId:row.id,pauseReminders});
    await db.commit();
    res.json({data:{id:row.id,decision,pauseReminders},message:decision==='verified'?'Renewal application verified. Certificate validity is unchanged.':'Proof returned to the client.'});
  } catch(error) { await db.rollback(); throw error; }
  finally { db.release(); }
});

router.use((error,req,res,next)=>{
  if (!(error instanceof RenewalError)) return next(error);
  res.status(error.status).json({error:{code:error.code,message:error.message}});
});

export default router;
