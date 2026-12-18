// A private loopback test instance. Never attaches to the installed MySQL service.
import { execFileSync, spawn } from 'node:child_process';
import { packLog } from '../backend/src/services/bags.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import assert from 'node:assert/strict';
import { readSecret } from './read-secret.mjs';

const demo = process.argv.includes('--demo');
const demoCheck = process.argv.includes('--demo-check');
let interactivePassword;
if (demo) {
  console.log('Local demo only. Use a temporary password you do not use elsewhere.');
  interactivePassword = await readSecret('Choose a demo password (12 or more characters): ');
  if (interactivePassword.length<12 || Buffer.byteLength(interactivePassword)>72) {
    console.error('Use at least 12 characters and no more than 72 bytes.');
    process.exit(1);
  }
  console.log('Preparing the temporary MySQL database…');
}

const root = await realpath(tmpdir());
const dir = await mkdtemp(join(root,'swm-disposable-'));
const data = join(dir,'data');
const ca = join(dir,'local.pem');
const key = join(dir,'local-key.pem');
const init = join(dir,'init.sql');
const name = 'swm_portal_stage_' + randomBytes(4).toString('hex');
const secret = () => randomBytes(32).toString('hex');
const password = secret();
const controlPassword = secret();
const binary = process.env.MYSQLD_TEST_BIN || (process.platform === 'win32'
  ? 'C:/Program Files/MySQL/MySQL Server 9.3/bin/mysqld.exe' : 'mysqld');
