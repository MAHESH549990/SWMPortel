import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { env } from '../config/env.js';
import { requireUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/authorization.js';
import { requireCsrf } from '../middleware/csrf.js';
import { links, draftSchema, confirmationSchema, resolveAudience, optedInClients, previewTicket, validTicket } from '../services/broadcasts.js';

const router=Router();
const limit=max=>rateLimit({
  windowMs:15*60_000,limit:max,keyGenerator:req=>String(req.user.id),
  standardHeaders:'draft-8',legacyHeaders:false,
  message:{error:{code:'NOTICE_LIMIT',message:'Too many notices. Wait 15 minutes before trying again.'}},
});
const invalid=res=>res.status(422).json({error:{code:'INVALID_NOTICE',message:'Check the subject, message, link, selection and confirmation.'}});
const changed=res=>res.status(409).json({error:{code:'NOTICE_CHANGED',message:'This preview expired or the notice or recipients changed. Check a fresh preview.'}});
const disabled=res=>res.status(503).json({error:{code:'EMAIL_DISABLED',message:'Organization email is unavailable. Choose portal notifications.'}});
const summary=({recipients,portalCount,emailCount,excluded})=>({clients:recipients.length,portalCount,emailCount,excluded});
const parseDetails=value=>typeof value==='string'?JSON.parse(value):value;

router.use(requireUser,requireRole('admin'));
const clients=`SELECT u.id,u.name,u.email,u.role,u.status,u.email_verified_at AS emailVerified,
  p.id AS approved,c.id AS contactId,c.email AS primaryEmail,c.email_verified_at AS contactVerified
  FROM users u LEFT JOIN client_profiles p ON p.client_user_id=u.id AND p.onboarding_status='approved'
  LEFT JOIN client_profile_contacts c ON c.profile_id=p.id AND c.contact_order=1
  WHERE u.role='client' AND u.status='active'`;

async function recipients(db,draft,lock=false) {
  const ids=draft.clientIds;
  const filter=ids.length?' AND u.id IN ('+ids.map(()=>'?').join(',')+')':'';
  const sql=clients+filter+' ORDER BY u.id'+(lock?' FOR UPDATE':'');
  const [rows]=ids.length ? await db.execute(sql,ids) : await db.query(sql);
  if (draft.channel!=='portal') {
    const optedIn=await optedInClients(db,ids);
    for (const row of rows) row.optedIn=optedIn.has(Number(row.id));
  }
  return resolveAudience(draft,rows);
}

router.get('/',async(req,res)=>{
  const parsed=z.object({q:z.string().trim().max(120).default(''),page:z.coerce.number().int().positive().max(100000).default(1)}).strict().safeParse(req.query);
  if (!parsed.success) return invalid(res);
  const {q,page}=parsed.data;
  const [rows]=await pool.execute(clients+` AND (LOCATE(?,u.name)>0 OR LOCATE(?,u.email)>0)
    ORDER BY u.name,u.id LIMIT 26 OFFSET ${(page-1)*25}`,[q,q]);
  const optedIn=rows.length ? await optedInClients(pool,rows.map(r=>r.id)) : new Set();
  res.json({data:{hasMore:rows.length>25,emailEnabled:env.email.enabled,
    clients:rows.slice(0,25).map(row=>({
      id:Number(row.id),name:row.name,email:row.email,verified:Boolean(row.emailVerified),
      optedIn:optedIn.has(Number(row.id)),primary:row.contactVerified?row.primaryEmail:null,
    }))}});
});

router.post('/preview',requireCsrf,limit(60),async(req,res)=>{
  const parsed=draftSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res);
  const draft=parsed.data;
  if (draft.channel!=='portal' && !env.email.enabled) return disabled(res);
  const audience=await recipients(pool,draft);
  if (audience.missing) return changed(res);
  if (!audience.recipients.length || (draft.channel!=='portal' && !audience.emailCount)) {
    return res.status(422).json({error:{code:'NO_RECIPIENTS',message:'No eligible recipients. Check active accounts, email consent, verification and your selection.'}});
  }
  const ticket=previewTicket(env.session.secret,req.user.id,draft,audience);
  res.json({data:{ticket,...summary(audience),href:links[draft.link],
    sample:audience.recipients.slice(0,25).map(({id,name,to})=>({id,name,to}))}});
});

async function insertRows(db,sql,rows) {
  for (let i=0;i<rows.length;i+=100) {
    const chunk=rows.slice(i,i+100);
    const values=chunk.map(row=>'('+row.map(()=>'?').join(',')+')').join(',');
    await db.execute(sql+' VALUES '+values,chunk.flat());
  }
}

async function deliver(db,req,draft,ticket,audience) {
  const inbox=[],outbox=[],log=[];
  const href=links[draft.link];
  const keyFor=row=>'broadcast:'+ticket.id+':'+row.id+':'+row.contactId;
  for (const row of audience.recipients) {
    const eventKey=keyFor(row);
    if (audience.portalCount) inbox.push([row.id,eventKey,'info',draft.subject,draft.body,href]);
    if (row.to) outbox.push([eventKey,row.to,draft.subject,draft.body+'\n\nSign in to the SWM Portal\n'+new URL(href,env.appUrl).href+'\n\nManage optional emails under Notifications.']);
    log.push([req.user.id,row.id,'admin.broadcast_recipient',JSON.stringify({eventKey}),req.requestId]);
  }
  // Each channel has a unique event key. A second confirmation must roll
  // back the whole batch, including any per-recipient audit entries.
  await insertRows(db,'INSERT INTO notifications (user_id,event_key,severity,title,message,href)',inbox);
  await insertRows(db,'INSERT INTO email_outbox (event_key,recipient_email,subject,text_body)',outbox);
  await insertRows(db,'INSERT INTO audit_events (actor_user_id,target_user_id,event_type,details,request_id)',log);
  await db.execute('INSERT INTO audit_events (actor_user_id,event_type,details,request_id) VALUES (?,?,?,?)',
    [req.user.id,'admin.broadcast_confirmed',JSON.stringify({...summary(audience),channel:draft.channel,
      link:draft.link,destination:draft.destination,scope:draft.audience,exampleKey:keyFor(audience.recipients[0]),exampleId:audience.recipients[0].id}),req.requestId]);
}

