import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { readPrivateDocument } from '../storage/private-documents.js';

const router = Router();
router.use(requireUser);

router.get('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: { code: 'EVIDENCE_FILE_NOT_FOUND', message: 'Evidence attachment was not found.' } });
  try {
    let [[file]] = await pool.execute(
      `SELECT f.id,f.owner_user_id,f.entity_id,f.storage_key,f.original_name,f.mime_type,f.byte_size,e.status
       FROM private_evidence_files f JOIN client_documentary_evidence e ON e.id=f.entity_id
       WHERE f.id=? AND f.entity_type='client_documentary_evidence' LIMIT 1`, [id],
    );
    if (!file && req.user.role === 'admin') {
      [[file]] = await pool.execute(
        `SELECT f.id,f.owner_user_id,f.entity_id,f.storage_key,f.original_name,f.mime_type,f.byte_size,'admin_mrf_record' AS status
         FROM private_evidence_files f
         WHERE f.id=? AND ((f.entity_type='mrf_quality_assessment' AND EXISTS (SELECT 1 FROM mrf_quality_assessments q WHERE q.id=f.entity_id))
           OR (f.entity_type='mrf_recycler_receipt' AND EXISTS (SELECT 1 FROM mrf_recycler_receipts r WHERE r.id=f.entity_id))) LIMIT 1`, [id],
      );
    }
    if (!file && req.user.role === 'supervisor') {
      [[file]] = await pool.execute(
        `SELECT f.id,f.owner_user_id,f.entity_id,f.storage_key,f.original_name,f.mime_type,f.byte_size,'supervisor_mrf_record' AS status
         FROM private_evidence_files f
         WHERE f.id=? AND EXISTS (SELECT 1 FROM user_tab_permissions p WHERE p.user_id=? AND p.tab_key='mrf_operations')
           AND ((f.entity_type='mrf_quality_assessment' AND EXISTS (
             SELECT 1 FROM mrf_quality_assessments q JOIN user_facility_scopes s ON s.facility_id=q.facility_id
             WHERE q.id=f.entity_id AND s.user_id=?))
             OR (f.entity_type='mrf_recycler_receipt' AND EXISTS (
               SELECT 1 FROM mrf_recycler_receipts r JOIN mrf_inventory_movements m ON m.id=r.dispatch_movement_id
               JOIN user_facility_scopes s ON s.facility_id=m.facility_id
               WHERE r.id=f.entity_id AND s.user_id=?))) LIMIT 1`,
        [id, req.user.id, req.user.id, req.user.id],
      );
    }
    const mrfRecord = ['admin_mrf_record', 'supervisor_mrf_record'].includes(file?.status);
    if (!file || (mrfRecord ? !['admin', 'supervisor'].includes(req.user.role) : req.user.role !== 'admin' && (req.user.role !== 'client' || Number(file.owner_user_id) !== Number(req.user.id)))) {
      return res.status(404).json({ error: { code: 'EVIDENCE_FILE_NOT_FOUND', message: 'Evidence attachment was not found.' } });
    }
    const buffer = await readPrivateDocument(file.storage_key);
    await pool.execute(
      'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
      [req.user.id, file.owner_user_id, mrfRecord ? 'mrf.evidence_downloaded' : 'evidence.form5_file_downloaded', JSON.stringify({ evidenceId: Number(file.entity_id), fileId: id, byteSize: Number(file.byte_size), status: file.status }), req.requestId],
    );
    const safeName = String(file.original_name).replace(/[\r\n"\\]/g, '_').slice(0, 170) || 'evidence-file';
    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch (error) { next(error); }
});

export default router;
