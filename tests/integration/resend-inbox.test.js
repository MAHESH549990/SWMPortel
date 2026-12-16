import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const owner = 'owner@example.invalid';
Object.assign(process.env, {
  NODE_ENV: 'development', RESEND_TEST_INBOX: owner, RESEND_TEST_API_KEY: 'inbox-test-only',
  APP_URL: 'https://deployment.example.invalid',
});
const { pool } = await import('../../backend/src/db/pool.js');
after(() => pool.end());
const { sendEmail, sendInboxTest, canTestContact } = await import('../../backend/src/integrations/email.js');
const { default: auth } = await import('../../backend/src/routes/auth.js');
const { default: profiles } = await import('../../backend/src/routes/profiles.js');

test('local demo requires both settings and cannot enable organization delivery', async () => {
  const original = { ...process.env };
  try {
    for (const [index, override] of [
      { NODE_ENV:'production', REQUIRE_PICKUP_OTP:'true', TRUST_PROXY:'1', DB_SSL_CA:'unused', ALLOW_DEGRADED_PRODUCTION:'true' },
      { NODE_ENV:'test' }, { RESEND_TEST_INBOX:'a@example.invalid,b@example.invalid' },
      { RESEND_TEST_API_KEY:'' }, { RESEND_TEST_INBOX:'' },
      { ENABLE_EMAIL:'true', EMAIL_PROVIDER:'resend', EMAIL_API_KEY:'mock', MAIL_FROM:'a@example.invalid' },
      { ENABLE_EMAIL:'true', EMAIL_PROVIDER:'resend', EMAIL_API_KEY:'mock', MAIL_FROM:'Portal <onboarding@resend.dev>', RESEND_TEST_INBOX:'', RESEND_TEST_API_KEY:'' },
    ].entries()) {
      Object.assign(process.env, original, override);
      await assert.rejects(import('../../backend/src/config/env.js?inbox=' + index), /RESEND_TEST_INBOX|MAIL_FROM/);
    }
  } finally {
    Object.assign(process.env, original);
  }
});

test('inbox test never accepts a remote session or enables ordinary messages', async t => {
  const req = { socket:{remoteAddress:'::1'}, hostname:'localhost', user:{email:owner,role:'client'}, get:()=>undefined };
  assert.equal(canTestContact(req, owner),true);
  assert.equal(canTestContact({...req,socket:{remoteAddress:'192.0.2.4'}},owner),false);
  assert.equal(canTestContact({...req,hostname:'public.example.invalid'},owner),false);
  assert.equal(canTestContact({...req,get:()=> '192.0.2.4'},owner),false);
  assert.equal(canTestContact({...req,user:{email:owner,role:'admin'}},owner),false);
  const calls = [];
  t.mock.method(globalThis,'fetch',async (_url, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json({ id:'mock' });
  });
  await assert.rejects(sendEmail({to:owner}), {code:'EMAIL_PROVIDER_UNAVAILABLE'});
  await sendInboxTest();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].to,[owner]);
  assert.doesNotMatch(calls[0].text,/token=|http/);
});

test('Form 1 limits verification to an exact match and checks the approved row again before sending', async t => {
  const http = globalThis.fetch;
  let email = owner, primary = owner, attempts = 0, committed = false, released = false;
  const mail = [], challenges = [];
  let reply = () => Response.json({id:'fixture'});
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url,'https://api.resend.com/emails');
    assert.equal(options.headers.Authorization,'Bearer inbox-test-only');
    assert.equal(options.redirect,'error');
    assert.ok(committed && released);
    mail.push(JSON.parse(options.body));
    return reply();
  });
  const row = () => ({id:45,contact_order:1,email:primary,email_verified_at:null});
  t.mock.method(pool,'execute',async sql => {
    if (sql.includes('FROM users')) return [[{id:12,email,role:'client',status:'active'}]];
    if (sql.includes('FROM client_profiles')) return [[{id:8,onboarding_status:'approved'}]];
    if (sql.includes('FROM client_profile_contacts')) return [[row()]];
    if (sql.includes('FROM client_profile_requests') || sql.includes('FROM dynamic_field_definitions')) return [[]];
    throw new Error('Unexpected profile query');
  });
  t.mock.method(pool,'getConnection',async () => ({
    async beginTransaction(){ committed = released = false; }, async rollback(){}, async commit(){ committed=true; },
    release(){ released=true; },
    async execute(sql,params) {
      if (sql.includes('FROM client_profile_contacts')) {
        assert.match(sql,/onboarding_status='approved' AND c.contact_order=1 FOR UPDATE/);
        return [[row()]];
      }
      if (sql.startsWith('SELECT COUNT')) return [[{total:attempts}]];
      if (sql.startsWith('UPDATE auth_challenges')) return [{}];
      if (sql.startsWith('INSERT INTO auth_challenges')) { challenges.push(params); return [{insertId:99}]; }
      throw new Error('Unexpected write');
    },
  }));
  const app = express();
  app.use((req,_res,next)=>{req.session={userId:12,csrfToken:'test'};next();});
  app.use('/auth',auth);
  app.use('/clients',profiles);
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const profile = async () => (await (await http(url+'/clients/me/profile')).json()).data.pickupEmail;
  const request = async () => http(url+'/auth/contact-verification/request',{method:'POST',headers:{'x-csrf-token':'test'}});
  assert.equal((await profile()).testOnly,true);
  primary='other@example.invalid';
  assert.equal((await request()).status,503);
  assert.equal((await profile()).enabled,false);
  primary=owner;
  email='another@example.invalid';
  assert.equal((await request()).status,503);
  email=owner.toUpperCase();
  attempts=3;
  assert.equal((await request()).status,429);
  assert.equal(mail.length+challenges.length,0);
  attempts=0;
  const response=await request();
  assert.equal(response.status,202);
  assert.doesNotMatch(await response.text(),/token=|@|inbox-test-only/);
  assert.deepEqual(mail[0].to,[owner]);
  assert.equal(mail[0].from,'onboarding@resend.dev');
  assert.match(mail[0].text,/http:\/\/localhost:8080\/verify-email\?token=[\w-]{43}/);
  assert.doesNotMatch(mail[0].text,/deployment/);
  assert.equal(challenges[0][2],45);
  assert.match(challenges[0][3],/^[a-f0-9]{64}$/);
  for (const failure of [()=>Response.json({}),()=>Response.json({message:owner},{status:403}),()=>{throw Error(owner);}]) {
    reply=failure;
    const failed=await request();
    assert.equal(failed.status,502);
    assert.doesNotMatch(await failed.text(),/token=|@|inbox-test-only/);
  }
});
