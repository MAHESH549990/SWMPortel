import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { requireRole } from '../middleware/authorization.js';
import { BagError, checkStockLevel, preciseWeight } from '../services/bags.js';

const router = Router();
router.use(requireUser, requireRole('admin', 'client'));
const id = z.number().int().positive();
const day = z.object({
  date: z.iso.date(),
  clientId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().positive().max(1000000).default(1),
}).strict();

router.get('/', async (req, res) => {
  const parsed = day.safeParse(req.query);
  if (!parsed.success) throw new BagError('Choose a valid register date and page.');
  const { date, page, clientId } = parsed.data;
  const admin = req.user.role === 'admin';
  if (!admin && clientId && clientId !== Number(req.user.id)) throw new BagError('Register unavailable.', 403);
  const owner = admin ? clientId : req.user.id;
  const filter = owner ? ' AND t.client_user_id=?' : '';
  const args = owner ? [owner] : [];
  const start = new Date(date + 'T00:00:00+05:30');
  const end = new Date(start.getTime() + 86400000);
  const [ [rules], [clients], [categories], [bags], [summary], [collected], [events] ] = await Promise.all([
    pool.execute(`SELECT t.*,c.name AS category,u.name AS client FROM waste_bag_types t
      JOIN waste_categories c ON c.id=t.category_id JOIN users u ON u.id=t.client_user_id
      WHERE 1=1${filter} ORDER BY u.name,c.name,t.id`, args),
    admin ? pool.query("SELECT id,name FROM users WHERE role='client' AND status='active' ORDER BY name,id") : [[]],
    admin ? pool.query('SELECT id,name FROM waste_categories WHERE enabled=1 ORDER BY name') : [[]],
    pool.execute(`SELECT b.id,b.type_id,b.label_code,b.log_id,b.net_kg,b.pickup_id,b.created_at,
        (SELECT s.stage FROM waste_bag_stamps s WHERE s.bag_id=b.id ORDER BY s.id DESC LIMIT 1) AS stage
      FROM waste_bags b JOIN waste_bag_types t ON t.id=b.type_id
      JOIN client_daily_waste_logs l ON l.id=b.log_id
      WHERE l.measured_on=?${filter} ORDER BY b.id DESC LIMIT 100 OFFSET ${(page-1)*100}`, [date,...args]),
    pool.execute(`SELECT b.type_id,COUNT(*) AS packed,SUM(b.net_kg) AS kg,
        SUM(CASE WHEN b.pickup_id IS NULL THEN 1 ELSE 0 END) AS unassigned
      FROM waste_bags b JOIN waste_bag_types t ON t.id=b.type_id
      JOIN client_daily_waste_logs l ON l.id=b.log_id
      WHERE l.measured_on=?${filter} GROUP BY b.type_id`, [date,...args]),
    pool.execute(`SELECT b.type_id,COUNT(DISTINCT b.id) AS collected FROM waste_bag_stamps s
      JOIN waste_bags b ON b.id=s.bag_id JOIN waste_bag_types t ON t.id=b.type_id
      WHERE s.stage='collected' AND s.created_at>=? AND s.created_at<?${filter} GROUP BY b.type_id`, [start,end,...args]),
    pool.execute(`SELECT e.id,e.type_id,e.action,e.quantity,e.reason,e.created_at,e.log_id,
        CASE WHEN e.action='packed' THEN CEIL(l.measured_weight_kg/t.capacity_kg) END AS minimum_bags
      FROM waste_bag_events e JOIN waste_bag_types t ON t.id=e.type_id
      LEFT JOIN client_daily_waste_logs l ON l.id=e.log_id
      WHERE e.created_at>=? AND e.created_at<?${filter} ORDER BY e.id DESC LIMIT 100`, [start,end,...args]),
  ]);
  res.json({ data: { rules, clients, categories, bags, summary, collected, events, page } });
});

router.get('/:bagId/stamps', async (req, res) => {
  const bagId = Number(req.params.bagId);
  if (!id.safeParse(bagId).success) throw new BagError('Invalid bag number.');
  const admin = req.user.role === 'admin';
  const [stamps] = await pool.execute(`SELECT s.stage,s.created_at,s.pickup_id,u.role${admin ? ',u.name' : ''}
    FROM waste_bag_stamps s JOIN users u ON u.id=s.actor_id JOIN waste_bags b ON b.id=s.bag_id
    JOIN waste_bag_types t ON t.id=b.type_id WHERE b.id=?${admin ? '' : ' AND t.client_user_id=?'} ORDER BY s.id`,
    admin ? [bagId] : [bagId, req.user.id]);
  if (!stamps.length) throw new BagError('Bag not found.', 404);
  res.json({ data: { stamps } });
});

