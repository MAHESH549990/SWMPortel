import { Router } from 'express';
import { executeQuery, pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';

const router = Router();
router.use(requireUser, requireRole('admin'));
const validDate = (value) => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value; };
const businessDateBoundary = (date) => {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCMinutes(utc.getUTCMinutes() - 330);
  return utc.toISOString().slice(0, 19).replace('T', ' ');
};
function filtersFrom(query) {
  const { dateFrom = '', dateTo = '', clientId = '', facilityId = '', categoryId = '', section = 'all', q = '', documentDateMode = 'validity' } = query;
  if ((dateFrom && !validDate(dateFrom)) || (dateTo && !validDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) throw Object.assign(new Error('Use a valid date range in YYYY-MM-DD order.'), { status: 422 });
  for (const [name, value] of [['clientId', clientId], ['facilityId', facilityId], ['categoryId', categoryId]]) if (value && (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) throw Object.assign(new Error(`Choose a valid ${name.replace('Id', '')}.`), { status: 422 });
  if (!['all', 'daily-log', 'pickup', 'statutory-document', 'documentary-evidence', 'mrf-movement'].includes(section)) throw Object.assign(new Error('Choose a supported evidence section.'), { status: 422 });
  if (!['validity', 'uploaded'].includes(documentDateMode)) throw Object.assign(new Error('Choose validity or upload date for statutory documents.'), { status: 422 });
  return { dateFrom, dateTo, clientId: clientId ? Number(clientId) : null, facilityId: facilityId ? Number(facilityId) : null, categoryId: categoryId ? Number(categoryId) : null, section, q: String(q).trim().slice(0, 120), documentDateMode };
}
function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
const timestampBounds = ({ dateFrom, dateTo }, column) => ({
  sql: `${dateFrom ? ` AND ${column} >= ?` : ''}${dateTo ? ` AND ${column} < ?` : ''}`,
  params: [...(dateFrom ? [businessDateBoundary(dateFrom)] : []), ...(dateTo ? [businessDateBoundary(new Date(new Date(`${dateTo}T00:00:00Z`).valueOf() + 86400000).toISOString().slice(0, 10))] : [])],
});
const dateBounds = ({ dateFrom, dateTo }, column) => ({ sql: `${dateFrom ? ` AND ${column} >= ?` : ''}${dateTo ? ` AND ${column} <= ?` : ''}`, params: [...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])] });

router.get('/filters', async (_req, res, next) => {
  try {
    const [[clients], [facilities], [categories]] = await Promise.all([
      executeQuery("SELECT id,name,email FROM users WHERE role='client' ORDER BY name LIMIT 500"),
      executeQuery("SELECT id,facility_name AS facilityName,status FROM mrf_facilities ORDER BY facility_name"),
      executeQuery('SELECT id,name FROM waste_categories WHERE enabled=1 ORDER BY name'),
    ]);
    res.json({ data: { clients, facilities, categories } });
  } catch (error) { next(error); }
});

