import { createHash, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireRole } from '../middleware/authorization.js';
import { savePrivateObject, readPrivateObject, removePrivateObject } from '../storage/private-objects.js';

const router = Router();
const pageNumber = z.int().min(1).max(9999);
const query = z.object({page:z.string().regex(/^[1-9]\d{0,3}$/).transform(Number)}).strict();
export const readingSchema = z.object({
  page:pageNumber, baseVersion:z.int().min(0).max(100000),
  method:z.enum(['pdf','ocr','manual','unreadable']),
  text:z.string().trim().min(1).max(24000).refine(text=>!text.includes('\0')),
  checked:z.literal(true),
}).strict();
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const missing=res=>res.status(404).json({error:{code:'DOCUMENT_NOT_FOUND',message:'Document unavailable.'}});
const invalid=res=>res.status(422).json({error:{code:'INVALID_READING',message:'Choose a page, check the source and provide text or a reason for manual review.'}});
const unavailable=res=>res.status(409).json({error:{code:'READING_UNAVAILABLE',message:'The private copy could not be verified. Ask your administrator to check storage.'}});
const pageName=page=>'page-'+page+'.txt';

async function loadSource(db,req,lock=false) {
  const documentId=Number(req.params.id);
  if (!Number.isSafeInteger(documentId) || documentId<1) return null;
  const owner=req.user.role==='client';
  const [[doc]]=await db.execute(
    `SELECT id,client_user_id,status,mime_type,storage_key,byte_size,sha256 FROM client_statutory_documents
     WHERE id=? ${owner?'AND client_user_id=?':''} ${lock?'FOR UPDATE':''}`,
    owner?[documentId,req.user.id]:[documentId]);
  return doc;
}

export async function checkedFile(record) {
  const buffer=await readPrivateObject(record.storage_key).catch(()=>null);
  return buffer && buffer.length===Number(record.byte_size) && digest(buffer)===record.sha256 ? buffer : null;
}

async function latest(db,doc,page,lock=false) {
  const [[reading]]=await db.execute(
    `SELECT version,storage_key,byte_size,sha256,document_type,created_at FROM private_evidence_files
     WHERE entity_type='statutory_text' AND entity_id=? AND owner_user_id=? AND original_name=?
     ORDER BY version DESC LIMIT 1 ${lock?'FOR UPDATE':''}`,[doc.id,doc.client_user_id,pageName(page)]);
  return reading;
}

// Keep the original page and every checked transcript immutable. Only the
// latest decision for each page can block approval of that document version.
export async function unreadablePage(db,documentId) {
  const [[record]]=await db.execute(
    `SELECT f.original_name FROM private_evidence_files f
      WHERE f.entity_type='statutory_text' AND f.entity_id=? AND f.document_type='unreadable'
        AND NOT EXISTS (SELECT 1 FROM private_evidence_files newer WHERE newer.entity_type=f.entity_type
          AND newer.entity_id=f.entity_id AND newer.original_name=f.original_name AND newer.version>f.version)
      LIMIT 1`,[documentId]);
  return record?.original_name?.match(/^page-(\d+)\.txt$/)?.[1] || (record?'unknown':null);
}

async function audit(db,req,doc,event,details) {
  await db.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
    [req.user.id,doc.client_user_id,'document.'+event,JSON.stringify({documentId:doc.id,...details}),req.requestId]);
}

// Mounted under the authenticated document-files router.
router.get('/:id/reading',requireRole('admin','client'),async(req,res)=>{
  const parsed=query.safeParse(req.query);
  if (!parsed.success) return invalid(res);
  const doc=await loadSource(pool,req);
  if (!doc) return missing(res);
  const {page}=parsed.data;
  if (page!==1 && doc.mime_type!=='application/pdf') return invalid(res);
  res.set('Cache-Control','private, no-store');
  const record=await latest(pool,doc,page);
  if (!record) return res.json({data:{page,version:0}});
  const bytes=await checkedFile(record);
  if (!bytes) return unavailable(res);
  await audit(pool,req,doc,'reading_viewed',{page,version:record.version});
  res.json({data:{page,version:Number(record.version),method:record.document_type,text:bytes.toString('utf8'),savedAt:record.created_at}});
});

router.put('/:id/reading',requireRole('admin'),requireCsrf,async(req,res)=>{
  const parsed=readingSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res);
  const {page,baseVersion,method,text}=parsed.data;
  const db=await pool.getConnection();
  let key,committing=false;
  try {
    await db.beginTransaction();
    const doc=await loadSource(db,req,true);
    if (!doc) { await db.rollback(); return missing(res); }
    if (page!==1 && doc.mime_type!=='application/pdf') { await db.rollback(); return invalid(res); }
    const previous=await latest(db,doc,page,true);
    if (doc.status!=='pending_review' || Number(previous?.version||0)!==baseVersion) {
      await db.rollback();
      return res.status(409).json({error:{code:'READING_CHANGED',message:'The review changed. Reopen the document to load its current status.'}});
    }
    if (!await checkedFile(doc)) { await db.rollback(); return unavailable(res); }
    const version=baseVersion+1;
    const bytes=Buffer.from(text,'utf8');
    key=await savePrivateObject(bytes,randomUUID()+'.txt','text/plain');
    await db.execute(
      `INSERT INTO private_evidence_files
       (owner_user_id,entity_type,entity_id,storage_key,original_name,document_type,version,mime_type,byte_size,sha256,created_by)
       VALUES (?,'statutory_text',?,?,?,?,?,'text/plain',?,?,?)`,
      [doc.client_user_id,doc.id,key,pageName(page),method,version,bytes.length,digest(bytes),req.user.id]);
    await audit(db,req,doc,'reading_saved',{version,page,method,sourceSha256:doc.sha256});
    committing=true;
    await db.commit();
    res.status(201).json({data:{version,page,method},message:method==='unreadable'?'Page flagged for manual review. Approval is on hold.':'Checked text saved. The original file and validity dates are unchanged.'});
  } catch(error) {
    await db.rollback();
    if (key && !committing) await removePrivateObject(key);
    throw error;
  } finally { db.release(); }
});

export default router;