const typeSchema = z.object({
  clientId: id, categoryId: id,
  colour: z.string().trim().min(1).max(48).regex(/^[\p{L}\p{M}][\p{L}\p{M}\d /-]*$/u),
  capacityKg: preciseWeight.refine(n => n < 1e7),
  supplyMode: z.enum(['issued','self']),
  reorderAt: z.number().int().min(0).max(1000000).default(0),
}).strict();

const movementSchema = z.object({
  typeId: id,
  action: z.enum(['issued','damaged','enabled','disabled']),
  quantity: z.number().int().min(0).max(1000000),
  reason: z.string().trim().min(2).max(300),
  reference: z.uuid(),
}).strict();

function mutate(schema, handle) {
  return async (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new BagError('Check the bag type, quantity and reason.');
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      const result = await handle(db, parsed.data, req.user);
      await db.execute('INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id) VALUES (?,?,?,?,?)',
        [req.user.id, result.clientId, 'bag.' + result.action, JSON.stringify(result), req.requestId]);
      await db.commit();
      res.status(201).json({ data: result });
    } catch (error) {
      await db.rollback();
      if (error.code === 'ER_DUP_ENTRY') throw new BagError('Already recorded. Refresh the register before retrying.', 409);
      throw error;
    } finally { db.release(); }
  };
}

router.post('/types', requireRole('admin'), requireCsrf, mutate(typeSchema, async (db, input) => {
  const { clientId, categoryId, colour, capacityKg, supplyMode, reorderAt } = input;
  const [[target]] = await db.execute(`SELECT u.id FROM users u JOIN waste_categories c ON c.id=? AND c.enabled=1
    WHERE u.id=? AND u.role='client' AND u.status='active' FOR UPDATE`, [categoryId, clientId]);
  if (!target) throw new BagError('Choose an active client and category.');
  const [row] = await db.execute(`INSERT INTO waste_bag_types (client_user_id,category_id,colour,capacity_kg,supply_mode,reorder_at)
    VALUES (?,?,?,?,?,?)`, [clientId,categoryId,colour,capacityKg,supplyMode,supplyMode === 'issued' ? reorderAt : 0]);
  return { typeId: Number(row.insertId), clientId, categoryId, action: 'type_created' };
}));

router.post('/stock', requireCsrf, mutate(movementSchema, async (db, input, user) => {
  const { typeId, action, quantity, reference, reason } = input;
  if (user.role !== 'admin' && action !== 'damaged') throw new BagError('Administrator access is required.', 403);
  const [[rule]] = await db.execute('SELECT * FROM waste_bag_types WHERE id=? FOR UPDATE', [typeId]);
  if (!rule || (user.role !== 'admin' && Number(rule.client_user_id) !== Number(user.id))) throw new BagError('Bag type unavailable.', 404);
  if (['enabled','disabled'].includes(action)) {
    const active = action === 'enabled';
    if (quantity !== 0 || active === Boolean(rule.active)) throw new BagError('Check the current rule status.', 409);
    await db.execute('UPDATE waste_bag_types SET active=? WHERE id=?', [active,typeId]);
  } else {
    if (quantity < 1 || rule.supply_mode !== 'issued' || !rule.active) throw new BagError('Choose an active issued bag and enter a positive count.');
    if (action === 'damaged' && quantity > rule.issued - rule.used - rule.damaged) throw new BagError('Damaged count exceeds the remaining stock.', 409);
    if (action === 'issued' && Number(rule.issued) + quantity > 4294967295) throw new BagError('Stock count exceeds the supported range.');
    const sql = action === 'issued' ? 'UPDATE waste_bag_types SET issued=issued+? WHERE id=?' : 'UPDATE waste_bag_types SET damaged=damaged+? WHERE id=?';
    await db.execute(sql, [quantity, typeId]);
    if (action === 'damaged') await checkStockLevel(db, rule, quantity);
  }
  await db.execute(`INSERT INTO waste_bag_events (type_id,actor_id,action,quantity,reference_code,reason)
    VALUES (?,?,?,?,?,?)`, [typeId,user.id,action,quantity,reference,reason]);
  return { typeId, clientId: Number(rule.client_user_id), action, quantity, reason };
}));

export default router;