router.post('/send',requireCsrf,limit(10),async(req,res)=>{
  const parsed=confirmationSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res);
  const {draft,ticket}=parsed.data;
  if (draft.channel!=='portal' && !env.email.enabled) return disabled(res);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[sender]]=await db.execute("SELECT id FROM users WHERE id=? AND role='admin' AND status='active' FOR UPDATE",[req.user.id]);
    if (!sender) {await db.rollback();return changed(res);}
    const audience=await recipients(db,draft,true);
    if (!validTicket(env.session.secret,req.user.id,draft,audience,ticket)) {
      await db.rollback();return changed(res);
    }
    await deliver(db,req,draft,ticket,audience);
    await db.commit();
    res.status(201).json({data:{...summary(audience),id:req.requestId},message:
      [audience.portalCount && audience.portalCount+' posted in the portal',audience.emailCount && audience.emailCount+' emails queued'].filter(Boolean).join(' · ')});
  } catch(error) {
    await db.rollback();
    if (error.code==='ER_DUP_ENTRY') return res.status(409).json({error:{code:'NOTICE_DUPLICATE',message:'This notice was already confirmed. Check delivery history.'}});
    throw error;
  } finally {db.release();}
});

const pagination=z.object({page:z.coerce.number().int().positive().max(100000).default(1)}).strict();
router.get('/history',async(req,res)=>{
  const parsed=pagination.safeParse(req.query);
  if (!parsed.success) return invalid(res);
  const [rows]=await pool.query(`SELECT a.request_id AS id,a.details,a.created_at AS createdAt,u.name AS sender
    FROM audit_events a JOIN users u ON u.id=a.actor_user_id
    WHERE a.event_type='admin.broadcast_confirmed' ORDER BY a.created_at DESC,a.id DESC
    LIMIT 21 OFFSET ${(parsed.data.page-1)*20}`);
  const notices=rows.slice(0,20).map(({details,...row})=>({...row,...parseDetails(details)}));
  if (notices.length) {
    const keys=notices.map(row=>row.exampleKey),marks=keys.map(()=>'?').join(',');
    const [subjects]=await pool.execute(`SELECT event_key,title AS subject FROM notifications
      WHERE user_id IN (${marks}) AND event_key IN (${marks})
      UNION ALL SELECT event_key,subject FROM email_outbox WHERE event_key IN (${marks})`,
      [...notices.map(row=>row.exampleId),...keys,...keys]);
    const titles=new Map(subjects.map(row=>[row.event_key,row.subject]));
    for (const row of notices) row.subject=titles.get(row.exampleKey) || null;
  }
  res.json({data:{hasMore:rows.length>20,notices:notices.map(({exampleId,exampleKey,...row})=>row)}});
});

router.get('/history/:id',async(req,res)=>{
  const parsed=pagination.safeParse(req.query);
  if (!parsed.success || !z.uuid().safeParse(req.params.id).success) return invalid(res);
  const [rows]=await pool.execute(`SELECT a.target_user_id AS id,u.name,a.details
    FROM audit_events a JOIN users u ON u.id=a.target_user_id
    WHERE a.event_type='admin.broadcast_recipient' AND a.request_id=? ORDER BY a.id
    LIMIT 51 OFFSET ${(parsed.data.page-1)*50}`,[req.params.id]);
  if (!rows.length) return res.status(404).json({error:{code:'NO_DELIVERY_HISTORY',message:'No delivery records on this page.'}});
  const clients=rows.slice(0,50).map(row=>({id:row.id,name:row.name,key:parseDetails(row.details).eventKey}));
  const keys=clients.map(row=>row.key);
  const placeholders=keys.map(()=>'?').join(',');
  const [[notes],[emails]]=await Promise.all([
    pool.execute(`SELECT event_key,title,read_at FROM notifications WHERE user_id IN (${placeholders}) AND event_key IN (${placeholders})`,[...clients.map(row=>row.id),...keys]),
    pool.execute(`SELECT event_key,subject,recipient_email,status,attempts,sent_at,last_error FROM email_outbox WHERE event_key IN (${placeholders})`,keys),
  ]);
  const byKey=records=>new Map(records.map(row=>[row.event_key,row]));
  const portal=byKey(notes),mail=byKey(emails);
  res.json({data:{hasMore:rows.length>50,subject:notes[0]?.title||emails[0]?.subject,
    records:clients.map(({id,name,key})=>{
      const note=portal.get(key),email=mail.get(key);
      return {id,name,portal:note?(note.read_at?'read':'posted'):null,readAt:note?.read_at||null,
        address:email?.recipient_email||null,email:email?.status==='sent'?'accepted':email?.status||null,
        attempts:email?.attempts||0,acceptedAt:email?.sent_at||null,failure:email?.last_error||null};
    })}});
});
export default router;
