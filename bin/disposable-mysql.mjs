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
try {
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
  for (const file of migrations.filter(f => /^01[67]_/.test(f))) {
    phase = 'partial migration replay ' + file;
    await db.query(await readFile('database/migrations/'+file,'utf8'));
  }
  console.log('Isolated MySQL schema, ' + migrations.length + ' migrations and additive replays passed');
  phase = 'isolated journey';
  child = spawn(process.execPath,['bin/staging-acceptance.mjs',name,...(process.argv.includes('--browser') ? ['--browser'] : [])],
    {windowsHide:true,stdio:'inherit',env:{...process.env,DB_HOST:'127.0.0.1',DB_PORT:String(port),DB_USER:'swm_test',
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
} catch (error) {
  console.error('Disposable MySQL check failed during',phase,error.code || error.name);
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
