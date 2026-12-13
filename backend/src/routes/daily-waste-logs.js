import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { dailyWasteLogSchema } from '../validators/daily-waste-log.js';
import { loadDynamicFieldDefinitions, validateDynamicFieldValues } from '../services/dynamic-fields.js';

import { packLog } from '../services/bags.js';

const router = Router();
router.use(requireUser, requireRole('client'));

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

router.get('/me/daily-waste-logs', async (req, res, next) => {
  try {
    const [[logs], [fields], [bagTypes], [bags]] = await Promise.all([pool.execute(
      `SELECT l.id, l.disclosure_id, l.measured_on, l.measured_weight_kg, l.moisture_percent, l.notes, l.custom_fields, l.custom_fields_version, l.created_at,
        c.name AS category_name
       FROM client_daily_waste_logs l
       JOIN client_waste_disclosures d ON d.id=l.disclosure_id
       JOIN waste_categories c ON c.id=d.category_id
       WHERE l.client_user_id=? ORDER BY l.measured_on DESC, l.id DESC LIMIT 100`,
      [req.user.id],
    ), pool.execute("SELECT field_key,label,field_type,is_required,options,schema_version FROM dynamic_field_definitions WHERE form_key='form3' AND active=1 ORDER BY sort_order,id LIMIT 40"),
      pool.execute('SELECT id,category_id,colour,capacity_kg,supply_mode,issued,used,damaged FROM waste_bag_types WHERE client_user_id=? AND active=1', [req.user.id]),
      pool.execute(`SELECT b.id,b.log_id,b.net_kg,b.pickup_id,RIGHT(b.label_code,6) AS suffix FROM waste_bags b
        JOIN (SELECT id FROM client_daily_waste_logs WHERE client_user_id=? ORDER BY measured_on DESC,id DESC LIMIT 100) l ON l.id=b.log_id ORDER BY b.id`, [req.user.id]),
    ]);
    res.json({ data: { bagTypes, fields: fields.map((field) => ({ ...field, isRequired: Boolean(field.is_required), schemaVersion: Number(field.schema_version), options: typeof field.options === 'string' ? JSON.parse(field.options) : field.options || [] })), logs: logs.map((row) => ({
      ...row,
      bags: bags.filter(bag => bag.log_id === row.id),
      id: Number(row.id),
      disclosureId: Number(row.disclosure_id),
      measuredWeightKg: Number(row.measured_weight_kg),
      moisturePercent: row.moisture_percent == null ? null : Number(row.moisture_percent),
      customFields: typeof row.custom_fields === 'string' ? JSON.parse(row.custom_fields) : row.custom_fields || {},
      customFieldsVersion: Number(row.custom_fields_version || 1),
    })) } });
  } catch (error) { next(error); }
});

router.post('/me/daily-waste-logs', requireCsrf, async (req, res, next) => {
  const parsed = dailyWasteLogSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({
    error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Check the daily waste record.' },
  });
  if (parsed.data.measuredOn > todayInIndia()) return res.status(422).json({
    error: { code: 'FUTURE_LOG_DATE', message: 'A measured waste record cannot be dated in the future.' },
  });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const definitions = await loadDynamicFieldDefinitions(connection, 'form3');
    const custom = validateDynamicFieldValues(definitions, parsed.data.customFields || {});
    if (custom.error) { await connection.rollback(); return res.status(422).json({ error: { code: 'INVALID_CUSTOM_FIELDS', message: custom.error } }); }
    const [[disclosure]] = await connection.execute(
      "SELECT id,category_id FROM client_waste_disclosures WHERE id=? AND client_user_id=? AND status='approved' FOR UPDATE",
      [parsed.data.disclosureId, req.user.id],
    );
    if (!disclosure) {
      await connection.rollback();
      return res.status(422).json({ error: { code: 'DISCLOSURE_NOT_APPROVED', message: 'Choose one of your approved waste streams before recording a daily measurement.' } });
    }
    const [result] = await connection.execute(
      `INSERT INTO client_daily_waste_logs
        (client_user_id, disclosure_id, measured_on, measured_weight_kg, moisture_percent, notes, recorded_by, custom_fields, custom_fields_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, disclosure.id, parsed.data.measuredOn, parsed.data.measuredWeightKg,
        parsed.data.moisturePercent ?? null, parsed.data.notes || null, req.user.id, JSON.stringify(custom.values), custom.schemaVersion],
    );
    const packing = await packLog(connection, req.user.id, disclosure.category_id, result.insertId, parsed.data);
    await connection.execute(
      'INSERT INTO audit_events (actor_user_id, target_user_id, event_type, details, request_id) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, req.user.id, 'waste.daily_log_recorded', JSON.stringify({ logId: Number(result.insertId), disclosureId: Number(disclosure.id), packing }), req.requestId],
    );
    await connection.commit();
    res.status(201).json({ data: { id: Number(result.insertId), packing }, message: packing ? 'Measurement saved. Open Bag register to print the labels.' : 'Daily waste measurement recorded.' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

export default router;
