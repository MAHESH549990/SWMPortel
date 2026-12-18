import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { dateInTimeZone } from '../services/compliance-utils.js';

const router = Router();
const query = z.object({
  month:z.string().regex(/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/).optional(),
  day:z.iso.date().optional(),
  view:z.enum(['month','expired','expiring','renewal','pending','verified','undated']).default('month'),
  page:z.coerce.number().int().positive().max(100000).default(1),
}).strict();
const pageSize = 50;

// A pending upload must not displace an approved certificate. Both the
// counters and individual results use the same approved version and owner.
router.get('/',requireUser,requireRole('admin','client'),async (req,res)=>{
  const parsed=query.safeParse(req.query);
  const today=dateInTimeZone();
  const month=parsed.data?.month || today.slice(0,7);
  if (!parsed.success || (parsed.data.day && (parsed.data.view!=='month' || !parsed.data.day.startsWith(month+'-')))) {
    return res.status(422).json({error:{code:'INVALID_CALENDAR_FILTER',message:'Choose a valid date in the displayed month.'}});
  }
  const {view,page,day}=parsed.data;
  const isClient=req.user.role==='client';
  const args=isClient ? [req.user.id] : [];
  const current=`FROM client_statutory_documents d JOIN users u ON u.id=d.client_user_id
    LEFT JOIN statutory_renewals r ON r.document_id=d.id
    LEFT JOIN statutory_renewals later ON later.document_id=d.id AND later.attempt>r.attempt
    WHERE d.status='approved' ${isClient?'AND d.client_user_id=?':''}
      AND later.id IS NULL
      AND NOT EXISTS (SELECT 1 FROM client_statutory_documents newer
        WHERE newer.client_user_id=d.client_user_id AND newer.document_type=d.document_type
          AND newer.status='approved' AND newer.version>d.version)`;
  const start=month+'-01';
  const monthSql='d.valid_until BETWEEN ? AND LAST_DAY(?)';
  const filters={
    month:day?['d.valid_until=?',[day]]:[monthSql,[start,start]],
    expired:['d.valid_until<?',[today]],
    expiring:['d.valid_until BETWEEN ? AND DATE_ADD(?,INTERVAL 90 DAY)',[today,today]],
    renewal:['(d.renewal_applied=1 OR r.id IS NOT NULL)',[]],
    pending:["r.status='pending'",[]],
    verified:["r.status='verified'",[]],
    undated:['d.valid_until IS NULL',[]],
  };
  const [clause,values]=filters[view];
  const [[days],[rows]]=await Promise.all([
    pool.execute(`SELECT DATE_FORMAT(d.valid_until,'%Y-%m-%d') AS due,COUNT(*) AS total
      ${current} AND ${monthSql} GROUP BY d.valid_until`,[...args,start,start]),
    pool.execute(`SELECT d.id,d.document_name AS name,d.document_type AS documentType,d.version,
        DATE_FORMAT(d.valid_until,'%Y-%m-%d') AS due, DATEDIFF(d.valid_until,?) AS remaining,
        d.renewal_applied AS renewalApplied,u.name AS clientName,COUNT(*) OVER () AS matches,
        r.id AS renewalId,r.status AS renewalStatus,r.review_note AS renewalNote,r.pause_reminders AS paused
      ${current} AND ${clause} ORDER BY d.valid_until IS NULL,d.valid_until,d.id
      LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,[today,...args,...values]),
  ]);
  res.setHeader('Cache-Control','private, no-store');
  res.json({data:{month,today,view,day:day || null,page,pageSize,total:Number(rows[0]?.matches || 0),
    days:Object.fromEntries(days.map(d=>[d.due,Number(d.total)])),
    records:rows.map(({matches,renewalApplied,remaining,paused,...row})=>({...row,renewalApplied:Boolean(Number(renewalApplied)),
      remindersPaused:row.renewalStatus==='verified' && Boolean(Number(paused)),remaining:remaining===null?null:Number(remaining)})),
  }});
});

export default router;