async function readEvidence(filters, { offset = 0, limit = 50 } = {}) {
  const { dateFrom, dateTo, clientId, facilityId, categoryId, section, q, documentDateMode } = filters;
  const like = q ? `%${q}%` : null;
  const fetchLimit = offset + limit + 1;
  const jobs = [];
  if ((section === 'all' || section === 'daily-log') && !facilityId) {
    const dates = dateBounds(filters, 'l.measured_on');
    jobs.push(executeQuery(`SELECT 'daily-log' AS section, l.id AS recordId, l.measured_on AS recordDate, l.client_user_id AS clientId, u.name AS clientName, u.email AS clientEmail, c.id AS categoryId, c.name AS categoryName, CAST(l.measured_weight_kg AS CHAR) AS quantityKg, 'measured' AS status, l.notes AS details, l.created_at AS createdAt, NULL AS evidenceUrl
      FROM client_daily_waste_logs l JOIN users u ON u.id=l.client_user_id JOIN client_waste_disclosures d ON d.id=l.disclosure_id JOIN waste_categories c ON c.id=d.category_id
      WHERE 1=1${dates.sql}${clientId ? ' AND l.client_user_id=?' : ''}${categoryId ? ' AND c.id=?' : ''}${like ? ' AND (u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ? OR CAST(l.id AS CHAR) LIKE ?)' : ''}
      ORDER BY l.measured_on DESC, l.id DESC LIMIT ${fetchLimit}`, [...dates.params, ...(clientId ? [clientId] : []), ...(categoryId ? [categoryId] : []), ...(like ? [like, like, like, like] : [])]));
  }
  if ((section === 'all' || section === 'pickup') && !facilityId) {
    const dates = timestampBounds(filters, 'COALESCE(s.submitted_at,p.requested_at)');
    jobs.push(executeQuery(`SELECT 'pickup' AS section, p.id AS recordId, COALESCE(s.submitted_at,p.requested_at) AS recordDate, p.client_user_id AS clientId, u.name AS clientName, u.email AS clientEmail, c.id AS categoryId, c.name AS categoryName, CAST(COALESCE(a.collected_weight_kg,a.requested_weight_kg) AS CHAR) AS quantityKg, CONCAT(p.status, ' / ', COALESCE(s.review_status,'no driver report'), ' / ', COALESCE(s.client_confirmation_status,'not confirmed')) AS status, CONCAT('GPS ',COALESCE(s.gps_check,'not recorded'),'; photo ',COALESCE(s.photo_status,'not recorded'),'; vendor ',COALESCE(s.vendor_name,'—'),'; review ',COALESCE(s.review_remarks,''),'; client note ',COALESCE(s.client_confirmation_remarks,''),'; ',COALESCE(s.notes,'')) AS details, p.requested_at AS createdAt, CASE WHEN ph.id IS NULL THEN NULL ELSE CONCAT('/api/v1/pickup-evidence/',p.id,'/photo') END AS evidenceUrl
      FROM pickups p JOIN users u ON u.id=p.client_user_id JOIN pickup_log_allocations a ON a.pickup_id=p.id JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id JOIN client_waste_disclosures wd ON wd.id=l.disclosure_id JOIN waste_categories c ON c.id=wd.category_id LEFT JOIN pickup_driver_submissions s ON s.pickup_id=p.id LEFT JOIN pickup_photos ph ON ph.pickup_id=p.id
      WHERE 1=1${dates.sql}${clientId ? ' AND p.client_user_id=?' : ''}${categoryId ? ' AND c.id=?' : ''}${like ? ' AND (u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ? OR CAST(p.id AS CHAR) LIKE ?)' : ''}
      ORDER BY recordDate DESC,p.id DESC LIMIT ${fetchLimit}`, [...dates.params, ...(clientId ? [clientId] : []), ...(categoryId ? [categoryId] : []), ...(like ? [like, like, like, like] : [])]));
  }
  if ((section === 'all' || section === 'statutory-document') && !facilityId && !categoryId) {
    const dates = documentDateMode === 'uploaded' ? timestampBounds(filters, 'd.created_at') : { sql: `${dateFrom ? ' AND (d.valid_until IS NULL OR d.valid_until >= ?)' : ''}${dateTo ? ' AND (d.valid_from IS NULL OR d.valid_from <= ?)' : ''}`, params: [...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])] };
    jobs.push(executeQuery(`SELECT 'statutory-document' AS section, d.id AS recordId, ${documentDateMode === 'uploaded' ? 'd.created_at' : 'COALESCE(d.valid_from,d.created_at)'} AS recordDate, d.client_user_id AS clientId, u.name AS clientName, u.email AS clientEmail, NULL AS categoryId, d.document_type AS categoryName, NULL AS quantityKg, CONCAT(d.status,' · validity ',COALESCE(CAST(d.valid_from AS CHAR),'unknown'),' to ',COALESCE(CAST(d.valid_until AS CHAR),'open')) AS status, CONCAT(d.document_name,'; version ',d.version,'; ',d.byte_size,' bytes') AS details, d.created_at AS createdAt, CONCAT('/api/v1/document-files/',d.id) AS evidenceUrl
      FROM client_statutory_documents d JOIN users u ON u.id=d.client_user_id WHERE 1=1${dates.sql}${clientId ? ' AND d.client_user_id=?' : ''}${like ? ' AND (u.name LIKE ? OR u.email LIKE ? OR d.document_type LIKE ? OR d.document_name LIKE ? OR CAST(d.id AS CHAR) LIKE ?)' : ''}
      ORDER BY recordDate DESC,d.id DESC LIMIT ${fetchLimit}`, [...dates.params, ...(clientId ? [clientId] : []), ...(like ? [like, like, like, like, like] : [])]));
  }
  if ((section === 'all' || section === 'documentary-evidence') && !facilityId) {
    const dates = dateBounds(filters, 'e.evidence_date');
    jobs.push(executeQuery(`SELECT 'documentary-evidence' AS section,e.id AS recordId,e.evidence_date AS recordDate,e.client_user_id AS clientId,u.name AS clientName,u.email AS clientEmail,c.id AS categoryId,c.name AS categoryName,CAST(e.quantity_kg AS CHAR) AS quantityKg,CONCAT(e.status,' · version ',e.version) AS status,CONCAT('Recycler ',e.recycler_name,'; PCB ',COALESCE(e.pcb_registration,'not recorded'),'; weighbridge ',COALESCE(e.weighbridge_slip_number,'not recorded'),'; GST invoice ',COALESCE(e.gst_invoice_number,'not recorded'),'; e-way bill ',COALESCE(e.eway_bill_number,'not recorded'),'; review ',COALESCE(e.review_remarks,'')) AS details,e.created_at AS createdAt,CASE WHEN EXISTS (SELECT 1 FROM private_evidence_files f WHERE f.entity_type='client_documentary_evidence' AND f.entity_id=e.id) THEN CONCAT('/api/v1/evidence-files/',(SELECT f.id FROM private_evidence_files f WHERE f.entity_type='client_documentary_evidence' AND f.entity_id=e.id ORDER BY f.id LIMIT 1)) ELSE NULL END AS evidenceUrl
      FROM client_documentary_evidence e JOIN users u ON u.id=e.client_user_id JOIN waste_categories c ON c.id=e.category_id WHERE 1=1${dates.sql}${clientId ? ' AND e.client_user_id=?' : ''}${categoryId ? ' AND c.id=?' : ''}${like ? ' AND (u.name LIKE ? OR u.email LIKE ? OR c.name LIKE ? OR e.recycler_name LIKE ? OR e.weighbridge_slip_number LIKE ? OR e.gst_invoice_number LIKE ? OR e.eway_bill_number LIKE ? OR CAST(e.id AS CHAR) LIKE ?)' : ''}
      ORDER BY e.evidence_date DESC,e.id DESC LIMIT ${fetchLimit}`, [...dates.params, ...(clientId ? [clientId] : []), ...(categoryId ? [categoryId] : []), ...(like ? Array(8).fill(like) : [])]));
  }
  if (section === 'all' || section === 'mrf-movement') {
    const dates = timestampBounds(filters, 'm.created_at');
    const clientAttributionJoins = clientId ? ' LEFT JOIN mrf_dispatch_allocations da ON da.dispatch_movement_id=m.id LEFT JOIN mrf_inventory_movements lot ON lot.id=da.receipt_movement_id LEFT JOIN pickups lp ON lp.id=lot.pickup_id LEFT JOIN users lpUser ON lpUser.id=lp.client_user_id' : '';
    const clientAttribution = clientId ? " AND ((m.movement_type='receipt' AND p.client_user_id=?) OR (m.movement_type='dispatch' AND lp.client_user_id=?))" : '';
    const clientName = clientId ? "COALESCE(src.name,lpUser.name,CONCAT('Recipient: ',m.counterparty),'Unattributed source')" : "COALESCE(src.name,CASE WHEN m.movement_type='dispatch' THEN CONCAT('Recipient: ',m.counterparty) ELSE 'Unattributed source' END)";
    const mrfSearchSource = clientId ? "COALESCE(src.name,lpUser.name,m.counterparty,'')" : "COALESCE(src.name,m.counterparty,'')";
    const clientAttributionId = clientId ? 'COALESCE(p.client_user_id,lp.client_user_id)' : 'p.client_user_id';
    const clientEmail = clientId ? 'COALESCE(src.email,lpUser.email)' : 'src.email';
    const quantity = clientId ? "CASE WHEN m.movement_type='dispatch' THEN da.quantity_kg ELSE m.quantity_kg END" : 'm.quantity_kg';
    const sourcePickupDetails = clientId ? "COALESCE(CAST(m.pickup_id AS CHAR),CAST(lot.pickup_id AS CHAR),'—')" : "COALESCE(CAST(m.pickup_id AS CHAR),'—')";
    const sourceLotDetails = clientId ? "COALESCE(CAST(lot.id AS CHAR),'—')" : "COALESCE((SELECT GROUP_CONCAT(CONCAT('lot #',a.receipt_movement_id,' / pickup #',COALESCE(CAST(r.pickup_id AS CHAR),'?')) ORDER BY a.id SEPARATOR ', ') FROM mrf_dispatch_allocations a JOIN mrf_inventory_movements r ON r.id=a.receipt_movement_id WHERE a.dispatch_movement_id=m.id),'—')";
    jobs.push(executeQuery(`SELECT 'mrf-movement' AS section, m.id AS recordId, m.created_at AS recordDate, ${clientAttributionId} AS clientId, ${clientName} AS clientName, ${clientEmail} AS clientEmail, c.id AS categoryId, c.name AS categoryName, CAST(${quantity} AS CHAR) AS quantityKg, m.movement_type AS status, CONCAT('facility ',f.facility_name,'; pickup ',${sourcePickupDetails},'; source lots ',${sourceLotDetails},'; counterparty ',COALESCE(m.counterparty,'—'),'; ref ',COALESCE(m.reference_number,'—'),
        CASE WHEN m.movement_type<>'dispatch' THEN '' WHEN de.authorization_id IS NULL THEN ' · authorization proof missing'
          ELSE CONCAT(' · approval #',de.authorization_id,' · PCB ',o.pcb_authorization,' · slip ',o.weighbridge_slip_number,
            ' · e-way bill ',o.eway_bill_number,' · vehicle ',o.vehicle_number) END, ' ',COALESCE(m.remarks,'')) AS details,
        m.created_at AS createdAt, CONCAT('/api/v1/admin/mrf/proofs/',de.proof_file_id) AS evidenceUrl
      FROM mrf_inventory_movements m JOIN mrf_facilities f ON f.id=m.facility_id JOIN waste_categories c ON c.id=m.category_id LEFT JOIN pickups p ON p.id=m.pickup_id LEFT JOIN users src ON src.id=p.client_user_id
        LEFT JOIN mrf_operations o ON o.id=m.operation_id LEFT JOIN mrf_dispatch_evidence de ON de.movement_id=m.id ${clientAttributionJoins}
      WHERE 1=1${dates.sql}${facilityId ? ' AND m.facility_id=?' : ''}${categoryId ? ' AND m.category_id=?' : ''}${clientAttribution}${like ? ` AND (${mrfSearchSource} LIKE ? OR f.facility_name LIKE ? OR c.name LIKE ? OR CAST(m.id AS CHAR) LIKE ?
        OR o.invoice_number LIKE ? OR o.weighbridge_slip_number LIKE ? OR o.eway_bill_number LIKE ?
        OR o.vehicle_number LIKE ? OR o.pcb_authorization LIKE ? OR m.counterparty LIKE ?)` : ''}
      ORDER BY m.created_at DESC,m.id DESC LIMIT ${fetchLimit}`, [...dates.params, ...(facilityId ? [facilityId] : []), ...(categoryId ? [categoryId] : []), ...(clientId ? [clientId,clientId] : []), ...(like ? Array(10).fill(like) : [])]));
  }
  const results = await Promise.all(jobs);
  const merged = results.flatMap(([rows]) => rows).sort((a, b) => Date.parse(b.recordDate) - Date.parse(a.recordDate) || Number(b.recordId) - Number(a.recordId));
  return { records: merged.slice(offset, offset + limit), hasMore: merged.length > offset + limit, nextOffset: offset + limit };
}

