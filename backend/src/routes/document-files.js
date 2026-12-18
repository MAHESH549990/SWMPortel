import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import readingRoutes, { checkedFile } from './document-readings.js';

const router = Router();
router.use(requireUser);
router.use(readingRoutes);
router.get('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ error: { code: 'DOCUMENT_NOT_FOUND', message: 'Document file was not found.' } });
  try {
    const [[document]] = await pool.execute('SELECT id, client_user_id, document_name, storage_key, mime_type, byte_size, sha256 FROM client_statutory_documents WHERE id=? LIMIT 1', [id]);
    if (!document || (req.user.role !== 'admin' && (req.user.role !== 'client' || Number(document.client_user_id) !== Number(req.user.id)))) return res.status(404).json({ error: { code: 'DOCUMENT_NOT_FOUND', message: 'Document file was not found.' } });
    const file = await checkedFile(document);
    if (!file) return res.status(409).json({error:{code:'SOURCE_UNAVAILABLE',message:'The original file could not be verified. Ask your administrator to check storage.'}});
    await pool.execute('INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)', [req.user.id, document.client_user_id, 'document.statutory_downloaded', JSON.stringify({ documentId: id }), req.requestId]);
    const safeName = `${String(document.document_name).replace(/[\r\n"\\]/g, '_').slice(0, 140) || 'statutory-document'}.${document.storage_key.split('.').at(-1)}`;
    res.setHeader('Content-Length', file.length);
    res.attachment(safeName);
    res.setHeader('Content-Type', document.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file);
  } catch (error) { next(error); }
});
export default router;
