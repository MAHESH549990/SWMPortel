import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { draftSchema, confirmationSchema, resolveAudience, previewTicket, validTicket, currentBroadcastAddress } from '../../backend/src/services/broadcasts.js';

const draft = { audience:'selected', clientIds:[1,2], channel:'both', destination:'primary', subject:'Review', body:'Review your documents.', link:'documents' };
const account = { role:'client', status:'active', name:'Client', id:1, email:'account@example.invalid', emailVerified:true, optedIn:true,
  approved:3, contactId:7, primaryEmail:'primary@example.invalid', contactVerified:true };
const rows = [account, {...account,id:2,contactVerified:false}, {...account,id:3,role:'admin'}, {...account,id:4,status:'pending'}, account];

test('notice drafts enforce client selection, fixed destinations and single-line subjects', () => {
  assert.deepEqual(draftSchema.parse({...draft,clientIds:[2,1]}),draft);
  for (const change of [{clientIds:[]},{clientIds:[2,2]}, {audience:'all'}, {subject:'a\r\nb'}, {body:'  '},
    {channel:'portal'}, {link:'//other.invalid'}, {sendNow:true}, {clientIds:[-1]}, {to:'direct@example.invalid'}]) {
    assert.equal(draftSchema.safeParse({...draft,...change}).success,false);
  }
});

test('notice recipients need active client access, optional email needs consent and verification', () => {
  const audience=resolveAudience(draft,rows);
  assert.deepEqual([audience.portalCount,audience.emailCount,audience.excluded,audience.missing],[2,1,1,0]);
  assert.equal(audience.recipients[0].to,account.primaryEmail);
  assert.equal(audience.recipients[1].to,null);
  const all={...draft,audience:'all',clientIds:[],channel:'email'};
  assert.deepEqual(resolveAudience(all,rows).recipients.map(r=>r.id),[1]);
  for (const change of [{status:'disabled'},{approved:null},{contactId:0},{optedIn:false},{primaryEmail:'invalid'},{contactVerified:false}]) {
    assert.equal(resolveAudience(all,[{...account,...change}]).emailCount,0);
  }
  assert.equal(resolveAudience({...all,destination:'account'},[{...account,emailVerified:false}]).emailCount,0);
  assert.equal(resolveAudience({...draft,clientIds:[1,4]},rows).missing,1);
});

test('confirmation requires the exact notice, administrator and audience within five minutes', () => {
  const audience=resolveAudience(draft,rows);
  const ticket=previewTicket('key',9,draft,audience,100);
  assert.ok(confirmationSchema.safeParse({draft,confirm:true,ticket}).success);
  assert.ok(!confirmationSchema.safeParse({draft,confirm:false,ticket}).success);
  assert.ok(validTicket('key',9,draft,audience,ticket,299999));
  for (const [sender,change,list,time] of [[8,{},rows,101],[9,{body:'Edited'},rows,102],[9,{},rows,300100],
    [9,{},[{...account,primaryEmail:'replaced@example.invalid'},rows[1]],104],[9,{},[account],105]]) {
    assert.equal(validTicket('key',sender,{...draft,...change},resolveAudience(draft,list),ticket,time),false);
  }
  assert.equal(validTicket('key',9,draft,audience,{...ticket,signature:'bad'},101),false);
});

test('outbox delivery rechecks current consent, contact ownership and the exact email address', async () => {
  const key='broadcast:'+randomUUID()+':1:7';
  const message={event_key:key,recipient_email:account.primaryEmail};
  const db={execute:async(sql,params)=>{
    if (sql.includes('audit_events')) return [[{id:1}]];
    assert.deepEqual(params,['1','7']);
    return [[{email:account.primaryEmail}]];
  }};
  assert.ok(await currentBroadcastAddress(db,message));
  assert.equal(await currentBroadcastAddress(db,{...message,recipient_email:account.email}),false);
  assert.equal(await currentBroadcastAddress({execute:async()=>[[]]},message),false);
  assert.equal(await currentBroadcastAddress(null,{event_key:'broadcast:invalid'}),false);
  assert.ok(await currentBroadcastAddress(null,{event_key:'account-verification'}));
});