router.get('/evidence', async (req, res, next) => {
  try {
    const filters = filtersFrom(req.query);
    const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 5000) return res.status(422).json({ error: { code: 'INVALID_EVIDENCE_OFFSET', message: 'Evidence paging offset must be between 0 and 5,000.' } });
    const page = await readEvidence(filters, { offset, limit: 50 });
    res.json({ data: { ...page, filters, sections: { 'daily-log': 'Measured generation', pickup: 'Pickup chain of custody', 'statutory-document': 'Statutory documents', 'documentary-evidence': 'Form 5 documentary evidence', 'mrf-movement': 'MRF movements' }, limit: 50 } });
  } catch (error) { next(error); }
});

router.post('/evidence/export.csv', requireCsrf, async (req, res, next) => {
  try {
    const filters = filtersFrom(req.query);
    const { records, hasMore } = await readEvidence(filters, { offset: 0, limit: 5000 });
    await executeQuery('INSERT INTO audit_events (actor_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?)', [req.user.id, 'evidence.csv_exported', JSON.stringify({ filters, rowCount: records.length, truncated: hasMore }), req.requestId]);
    const headers = ['Section','Record ID','Record date','Client / source','Client email','Waste stream / document type','Quantity kg','Status','Details','Private evidence path'];
    const rows = records.map((item) => [item.section,item.recordId,item.recordDate,item.clientName,item.clientEmail,item.categoryName,item.quantityKg,item.status,item.details,item.evidenceUrl]);
    if (hasMore) rows.push(['Export truncated','The export limit is 5,000 records. Narrow your filters for additional results.']);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="swm-evidence-register.csv"');
    res.send(`\uFEFF${[headers,...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`);
  } catch (error) { next(error); }
});

