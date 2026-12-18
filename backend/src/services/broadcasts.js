import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const links=Object.freeze({
  dashboard:'/dashboard', profile:'/client/profile', documents:'/client/documents',
  disclosures:'/client/waste-disclosures', pickups:'/client/daily-waste-logs', evidence:'/client/evidence',
});
const clientId=z.int().positive();
export const draftSchema=z.object({
  audience:z.enum(['selected','all']),
  clientIds:z.array(clientId).max(500),
  channel:z.enum(['portal','email','both']),
  destination:z.enum(['account','primary']),
  subject:z.string().trim().min(1).max(160).refine(value=>!/[\r\n\0]/.test(value)),
  body:z.string().trim().min(1).max(1000).refine(value=>!value.includes('\0')),
  link:z.enum(Object.keys(links)),
}).strict().refine(value=>
  ((value.audience==='all')===(value.clientIds.length===0)) &&
  new Set(value.clientIds).size===value.clientIds.length &&
  (value.channel!=='portal' || value.destination==='account')
).transform(value=>({...value,clientIds:[...value.clientIds].sort((a,b)=>a-b)}));

export const confirmationSchema=z.object({
  draft:draftSchema,confirm:z.literal(true),
  ticket:z.object({id:z.uuid(),expires:z.int().positive(),signature:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).strict(),
}).strict();

export function resolveAudience(draft,rows) {
  const primary=draft.destination==='primary';
  const portal=draft.channel!=='email';
  const email=draft.channel!=='portal';
  const selected=new Set(draft.clientIds);
  const seen=new Set();
  const recipients=[];
  let excluded=0, emailCount=0;
  for (const row of rows) {
    const id=Number(row.id);
    if (row.role!=='client' || row.status!=='active' || seen.has(id) ||
        (draft.audience==='selected' && !selected.has(id))) continue;
    seen.add(id);
    const address=primary ? row.primaryEmail : row.email;
    const verified=primary ? (row.approved && row.contactId && row.contactVerified) : row.emailVerified;
    const to=email && row.optedIn && verified && z.email().safeParse(address).success ? address.toLowerCase() : null;
    if (email && !to) excluded+=1;
    if (!portal && !to) continue;
    if (to) emailCount+=1;
    recipients.push({id,name:row.name,to,contactId:to && primary?Number(row.contactId):0});
  }
  recipients.sort((a,b)=>a.id-b.id);
  return {
    recipients,excluded,emailCount,portalCount:portal?recipients.length:0,
    missing:draft.audience==='selected' ? selected.size-seen.size : 0,
  };
}

// Bind the actual review to this administrator, exact draft, eligible list
// and expiry. Never put an address, subject or body in a ticket.
function sign(secret,sender,draft,audience,id,expires) {
  return createHmac('sha256',secret).update('swm:client-notice:v1:')
    .update(JSON.stringify([sender,id,expires,draft,audience])).digest('base64url');
}
export function previewTicket(secret,sender,draft,audience,now=Date.now()) {
  const id=randomUUID(), expires=now+5*60*1000;
  return {id,expires,signature:sign(secret,sender,draft,audience,id,expires)};
}
export function validTicket(secret,sender,draft,audience,ticket,now=Date.now()) {
  if (now>=ticket.expires) return false;
  const expected=Buffer.from(sign(secret,sender,draft,audience,ticket.id,ticket.expires));
  const actual=Buffer.from(ticket.signature);
  return actual.length===expected.length && timingSafeEqual(expected,actual);
}

// Optional notices are account-wide. The last recorded choice wins, and
// there is no implied permission if the client has never opted in.
export async function optedInClients(db, ids = []) {
  const filter = ids.length ? ' AND actor_user_id IN ('+ids.map(()=>'?').join(',')+')' : '';
  const sql = `SELECT a.actor_user_id AS id FROM audit_events a
    JOIN (SELECT actor_user_id, MAX(id) AS last_id FROM audit_events
          WHERE event_type IN ('client.notice_email_enabled','client.notice_email_disabled')${filter}
          GROUP BY actor_user_id) choice ON choice.last_id=a.id
    WHERE a.event_type='client.notice_email_enabled'`;
  const [rows]=ids.length ? await db.execute(sql,ids) : await db.query(sql);
  return new Set(rows.map(row=>Number(row.id)));
}

// Recheck the exact address and approved contact row on every attempted
// delivery, including retries after a client or contact has changed.
export async function currentBroadcastAddress(db,message) {
  if (!message.event_key.startsWith('broadcast:')) return true;
  const match=/^broadcast:([0-9a-f-]{36}):([1-9]\d*):(\d+)$/.exec(message.event_key);
  if (!match) return false;
  const [, ,client,contact]=match;
  if (!(await optedInClients(db,[client])).has(Number(client))) return false;
  const [[record]]=contact==='0'
    ? await db.execute(`SELECT email FROM users WHERE id=? AND role='client' AND status='active'
        AND email_verified_at IS NOT NULL`,[client])
    : await db.execute(`SELECT c.email FROM client_profile_contacts c
        JOIN client_profiles p ON p.id=c.profile_id
        JOIN users u ON u.id=p.client_user_id
        WHERE u.id=? AND u.role='client' AND u.status='active' AND p.onboarding_status='approved'
          AND c.contact_order=1 AND c.id=? AND c.email_verified_at IS NOT NULL`,[client,contact]);
  return Boolean(record?.email && record.email.toLowerCase()===message.recipient_email.toLowerCase());
}