const flags = ['--no-defaults','--datadir=' + data,'--mysqlx=OFF'];
const options = { windowsHide:true, stdio:'ignore', timeout:90000 };
let instance, db, child, control;
let phase = 'initialization';
async function run() {
  const probe = createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  // No network listener during initialization. Bootstrap credentials are
  // unique to this instance and read by mysqld before accepting connections.
  execFileSync(binary,[...flags,'--initialize-insecure'],options);
  phase = 'temporary TLS certificate';
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:127.0.0.1,DNS:localhost','-days','1','-out',ca,'-keyout',key],options);
  await writeFile(init,[
    "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + secret() + "';",
    "CREATE USER 'swm_stop'@'127.0.0.1' IDENTIFIED BY '" + controlPassword + "' REQUIRE SSL;",
    "GRANT SHUTDOWN ON *.* TO 'swm_stop'@'127.0.0.1';",
    'CREATE DATABASE ' + name + ' CHARACTER SET utf8mb4;',
    "CREATE USER 'swm_test'@'127.0.0.1' IDENTIFIED BY '" + password + "' REQUIRE SSL;",
    "GRANT ALL ON " + name + ".* TO 'swm_test'@'127.0.0.1';",
  ].join('\n')+'\n',{mode:0o600});
  phase = 'loopback startup';
  instance = spawn(binary,[...flags,'--bind-address=127.0.0.1','--port='+port,'--skip-name-resolve',
    '--require-secure-transport=ON','--ssl-ca='+ca,'--ssl-cert='+ca,'--ssl-key='+key,'--init-file='+init],
    {windowsHide:true,stdio:'ignore'});
  const ssl = { ca:await readFile(ca), rejectUnauthorized:true };
  for (let i=0; i<80; ++i) {
    if (instance.exitCode !== null) throw new Error('Startup failed');
    try {
      db = await mysql.createConnection({host:'127.0.0.1',port,user:'swm_test',password,database:name,
        ssl,connectTimeout:2000,multipleStatements:true});
      break;
    } catch (err) {
      if (err.code !== 'ECONNREFUSED') throw err;
      await delay(300);
    }
  }
  if (!db) throw new Error('Local startup timeout');
  const [[server]] = await db.query('SELECT DATABASE() AS db,@@datadir AS dir');
  assert.equal(server.db,name);
  assert.equal((await realpath(server.dir)).toLowerCase(),(await realpath(data)).toLowerCase());
  // The Windows service monitor and its worker are distinct processes.
  // Ask only the identity-checked disposable server to stop through its own
  // control connection. Never grant this permission to the application user.
  control = await mysql.createConnection({host:'127.0.0.1',port,user:'swm_stop',password:controlPassword,ssl});
  control.on('error',()=>{});
  const [[target]] = await control.query('SELECT @@datadir AS dir');
  assert.equal((await realpath(target.dir)).toLowerCase(),(await realpath(data)).toLowerCase());
  const migrations = (await readdir('database/migrations')).filter(file => /^\d+_.*\.sql$/.test(file)).sort();
  for (const file of ['database/schema.sql', ...migrations.map(f => 'database/migrations/'+f)]) {
    phase = file;
    await db.query(await readFile(file,'utf8'));
  }
  for (const file of migrations.filter(f => /^01[6789]_/.test(f))) {
    phase = 'partial migration replay ' + file;
    await db.query(await readFile('database/migrations/'+file,'utf8'));
  }
  console.log('Isolated MySQL schema, ' + migrations.length + ' migrations and additive replays passed');
  if (demo || demoCheck) {
    phase = 'local demo';
    const {runDemo}=await import('./local-demo.mjs');
    return runDemo({dir,port,name,password,ca,interactivePassword});
  }
  phase = 'isolated journey';
  child = spawn(process.execPath,['bin/staging-acceptance.mjs',name,...(process.argv.includes('--browser') ? ['--browser'] : [])],
    {windowsHide:true,stdio:'inherit',env:{...process.env,RESEND_TEST_INBOX:'',RESEND_TEST_API_KEY:'',DB_HOST:'127.0.0.1',DB_PORT:String(port),DB_USER:'swm_test',
      DB_PASS:password,DB_NAME:name,DB_SSL_CA:ca,DB_SSL_CA_BASE64:'',DOTENV_CONFIG_PATH:join(dir,'empty.env')}});
  const [code] = await once(child,'exit');
  assert.equal(code,0);
  phase = 'rollback check';
  const [tables] = await db.query('SELECT TABLE_NAME AS t FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE()');
  for (const {t} of tables) {
    const [[result]] = await db.query('SELECT COUNT(*) AS n FROM ??',[t]);
    assert.equal(Number(result.n),t==='waste_categories'?8:0);
  }
  console.log('Verified all ' + tables.length + ' tables after rollback');
  // Only here, after proving the disposable server's directory and verifying
  // the rollback. Two real transactions contend for the same last empty bag.
  phase = 'concurrent packing';
  const [user] = await db.execute("INSERT INTO users (name,email,password_hash,role,status) VALUES ('Test stock','packing@example.invalid','unusable','client','active')");
  const [[category]] = await db.query('SELECT id FROM waste_categories ORDER BY id LIMIT 1');
  const [stream] = await db.execute("INSERT INTO client_waste_disclosures (client_user_id,category_id,status) VALUES (?,?,'approved')",[user.insertId,category.id]);
  const [type] = await db.execute("INSERT INTO waste_bag_types (client_user_id,category_id,colour,capacity_kg,supply_mode,issued) VALUES (?,?,'Test',10,'issued',1)",[user.insertId,category.id]);
  async function packOnce() {
    const conn = await mysql.createConnection({host:'127.0.0.1',port,user:'swm_test',password,database:name,ssl});
    try {
      await conn.beginTransaction();
      const [log] = await conn.execute('INSERT INTO client_daily_waste_logs (client_user_id,disclosure_id,measured_on,measured_weight_kg,recorded_by) VALUES (?,?,CURRENT_DATE(),5,?)',
        [user.insertId,stream.insertId,user.insertId]);
      await packLog(conn,user.insertId,category.id,log.insertId,{measuredWeightKg:5,packing:{typeId:type.insertId,weights:[5],reference:randomUUID()}});
      await conn.commit();
      return 'packed';
    } catch (err) {
      await conn.rollback();
      return err.code;
    } finally { await conn.end(); }
  }
  assert.deepEqual((await Promise.all([packOnce(),packOnce()])).sort(),['INSUFFICIENT_BAGS','packed']);
  const [[stock]] = await db.query('SELECT used, (SELECT COUNT(*) FROM waste_bags) AS bags, (SELECT COUNT(*) FROM client_daily_waste_logs) AS logs FROM waste_bag_types');
  assert.deepEqual([Number(stock.used),Number(stock.bags),Number(stock.logs)],[1,1,1]);
  console.log('Two concurrent claims for the last bag produced one packing record');

  // A separate check with actual commits. This process owns the server,
  // private file root and data directory, and destroys all three on exit.
  phase = 'concurrent dispatch';
  Object.assign(process.env, {
    DB_HOST:'127.0.0.1',DB_PORT:String(port),DB_USER:'swm_test',DB_NAME:name,DB_PASS:password,
    DB_SSL_CA:ca,DB_SSL_CA_BASE64:'',DOTENV_CONFIG_PATH:join(dir,'empty.env'),NODE_ENV:'test',
    SESSION_SECRET:secret(),APP_URL:'http://127.0.0.1',TRUST_PROXY:'0',ENABLE_EMAIL:'false',REQUIRE_PICKUP_OTP:'true',
    ENABLE_AI:'false',ENABLE_COMPLIANCE_REMINDERS:'false',STORAGE_PROVIDER:'local',STORAGE_LOCAL_PATH:join(dir,'proofs'),
  });
  const {pool} = await import('../backend/src/db/pool.js');
  let app;
  try {
    const [[dbIdentity]] = await pool.query('SELECT DATABASE() AS db, @@datadir AS dir');
    assert.equal(dbIdentity.db,name);
    assert.equal((await realpath(dbIdentity.dir)).toLowerCase(),(await realpath(data)).toLowerCase());
    const {hashPassword} = await import('../backend/src/auth/passwords.js');
    const {createApp} = await import('../backend/src/app.js');
    const email = 'loads@example.invalid', passwd = secret();
    const [operator] = await db.execute("INSERT INTO users(name,email,password_hash,role,status) VALUES ('Operator',?,?,'admin','active')",[email,await hashPassword(passwd)]);
    const [yard] = await db.execute("INSERT INTO mrf_facilities(facility_name,created_by) VALUES ('Yard',?)",[operator.insertId]);
    const facilityId = yard.insertId, categoryId = category.id;
    await db.execute("INSERT INTO mrf_inventory_movements(facility_id,category_id,movement_type,stock_effect,quantity_kg,created_by) VALUES (?,?,'receipt','in',1,?)",[facilityId,categoryId,operator.insertId]);
    app = createApp().listen(0,'127.0.0.1');
    await once(app,'listening');
    const url = 'http://127.0.0.1:'+app.address().port+'/api/v1/';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const mrf = 'admin/mrf/';
    async function login(account=email,pass=passwd) {
      let csrf, cookie;
      const call = async (path,method,body,expected=200,proof=false) => {
        const headers = {};
        if (csrf) headers['x-csrf-token']=csrf;
        if (cookie) headers.cookie=cookie;
        if (body) headers['content-type']=proof?'image/png':'application/json';
        if (proof) headers['x-document-metadata']=Buffer.from(JSON.stringify(body)).toString('base64');
        const res=await fetch(url+path,{method,headers,body:proof?png:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
        if (res.headers.has('set-cookie')) cookie=res.headers.get('set-cookie').split(';')[0];
        assert.ok([expected].flat().includes(res.status),path+' status '+res.status);
        if (!res.headers.get('content-type')?.includes('application/json')) return res.arrayBuffer();
        const result=await res.json();
        csrf=result.csrfToken||result.data?.csrfToken||csrf;
        return result.error?.code || result.data;
      };
      await call('auth/csrf','GET');
      await call('auth/login','POST',{email:account,password:pass});
      return call;
    }
    const first = await login(), second = await login();
    const sampleNotice={audience:'all',clientIds:[],channel:'email',destination:'account',
      subject:'Disabled provider',body:'Synthetic test',link:'dashboard'};
    assert.equal(await first('admin/broadcast/preview','POST',sampleNotice,503),'EMAIL_DISABLED');
    const draft={...sampleNotice,channel:'portal'};
    const {ticket}=await first('admin/broadcast/preview','POST',draft);
    const confirm=api=>api('admin/broadcast/send','POST',{draft,ticket,confirm:true},[201,409]);
    const notices=await Promise.all([confirm(first),confirm(second)]);
    assert.equal(notices.filter(value=>value?.portalCount===1).length,1);
    assert.ok(notices.includes('NOTICE_DUPLICATE'));
    const [[totals]]=await db.query("SELECT COUNT(*) AS n FROM notifications WHERE event_key LIKE 'broadcast:%'");
    assert.equal(Number(totals.n),1);
    console.log('Independent admin submissions of the same notice posted once. Disabled email returned 503');
    const clientEmail='packing@example.invalid', clientPass=secret();
    await db.execute('UPDATE users SET password_hash=? WHERE id=?',[await hashPassword(clientPass),user.insertId]);
    const [profile] = await db.execute("INSERT INTO client_profiles(client_user_id,company_name,onboarding_status) VALUES (?,'Sample','approved')",[user.insertId]);
    await db.execute("INSERT INTO client_profile_contacts(profile_id,contact_order,name,email) VALUES (?,1,'Pickup',?)",[profile.insertId,clientEmail]);
    const client=await login(clientEmail,clientPass);
    const profileState=await client('clients/me/profile','GET');
    assert.equal(profileState.profile.contacts[0].emailVerified,false);
    assert.deepEqual(profileState.pickupEmail,{enabled:false,codeRequired:true});
    assert.equal((await client('clients/me/pickups','GET')).pickupEmailEnabled,false);
    assert.equal((await client('auth/contact-verification/request','POST',{},503)),'EMAIL_DELIVERY_DISABLED');
    assert.equal((await client('clients/me/pickups/1/confirmation-code','POST',{},503)),'EMAIL_DELIVERY_UNAVAILABLE');
    assert.deepEqual((await first('admin/compliance/rules','GET')).delivery,{enabled:false,codeRequired:true,queued:0,sending:0,failed:0});
    const [[counts]]=await db.query('SELECT (SELECT COUNT(*) FROM auth_challenges) AS tokens,(SELECT COUNT(*) FROM email_outbox) AS messages');
    assert.deepEqual([Number(counts.tokens),Number(counts.messages)],[0,0]);
    if (process.argv.includes('--browser')) {
      const {chromium} = await import('playwright-core');
      const browser=await chromium.launch({channel:'chrome',headless:true});
      try {
        const origin=new URL(url).origin;
        const page=await browser.newPage({viewport:{width:360,height:800},serviceWorkers:'block'});
        await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
        await page.goto(origin+'/login');
        await page.locator('form input[type=email]').fill(clientEmail);
        await page.locator('form input[type=password]').fill(clientPass);
        await page.keyboard.press('Enter');
        await page.waitForURL(origin+'/dashboard');
        await page.goto(origin+'/client/profile');
        await page.getByText(/Pickup confirmation needs email delivery/).waitFor();
        assert.equal(await page.getByRole('button',{name:'Send verification link'}).count(),0);
        assert.equal(await page.getByText('Unverified',{exact:false}).count()>0,true);
        console.log('Disabled pickup email shows the setup notice on a narrow client profile with no unusable send button');
      } finally {await browser.close();}
    }
    console.log('Disabled email keeps pickup codes required and creates no challenges or outbound messages');
    const today = new Date(Date.now()+19800000).toISOString().slice(0,10);
    const shared = {facilityId,categoryId,originalName:'test.png'};
    const vendor = await first(mrf+'vendors','POST',{...shared,recipientName:'Recycler',contact:'test@example.invalid',address:'Test yard',pcbNumber:'TEMP',validFrom:today,validUntil:today},201,true);
    await first(mrf+'proofs/'+vendor.proofFileId,'GET');
    await first(mrf+'vendors/'+vendor.id+'/review','PATCH',{decision:'approved',note:'Confirmed synthetic file'});
    const send = (actor,ref) => actor(mrf+'dispatches','POST',{...shared,authorizationId:vendor.id,quantityKg:'1',
      requestKey:randomUUID(),vehicle:'SAMPLE',invoice:ref,invoiceDate:today,slip:ref,ewayBill:ref},[201,409],true);
    const contenders = await Promise.all([send(first,'ONE'),send(second,'TWO')]);
    assert.equal(contenders.filter(r=>r?.id).length,1);
    assert.ok(contenders.includes('INSUFFICIENT_MRF_STOCK'));
    const [[ledger]] = await db.query("SELECT SUM(IF(stock_effect='out',-quantity_kg,quantity_kg)) AS balance,(SELECT COUNT(*) FROM mrf_dispatch_evidence) AS loads,(SELECT SUM(quantity_kg) FROM mrf_dispatch_allocations) AS allocated FROM mrf_inventory_movements");
    assert.deepEqual([Number(ledger.balance),Number(ledger.loads),Number(ledger.allocated)],[0,1,1]);
    console.log('Two authenticated requests for the last kg produced one dispatch and zero closing stock');
  } finally {
    if (app) await new Promise(resolve=>app.close(resolve));
    await pool.end();
  }
}

try {
  await run();
} catch (error) {
  if (error.code==='EADDRINUSE' && demo) console.error('Port 8080 is busy. Stop the other SWM server before starting the demo.');
  else console.error('Disposable MySQL check failed during',phase,error.code || error.name);
  process.exitCode = 1;
} finally {
  if (child?.exitCode === null && !child.signalCode) child.kill();
  if (db) await db.end().catch(()=>{});
  if (instance?.exitCode === null && !instance.signalCode) {
    const closed = once(instance,'close');
    if (control) {
      await control.query('SHUTDOWN');
      control.destroy();
    } else {
      instance.kill();
    }
    await closed;
  }
  const resolved = await realpath(dir);
  assert.equal(dirname(resolved),root);
  assert.match(basename(resolved),/^swm-disposable-[a-zA-Z0-9]{6}$/);
  await rm(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:500});
  console.log('Removed the temporary MySQL instance');
}