router.get('/reports/overview', async (_req, res, next) => {
  try {
    const [[summary]] = await executeQuery(`SELECT
      (SELECT CAST(COALESCE(SUM(measured_weight_kg),0) AS CHAR) FROM client_daily_waste_logs) AS generatedKg,
      (SELECT CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id JOIN pickup_log_allocations a ON a.pickup_id=p.id WHERE p.status='completed' AND s.client_confirmation_status='confirmed') AS collectedKg,
      (SELECT CAST(COALESCE(SUM(quantity_kg),0) AS CHAR) FROM mrf_inventory_movements WHERE movement_type='receipt') AS receivedKg,
      (SELECT CAST(COALESCE(SUM(quantity_kg),0) AS CHAR) FROM mrf_inventory_movements WHERE movement_type='dispatch') AS dispatchedKg,
      (SELECT CAST(COALESCE(SUM(CASE WHEN stock_effect='in' THEN quantity_kg WHEN stock_effect='out' THEN -quantity_kg ELSE CASE WHEN movement_type IN ('receipt','adjustment_in','processing_in') THEN quantity_kg ELSE -quantity_kg END END),0) AS CHAR) FROM mrf_inventory_movements) AS closingKg,
      (SELECT CAST(COALESCE(SUM(quantity_kg),0) AS CHAR) FROM mrf_inventory_movements WHERE movement_type='processing_in') AS recoveredKg,
      (SELECT CAST(COALESCE(SUM(m.quantity_kg),0) AS CHAR) FROM mrf_inventory_movements m JOIN mrf_operations o ON o.id=m.operation_id WHERE o.transaction_type='rejection_post_acceptance' AND m.stock_effect='out') AS postAcceptanceRejectedKg,
      (SELECT CAST(COALESCE(SUM(loss_kg),0) AS CHAR) FROM mrf_operations WHERE transaction_type='processing') AS processingLossKg`);
    res.json({ data: { quantitiesKg: summary } });
  } catch (error) { next(error); }
});

