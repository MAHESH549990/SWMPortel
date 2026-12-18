import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { hashPassword } from '../backend/src/auth/passwords.js';

const accounts = {
  admin: 'Demo administrator', client: 'Demo client', driver: 'Demo driver',
  supervisor: 'Demo supervisor', nagar_nigam: 'Demo municipality',
};
const address = role => role+'@example.invalid';

async function populate(db, password) {
  const users = {};
  for (const [role, name] of Object.entries(accounts)) {
    const [user] = await db.execute(
      "INSERT INTO users(name,email,password_hash,role,status,email_verified_at) VALUES(?,?,?,?,'active',UTC_TIMESTAMP())",
      [name,address(role),await hashPassword(password),role]);
    users[role]=user.insertId;
  }
  const {admin,client}=users;
  const [profile]=await db.execute(
    `INSERT INTO client_profiles(client_user_id,company_name,address,onboarding_status,reviewer_user_id,reviewed_at)
     VALUES (?,'Demo Recycling Company','Demo industrial park','approved',?,UTC_TIMESTAMP())`,[client,admin]);
  await db.execute(`INSERT INTO client_profile_contacts(profile_id,contact_order,name,email,email_verified_at)
    VALUES (?,1,'Demo contact',?,UTC_TIMESTAMP())`,[profile.insertId,address('client')]);
  const [[category]]=await db.query('SELECT id FROM waste_categories WHERE enabled=1 ORDER BY id LIMIT 1');
  await db.execute(`INSERT INTO client_waste_disclosures(client_user_id,category_id,estimated_generation_kg_day,status)
    VALUES (?,?,10,'approved')`, [client,category.id]);
  const [yard]=await db.execute("INSERT INTO mrf_facilities(facility_name,created_by) VALUES ('Demo material recovery facility',?)",[admin]);
  for (const [staff,tabs] of [
    [users.supervisor,['client_records','mrf_operations','pickup_assignments','pickup_review']],
    [users.nagar_nigam,['client_records','municipal_reports']],
  ]) {
    await db.execute('INSERT INTO user_client_scopes(user_id,client_user_id,granted_by) VALUES(?,?,?)',[staff,client,admin]);
    await db.execute('INSERT INTO user_facility_scopes(user_id,facility_id,granted_by) VALUES(?,?,?)',[staff,yard.insertId,admin]);
    for (const tab of tabs) {
      await db.execute('INSERT INTO user_tab_permissions(user_id,tab_key,granted_by) VALUES(?,?,?)',[staff,tab,admin]);
    }
  }
}

async function verifyDemo(origin,password) {
  const ready=await fetch(origin+'/ready');
  assert.equal((await ready.json()).status,'ready');
  assert.match(await (await fetch(origin+'/login')).text(),/id="root"/);
  for (const role of Object.keys(accounts)) {
    const csrf=await fetch(origin+'/api/v1/auth/csrf');
    const {csrfToken}=await csrf.json();
    const login=await fetch(origin+'/api/v1/auth/login',{
      method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrfToken,cookie:csrf.headers.get('set-cookie').split(';')[0]},
      body:JSON.stringify({email:address(role),password}),
    });
    assert.equal(login.status,200,role+' sign-in');
    const session=await fetch(origin+'/api/v1/auth/me',{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}});
    const me=(await session.json()).data;
    assert.equal((me.user || me).role,role);
  }
  console.log('Demo login page, readiness and all five role sessions passed');
}

// Called exclusively from the disposable instance after migration and datadir checks.
// The app gets no provider credentials, test data directory or production .env from the shell.
export async function runDemo({dir,port,name,password,ca,interactivePassword}) {
  assert.match(name,/^swm_portal_stage_[a-f0-9]{8}$/);
  assert.match(dir,/[\\/]swm-disposable-[A-Za-z0-9]{6}$/);
  const check=!interactivePassword;
  const localPassword=interactivePassword || randomBytes(24).toString('hex');
  Object.assign(process.env,{
    DB_HOST:'127.0.0.1',DB_PORT:String(port),DB_NAME:name,DB_USER:'swm_test',DB_PASS:password,DB_SSL_CA:ca,
    DB_SSL_CA_BASE64:'',DOTENV_CONFIG_PATH:join(dir,'empty.env'),NODE_ENV:'development',PORT:'8080',
    SESSION_SECRET:randomBytes(48).toString('hex'),APP_URL:'http://127.0.0.1:8080',TRUST_PROXY:'0',
    ENABLE_EMAIL:'false',EMAIL_PROVIDER:'none',MAIL_FROM:'',EMAIL_API_KEY:'',RESEND_TEST_INBOX:'',RESEND_TEST_API_KEY:'',
    REQUIRE_PICKUP_OTP:'false',ENABLE_AI:'false',AI_PROVIDER:'none',AI_API_KEY:'',ENABLE_COMPLIANCE_REMINDERS:'false',
    STORAGE_PROVIDER:'local',STORAGE_LOCAL_PATH:join(dir,'demo-files'),STORAGE_ACCESS_KEY:'',STORAGE_SECRET_KEY:'',
  });
  const {pool}=await import('../backend/src/db/pool.js');
  let server;
  try {
    const [[target]]=await pool.query('SELECT DATABASE() AS db,@@datadir AS location,(SELECT COUNT(*) FROM users) AS accounts');
    assert.equal(target.db,name);
    assert.equal(await realpath(target.location),await realpath(join(dir,'data')));
    assert.equal(Number(target.accounts),0);
    await populate(pool,localPassword);
    const {createApp}=await import('../backend/src/app.js');
    server=createApp().listen(check?0:8080,'127.0.0.1');
    await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    if (check) return await verifyDemo(origin,localPassword);
    console.log('\nSWM local demo   '+origin+'/login\nUse the temporary password you chose for these accounts.');
    for (const role of Object.keys(accounts)) console.log('  '+address(role));
    console.log('\nOnly use sample data. Press Enter to close the demo and erase this session.');
    await new Promise(resolve=>{
      const stop=()=>{
        process.off('SIGINT',stop);
        process.off('SIGTERM',stop);
        process.stdin.off('data',stop);
        process.stdin.off('end',stop);
        process.stdin.pause();
        resolve();
      };
      process.once('SIGINT',stop);
      process.once('SIGTERM',stop);
      process.stdin.once('data',stop);
      process.stdin.once('end',stop);
      process.stdin.resume();
    });
  } finally {
    if (server?.listening) {
      const closed=once(server,'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
    await pool.end();
  }
}