router.get('/reports/summary', async (req, res, next) => {
  try {
    const filters = filtersFrom({ ...req.query, section: 'all' });
    const range = timestampBounds(filters, 'm.created_at');
    const operationRange = timestampBounds(filters, 'o.created_at');
    const logRange = dateBounds(filters, 'l.measured_on');
    const pickupRange = timestampBounds(filters, 'COALESCE(s.client_confirmed_at,p.requested_at)');
    const clientLogClause = filters.clientId ? ' AND l.client_user_id=?' : '';
    const clientPickupClause = filters.clientId ? ' AND p.client_user_id=?' : '';
    const categoryClause = filters.categoryId ? ' AND l.disclosure_id IN (SELECT id FROM client_waste_disclosures WHERE category_id=?)' : '';
    const movementFilters = (alias) => `${filters.facilityId ? ` AND ${alias}.facility_id=?` : ''}${filters.categoryId ? ` AND ${alias}.category_id=?` : ''}`;
    const movementParams = [...(filters.facilityId?[filters.facilityId]:[]),...(filters.categoryId?[filters.categoryId]:[])];
    const receiptClient = filters.clientId ? ' AND EXISTS (SELECT 1 FROM pickups rp WHERE rp.id=m.pickup_id AND rp.client_user_id=?)' : '';
    const dispatchClient = filters.clientId ? ' JOIN mrf_dispatch_allocations da ON da.dispatch_movement_id=m.id JOIN mrf_inventory_movements lot ON lot.id=da.receipt_movement_id JOIN pickups cp ON cp.id=lot.pickup_id' : '';
    const dispatchClientWhere = filters.clientId ? ' AND cp.client_user_id=?' : '';
    const dispatchSum = filters.clientId ? `SELECT CAST(COALESCE(SUM(da.quantity_kg),0) AS CHAR) AS amount FROM mrf_inventory_movements m${dispatchClient} WHERE m.movement_type='dispatch'${range.sql}${movementFilters('m')}${dispatchClientWhere}` : `SELECT CAST(COALESCE(SUM(m.quantity_kg),0) AS CHAR) AS amount FROM mrf_inventory_movements m WHERE m.movement_type='dispatch'${range.sql}${movementFilters('m')}`;
    const receiptSum = `SELECT CAST(COALESCE(SUM(m.quantity_kg),0) AS CHAR) AS amount FROM mrf_inventory_movements m WHERE m.movement_type='receipt'${range.sql}${movementFilters('m')}${receiptClient}`;
    const clientBalance = (cutoff, zeroWhenNoCutoff = false) => {
      if (zeroWhenNoCutoff && !cutoff) return { sql: 'SELECT CAST(0 AS CHAR) AS amount', params: [] };
      if (!filters.clientId) return { sql: `SELECT CAST(COALESCE(SUM(CASE WHEN m.stock_effect='in' THEN m.quantity_kg WHEN m.stock_effect='out' THEN -m.quantity_kg ELSE CASE WHEN m.movement_type IN ('receipt','adjustment_in','processing_in') THEN m.quantity_kg ELSE -m.quantity_kg END END),0) AS CHAR) AS amount FROM mrf_inventory_movements m WHERE 1=1${cutoff ? ' AND m.created_at < ?' : ''}${movementFilters('m')}`, params: [...(cutoff ? [cutoff] : []), ...movementParams] };
      const receiptTime = cutoff ? ' AND r.created_at < ?' : '';
      const dispatchTime = cutoff ? ' AND d.created_at < ?' : '';
      return { sql: `SELECT CAST((COALESCE((SELECT SUM(r.quantity_kg) FROM mrf_inventory_movements r JOIN pickups rp ON rp.id=r.pickup_id WHERE r.movement_type='receipt' AND rp.client_user_id=?${movementFilters('r')}${receiptTime}),0) - COALESCE((SELECT SUM(a.quantity_kg) FROM mrf_dispatch_allocations a JOIN mrf_inventory_movements d ON d.id=a.dispatch_movement_id JOIN mrf_inventory_movements r ON r.id=a.receipt_movement_id JOIN pickups rp ON rp.id=r.pickup_id WHERE d.movement_type='dispatch' AND rp.client_user_id=? AND r.facility_id=d.facility_id AND r.category_id=d.category_id${movementFilters('d')}${dispatchTime}),0)) AS CHAR) AS amount`, params: [filters.clientId,...movementParams,...(cutoff?[cutoff]:[]),filters.clientId,...movementParams,...(cutoff?[cutoff]:[])] };
    };
    const openingCutoff = filters.dateFrom ? businessDateBoundary(filters.dateFrom) : null;
    const closingCutoff = filters.dateTo ? businessDateBoundary(new Date(new Date(`${filters.dateTo}T00:00:00Z`).valueOf()+86400000).toISOString().slice(0,10)) : null;
    const openingQuery = clientBalance(openingCutoff, true);
    const closingQuery = clientBalance(closingCutoff);
    const [generatedRows, collectedRows, receiptRows, dispatchRows, openingRows, closingRows, flowRows, reconciliationRows] = await Promise.all([
      executeQuery(`SELECT CAST(COALESCE(SUM(l.measured_weight_kg),0) AS CHAR) AS amount FROM client_daily_waste_logs l WHERE 1=1${logRange.sql}${clientLogClause}${categoryClause}`, [...logRange.params,...(filters.clientId?[filters.clientId]:[]),...(filters.categoryId?[filters.categoryId]:[])]),
      executeQuery(`SELECT CAST(COALESCE(SUM(a.collected_weight_kg),0) AS CHAR) AS amount FROM pickups p JOIN pickup_driver_submissions s ON s.pickup_id=p.id JOIN pickup_log_allocations a ON a.pickup_id=p.id JOIN client_daily_waste_logs l ON l.id=a.daily_waste_log_id WHERE p.status='completed' AND s.client_confirmation_status='confirmed' AND a.collected_weight_kg IS NOT NULL${pickupRange.sql}${clientPickupClause}${categoryClause}`, [...pickupRange.params,...(filters.clientId?[filters.clientId]:[]),...(filters.categoryId?[filters.categoryId]:[])]),
      executeQuery(receiptSum, [...range.params,...movementParams,...(filters.clientId?[filters.clientId]:[])]),
      executeQuery(dispatchSum, [...range.params,...movementParams,...(filters.clientId?[filters.clientId]:[])]),
      executeQuery(openingQuery.sql, openingQuery.params),
      executeQuery(closingQuery.sql, closingQuery.params),
      executeQuery(`SELECT c.id AS categoryId,c.name AS categoryName,CAST(COALESCE(SUM(CASE WHEN m.stock_effect='in' OR (m.stock_effect IS NULL AND m.movement_type IN ('receipt','adjustment_in','processing_in')) THEN m.quantity_kg ELSE 0 END),0) AS CHAR) AS inwardKg,CAST(COALESCE(SUM(CASE WHEN m.stock_effect='out' OR (m.stock_effect IS NULL AND m.movement_type IN ('dispatch','adjustment_out','processing_out')) THEN m.quantity_kg ELSE 0 END),0) AS CHAR) AS outwardKg FROM waste_categories c LEFT JOIN mrf_inventory_movements m ON m.category_id=c.id${movementFilters('m')}${range.sql}${filters.categoryId?' WHERE c.id=?':''} GROUP BY c.id,c.name ORDER BY c.name`, [...movementParams,...range.params,...(filters.categoryId?[filters.categoryId]:[])]),
      filters.clientId ? Promise.resolve([[], []]) : executeQuery(`SELECT f.id AS facilityId,f.facility_name AS facilityName,c.id AS categoryId,c.name AS categoryName,CAST(COALESCE(l.net_kg,0) AS CHAR) AS ledgerKg,CAST(COALESCE(b.lot_kg,0) AS CHAR) AS sourceLotKg,CAST(COALESCE(l.net_kg,0)-COALESCE(b.lot_kg,0) AS CHAR) AS differenceKg FROM (SELECT DISTINCT facility_id,category_id FROM mrf_inventory_movements) x JOIN mrf_facilities f ON f.id=x.facility_id JOIN waste_categories c ON c.id=x.category_id LEFT JOIN (SELECT facility_id,category_id,SUM(CASE WHEN stock_effect='in' THEN quantity_kg WHEN stock_effect='out' THEN -quantity_kg ELSE CASE WHEN movement_type IN ('receipt','adjustment_in','processing_in') THEN quantity_kg ELSE -quantity_kg END END) AS net_kg FROM mrf_inventory_movements GROUP BY facility_id,category_id) l ON l.facility_id=x.facility_id AND l.category_id=x.category_id LEFT JOIN (SELECT r.facility_id,r.category_id,SUM(r.quantity_kg-COALESCE(a.allocated_kg,0)) AS lot_kg FROM mrf_inventory_movements r LEFT JOIN (SELECT receipt_movement_id,SUM(quantity_kg) AS allocated_kg FROM mrf_dispatch_allocations GROUP BY receipt_movement_id) a ON a.receipt_movement_id=r.id WHERE r.stock_effect='in' OR (r.stock_effect IS NULL AND r.movement_type IN ('receipt','adjustment_in','processing_in')) GROUP BY r.facility_id,r.category_id) b ON b.facility_id=x.facility_id AND b.category_id=x.category_id WHERE (COALESCE(l.net_kg,0)-COALESCE(b.lot_kg,0) <> 0 OR COALESCE(l.net_kg,0)<0 OR COALESCE(b.lot_kg,0)<0)${filters.facilityId?' AND f.id=?':''}${filters.categoryId?' AND c.id=?':''} ORDER BY f.facility_name,c.name`, [...(filters.facilityId?[filters.facilityId]:[]),...(filters.categoryId?[filters.categoryId]:[])]),
    ]);
    const mrfOperationWhere = `${operationRange.sql}${filters.facilityId?' AND o.facility_id=?':''}${filters.categoryId?' AND o.category_id=?':''}`;
    const operationParams = [...operationRange.params,...(filters.facilityId?[filters.facilityId]:[]),...(filters.categoryId?[filters.categoryId]:[])];
    const [recoveredRows, rejectedRows, lossRows] = await Promise.all([
      filters.clientId ? Promise.resolve([[{ amount: null }], []]) : executeQuery(`SELECT CAST(COALESCE(SUM(m.quantity_kg),0) AS CHAR) AS amount FROM mrf_inventory_movements m WHERE m.movement_type='processing_in'${range.sql}${movementFilters('m')}`, [...range.params,...movementParams]),
      filters.clientId ? Promise.resolve([[{ amount: null }], []]) : executeQuery(`SELECT CAST(COALESCE(SUM(m.quantity_kg),0) AS CHAR) AS amount FROM mrf_inventory_movements m JOIN mrf_operations o ON o.id=m.operation_id WHERE o.transaction_type='rejection_post_acceptance' AND m.stock_effect='out'${range.sql}${movementFilters('m')}${filters.clientId?' AND EXISTS (SELECT 1 FROM mrf_dispatch_allocations a JOIN mrf_inventory_movements lot ON lot.id=a.receipt_movement_id JOIN pickups p ON p.id=lot.pickup_id WHERE a.dispatch_movement_id=m.id AND p.client_user_id=?)':''}`, [...range.params,...movementParams,...(filters.clientId?[filters.clientId]:[])]),
      filters.clientId ? Promise.resolve([[{ amount: null }], []]) : executeQuery(`SELECT CAST(COALESCE(SUM(o.loss_kg),0) AS CHAR) AS amount FROM mrf_operations o WHERE o.transaction_type='processing'${mrfOperationWhere}`, operationParams),
    ]);
    const values = [generatedRows[0][0].amount,collectedRows[0][0].amount,receiptRows[0][0].amount,dispatchRows[0][0].amount,openingRows[0][0].amount,closingRows[0][0].amount,recoveredRows[0][0].amount,rejectedRows[0][0].amount,lossRows[0][0].amount];
    const metrics = { generatedKg: values[0], collectedKg: values[1], receivedKg: values[2], dispatchedKg: values[3], openingKg: values[4], closingKg: values[5], recoveredKg: values[6], postAcceptanceRejectedKg: values[7], processingLossKg: values[8] };
    res.json({ data: { filters, quantitiesKg: metrics, materialFlowByCategory: filters.clientId ? [] : flowRows[0], reconciliation: filters.clientId ? [] : reconciliationRows[0], definitions: { generatedKg: 'Sum of Form 3 measurements by measured date.', collectedKg: 'Sum of pickup source weights from completed, client-confirmed pickups in the selected confirmation date window.', receivedKg: 'Accepted MRF receipt movements in the selected IST date window.', dispatchedKg: 'Dispatch quantities in the selected IST date window; when filtering by client, these are lot allocations to that client’s received lots.', recoveredKg: 'Processing output movements in the selected IST date window. Client-specific amounts are unavailable where output cannot be attributed to a single source lot.', postAcceptanceRejectedKg: 'Audited post-acceptance rejection outflows in the selected IST date window. Client-specific amounts are unavailable where source allocation is ambiguous.', processingLossKg: 'Recorded processing loss in the selected IST date window. Client-specific amounts are unavailable where loss cannot be attributed to a single source lot.', openingKg: 'Net MRF ledger balance before the start of the selected date window; zero when no start date is selected.', closingKg: 'Net MRF ledger balance before the day after the selected end date; current balance when no end date is selected.', unsupported: 'A blank value means the metric cannot be attributed safely to one client; facility-wide ledger reconciliation is shown separately.' } } });
  } catch (error) { next(error); }
});

export default router;
