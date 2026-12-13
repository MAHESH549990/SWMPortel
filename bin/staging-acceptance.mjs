// Run explicitly with a disposable, migrated staging schema. No external email.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const schema = process.argv[2];
const browserChecks = process.argv.includes('--browser');
assert.match(schema ?? '', /^swm_portal_stage_[a-f0-9]{8}$/);
const run = randomBytes(8).toString('hex');
const directory = await mkdtemp(join(tmpdir(), 'swm-acceptance-'));
Object.assign(process.env, {
  DB_NAME: schema, NODE_ENV: 'test', APP_URL: 'http://127.0.0.1',
  SESSION_SECRET: randomBytes(48).toString('hex'), TRUST_PROXY: '0',
  STORAGE_PROVIDER: 'local', STORAGE_LOCAL_PATH: directory, ENABLE_AI: 'false',
  ENABLE_EMAIL: 'true', EMAIL_PROVIDER: 'resend', EMAIL_API_KEY: 'test-only',
  MAIL_FROM: 'portal@example.invalid', ENABLE_COMPLIANCE_REMINDERS: 'false', REQUIRE_PICKUP_OTP: 'true',
});

let pool, db, server, origin;
let requests = 0;
const http = globalThis.fetch;
const messages = [];
let failDelivery = false;
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.resend.com/emails');
  const mail = JSON.parse(options.body);
  assert.ok(mail.to.every(address => address.endsWith('@example.invalid')));
  if (failDelivery) return new Response(null, { status: 503 });
  messages.push(mail);
  return new Response(null, { status: 202 });
};

// Use the real routes, login, session store and DB. Route-level transactions
// are savepoints on one connection. No fixture is committed or visible to
// other sessions. This suite does not exercise concurrent DB connections.
async function start() {
  const { env } = await import('../backend/src/config/env.js');
  assert.equal(env.database.name, schema);
  assert.equal(env.database.ssl?.rejectUnauthorized, true);
  ({ pool } = await import('../backend/src/db/pool.js'));
  db = await pool.getConnection();
  const [[target]] = await db.query('SELECT DATABASE() AS db');
  assert.equal(target.db, schema);
  const [[other]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE email NOT LIKE '%@example.invalid'");
  assert.equal(Number(other.n), 0, 'Use a synthetic staging schema');
  await db.beginTransaction();
  const query = db.query.bind(db);
  const execute = db.execute.bind(db);
  const scoped = {
    query, execute, release() {},
    beginTransaction: () => query('SAVEPOINT request_scope'),
    commit: () => query('RELEASE SAVEPOINT request_scope'),
    rollback: () => query('ROLLBACK TO SAVEPOINT request_scope'),
  };
  pool.query = query;
  pool.execute = (sql, values) => values?.length ? execute(sql, values) : query(sql);
  pool.getConnection = async () => scoped;
  const { createApp } = await import('../backend/src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const ready = await http(origin + '/ready');
  assert.equal((await ready.json()).status, 'ready');
  console.log('Staging ready, transaction open');
}

function session(bearer) {
  let cookie, csrf;
  return async (path, method = 'GET', body, expected = [200, 201, 202], extra = {}) => {
    const headers = { ...extra };
    if (bearer) headers.authorization = 'Bearer ' + bearer;
    if (cookie) headers.cookie = cookie;
    if (csrf) headers['x-csrf-token'] = csrf;
    if (body && !Buffer.isBuffer(body)) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await http(origin + '/api/v1/' + path, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(45000) });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const json = response.headers.get('content-type')?.includes('application/json');
    const payload = json ? await response.json() : Buffer.from(await response.arrayBuffer());
    assert.ok([expected].flat().includes(response.status), method + ' ' + path + ' gave ' + response.status + ' ' + (payload.error?.code || ''));
    ++requests;
    csrf = payload.csrfToken || payload.data?.csrfToken || csrf;
    return payload.data ?? payload;
  };
}

const fixture = role => ({ name: 'Staging ' + role, email: role + '-' + run + '@example.invalid', password: randomBytes(24).toString('hex') });
const credentials = ({ email, password }) => ({ email, password });
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const approved = { decision: 'approved' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const metadata = data => ({ 'content-type': 'image/png', 'x-document-metadata': Buffer.from(JSON.stringify(data)).toString('base64') });

async function verifyMail(api, email) {
  const [[mail]] = await db.execute('SELECT text_body FROM email_outbox WHERE recipient_email=? ORDER BY id DESC LIMIT 1', [email]);
  const token = mail?.text_body.match(/token=([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(token, 'Expected a verification link');
  await api('auth/email-verification/complete', 'POST', { token }, 200);
  await api('auth/email-verification/complete', 'POST', { token }, 400);
}

async function journey() {
  const { hashPassword } = await import('../backend/src/auth/passwords.js');
  const admin = session(), client = session(), supervisor = session(), municipal = session();
  const bootstrap = fixture('admin');
  const logins = { admin: bootstrap };
  await db.execute("INSERT INTO users(name,email,password_hash,role,status) VALUES (?,?,?,'admin','active')",
    [bootstrap.name, bootstrap.email, await hashPassword(bootstrap.password)]);
  await admin('auth/csrf');
  await admin('auth/login', 'POST', credentials(bootstrap));
  const account = fixture('client');
  logins.client = account;
  await client('auth/signup', 'POST', account, 419);
  await client('auth/csrf');
  const { id: clientId } = await client('auth/signup', 'POST', account, 201);
  await client('auth/login', 'POST', credentials(account), 403);
  await admin('admin/users/' + clientId + '/status', 'PATCH', { status: 'active' });
  await verifyMail(client, account.email);
  await client('auth/login', 'POST', credentials(account));
  await client('admin/overview', 'GET', undefined, 403);
  const contact = fixture('recipient').email;
  await client('clients/me/profile', 'PUT', {
    intent: 'submit', companyName: 'Sample recycling facility', address: 'Test site', productsManufactured: 'Packaging',
    productionCapacity: 20, productionCapacityUnit: 'kg', cpcbPortalId: 'TEST', manpower: 2,
    geofence: { minLat: 10, minLng: 10, maxLat: 11, maxLng: 11 },
    contacts: [{ name: 'Test recipient', mobile: '0000000000', email: contact }, {}, {}],
  }, 202);
  const review = (await admin('admin/profile-requests')).requests.find(row => row.clientUserId === clientId);
  await admin('admin/profile-requests/' + review.id, 'PATCH', approved);
  const verifyPath = 'auth/contact-verification/request';
  await admin(verifyPath, 'POST', {}, 403);
  await client(verifyPath, 'POST', {}, 202);
  await verifyMail(client, contact);
  assert.equal((await client('clients/me/profile')).profile.contacts[0].emailVerified, true);
  await client(verifyPath, 'POST', {}, 409);
  console.log('Access, Form 1, primary email verification and replay checks passed');

  const [[category]] = await db.query("SELECT id FROM waste_categories WHERE enabled=1 AND name='Electrical and electronic'");
  const categoryId = Number(category.id);
  const { id: disclosureId } = await client('clients/me/waste-disclosures', 'POST', {
    intent: 'submit', categoryId, estimatedGenerationKgDay: 10, disposalMode: 'Recycle', agencyName: 'Test recycler',
    disposalFrequency: 'weekly', customIntervalDays: null, weightThresholdKg: 10, agencySelection: 'direct',
  }, 202);
  const pending = (await admin('admin/waste/disclosure-requests')).requests.find(row => row.disclosureId === disclosureId);
  await admin('admin/waste/disclosure-requests/' + pending.requestId + '/review', 'PATCH', approved);
  const bagRule = { clientId, categoryId, colour: 'Test blue', capacityKg: 6, supplyMode: 'issued', reorderAt: 3 };
  await client('bags/types', 'POST', bagRule, 403);
  const { typeId } = await admin('bags/types', 'POST', bagRule);
  await admin('bags/types', 'POST', bagRule, 409);
  const issue = { typeId, action: 'issued', quantity: 5, reason: 'Test supply', reference: randomUUID() };
  await client('bags/stock', 'POST', issue, 403);
  await admin('bags/stock', 'POST', issue);
  await admin('bags/stock', 'POST', issue, 409);
  await client('bags/stock', 'POST', { ...issue, action: 'damaged', quantity: 1, reference: randomUUID() });
  const logPath = 'clients/me/daily-waste-logs';
  const baseLog = { disclosureId, measuredOn: today, measuredWeightKg: 10 };
  await client(logPath, 'POST', baseLog, 422);
  const makeLog = weights => ({ ...baseLog, packing: { typeId, weights, reference: randomUUID() } });
  await client(logPath, 'POST', makeLog([7,3]), 422);
  await client(logPath, 'POST', makeLog([6,3]), 422);
  await client(logPath, 'POST', makeLog([2,2,2,2,2]), 409);
  const packed = makeLog([4,6]);
  const { id: dailyLogId } = await client(logPath, 'POST', packed);
  await client(logPath, 'POST', packed, 409);
  const register = 'bags?date=' + today;
  await client(register + '&clientId=' + (clientId + 1), 'GET', undefined, 403);
  const { bags, rules, summary: bagSummary } = await client(register);
  assert.equal(bags.length, 2);
  assert.equal(Number(bagSummary[0].kg), 10);
  assert.equal(rules[0].issued - rules[0].used - rules[0].damaged, 2);
  // Add a second tenant only to the private, transient MySQL rehearsal.
  let unrelated;
  if (process.env.DB_HOST === '127.0.0.1' && process.env.DB_USER === 'swm_test') {
    const other = fixture('unrelated');
    await db.execute("INSERT INTO users(name,email,password_hash,role,status,email_verified_at) VALUES (?,?,?,'client','active',UTC_TIMESTAMP())",
      [other.name,other.email,await hashPassword(other.password)]);
    unrelated = session();
    await unrelated('auth/csrf');
    await unrelated('auth/login','POST',credentials(other));
    const view = await unrelated(register);
    assert.deepEqual([view.bags.length,view.rules.length,view.events.length,view.summary.length],[0,0,0,0]);
    await unrelated('bags/' + bags[0].id + '/stamps','GET',undefined,404);
    await unrelated('bags/stock','POST',{ ...issue,action:'damaged',quantity:1,reference:randomUUID() },404);
  }
  const bagCodes = bags.map(b => b.label_code);
  const bagIds = bags.map(b => Number(b.id));
  const allocation = { allocations: [{ dailyLogId, requestedWeightKg: 10, bagIds }] };
  await client('clients/me/pickups', 'POST', { allocations: [{ dailyLogId, requestedWeightKg: 10 }] }, 409);
  const partial = { allocations: [{dailyLogId, requestedWeightKg: Number(bags[0].net_kg), bagIds: [bagIds[0]]}] };
  const reserved = await client('clients/me/pickups', 'POST', partial);
  await client('clients/me/pickups', 'POST', partial, 409);
  await client('clients/me/pickups/' + reserved.id + '/cancel', 'PATCH', {});
  await admin('admin/compliance/rules', 'POST', {
    ruleKey:'staging_threshold', ruleType:'waste_threshold', subjectType:'all', daysBefore:0, repeatEveryDays:null, enabled:true,
  });
  const pendingFindings = async () => (await admin('admin/compliance/findings')).findings.filter(f => f.sourceType === 'daily_waste_log');
  const { id: pickupId } = await client('clients/me/pickups', 'POST', allocation, 201);
  await client('clients/me/pickups', 'POST', allocation, 409);
  assert.equal((await client('clients/me/pickups')).logs.find(row => row.id === dailyLogId).availableWeightKg, 0);
  assert.equal(Number((await pendingFindings())[0].measuredKg), 10);
  console.log('Forms 2 and 3, pickup and allocation checks passed');

  const { id: facilityId } = await admin('admin/mrf/facilities', 'POST', { facilityName: 'Staging ' + run });
  const { id: otherFacility } = await admin('admin/mrf/facilities', 'POST', { facilityName: 'Other ' + run });
  for (const [role, api, tabs] of [
    ['supervisor', supervisor, ['pickup_assignments', 'pickup_review']],
    ['nagar_nigam', municipal, ['municipal_reports']],
  ]) {
    const user = fixture(role);
    logins[role] = user;
    const { userId } = await admin('admin/staff-access', 'POST', { ...user, role });
    await api('auth/csrf');
    await verifyMail(api, user.email);
    await api('auth/login', 'POST', credentials(user));
    await api('staff/clients', 'GET', undefined, 403);
    await admin('admin/staff-access/' + userId, 'PUT', {
      clientUserIds: [clientId], facilityIds: [facilityId], tabKeys: ['mrf_operations', 'client_records', ...tabs],
    });
    assert.deepEqual((await api('staff/clients')).clients.map(row => row.id), [clientId]);
    assert.deepEqual((await api('staff/facilities')).facilities.map(row => row.id), [facilityId]);
  }
  await municipal('staff/pickup-reviews', 'GET', undefined, 403);
  await supervisor('staff/municipal-summary', 'GET', undefined, 403);
  const driverAccount = fixture('driver');
  logins.driver = driverAccount;
  const { driver } = await admin('admin/drivers', 'POST', driverAccount);
  await verifyMail(admin, driverAccount.email);
  const { accessToken } = await session()('auth/mobile/login', 'POST', credentials(driverAccount));
  const phone = session(accessToken);
  const assign = { driverUserId: driver.id, vehicleNumber: 'TEST-123', scheduledAt: new Date(Date.now() + 3600000).toISOString() };
  assert.ok((await supervisor('staff/pickup-assignments')).pickups.some(row => row.id === pickupId));
  await supervisor('staff/pickup-assignments/' + pickupId, 'PATCH', assign);
  assert.ok((await phone('driver/pickups')).pickups.some(row => row.id === pickupId));
  const pickup = 'driver/pickups/' + pickupId;
  const issueReport = {counted:1,reason:'One label not visible'};
  await client(pickup + '/bag-issue','POST',issueReport,403);
  await phone(pickup + '/bag-issue','POST',issueReport,201);
  await phone(pickup + '/bag-issue','POST',issueReport,201);
  const notices = (await admin('notifications/me')).notifications;
  assert.equal(notices.filter(n => n.event_key.startsWith('bag.issue:')).length,1);
  assert.equal(notices.filter(n => n.event_key.startsWith('bag.stock:')).length,1);
  await phone(pickup + '/tracking/start', 'POST', { consent: false }, 422);
  const tracking = await phone(pickup + '/tracking/start', 'POST', { consent: true });
  const point = { latitude: 10.5, longitude: 10.5, accuracy: 5, time: Date.now() };
  const ingest = (status, sample = point) => session()('location-ingest/' + tracking.sessionId, 'POST', sample, status, { 'x-swm-tracking-token': tracking.uploadToken });
  await ingest(422, { ...point, time: point.time - 3600000 });
  await ingest(202, { ...point, time: point.time + 2000 });
  await ingest(202, { ...point, time: point.time + 1000, latitude: 11.5 });
  assert.equal((await ingest(202)).geofenceStatus, 'inside');
  assert.equal((await ingest(202)).duplicate, true);
  for (const [api, path] of [[supervisor, 'staff/pickup-tracking'], [admin, 'admin/pickups/tracking']]) {
    const view = (await api(path)).sessions.find(row => row.pickupId === pickupId);
    assert.equal(view.latitude, point.latitude);
    assert.equal(view.longitude, point.longitude);
  }
  await municipal('admin/pickups/tracking', 'GET', undefined, 403);
  console.log('Staff permissions, assignment, mobile login, GPS and both monitors passed');
  const proof = { allocations: [{ dailyLogId, collectedWeightKg: 10 }], gpsLat: point.latitude,
    gpsLng: point.longitude, gpsAccuracyM: point.accuracy, gpsCapturedAt: new Date().toISOString(), vendorName: 'Test recycler' };
  await phone(pickup + '/submit', 'POST', proof, 422);
  await phone(pickup + '/photo', 'POST', png.subarray(0, 20), 422, metadata({}));
  await phone(pickup + '/photo', 'POST', png, 201, metadata({}));
  const evidence = 'pickup-evidence/' + pickupId;
  await admin(evidence + '/photo?copy=stamped', 'GET', undefined, 409);
  await phone(register, 'GET', undefined, 403);
  await phone(pickup + '/submit', 'POST', proof, 409);
  await phone(pickup + '/submit', 'POST', { ...proof, bagCodes: [bagCodes[0],bagCodes[0]] }, 409);
  proof.bagCodes = bagCodes;
  assert.equal((await phone(pickup + '/submit', 'POST', proof)).status, 'driver_picked');
  assert.deepEqual(await client(evidence + '/photo'), png);
  const stamped = await supervisor(evidence + '/photo?copy=stamped');
  assert.equal(stamped.subarray(0, 3).toString('hex'), 'ffd8ff');
  assert.deepEqual(await admin(evidence + '/photo'), png);
  await municipal(evidence + '/photo?copy=stamped', 'GET', undefined, 404);
  await municipal(evidence + '/timeline', 'GET', undefined, 404);
  assert.ok((await supervisor(evidence + '/timeline')).events.some(event => event.label === 'Collection reported'));
  await supervisor('staff/pickup-reviews');
  await supervisor('staff/pickup-reviews/' + pickupId, 'PATCH', { decision: 'reviewed' });
  const receipt = 'clients/me/pickups/' + pickupId;
  const confirm = (code, expected) => client(receipt + '/confirm', 'PATCH', { decision: 'confirmed', code }, expected);
  await confirm(undefined, 422);
  const requestCode = status => client(receipt + '/confirmation-code', 'POST', {}, status);
  failDelivery = true;
  await requestCode(503);
  failDelivery = false;
  await confirm('000000', 409);
  const ageChallenge = () => db.execute("UPDATE auth_challenges SET created_at=UTC_TIMESTAMP()-INTERVAL 11 MINUTE,expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE user_id=? AND resource_id=? AND purpose='pickup_confirmation'", [clientId, pickupId]);
  await ageChallenge();
  await requestCode(202);
  const readCode = () => {
    const mail = messages.at(-1);
    assert.deepEqual(mail.to, [contact]);
    const code = mail.text.match(/\b\d{6}\b/)?.[0];
    assert.ok(code);
    return code;
  };
  const expired = readCode();
  await ageChallenge();
  await confirm(expired, 409);
  await requestCode(202);
  const code = readCode();
  await confirm(code === '000000' ? '111111' : '000000', 422);
  assert.equal((await confirm(code, 200)).status, 'completed');
  await confirm(code, 409);
  await ingest(401);
  await phone('auth/mobile/logout', 'POST', {});
  await phone('driver/pickups', 'GET', undefined, 401);
  console.log('Photo, review, simulated provider failure, expired, wrong, valid and replayed OTP, tracking closure and logout passed');

  const mrf = 'admin/mrf';
  const receive = mrf + '/receipts/' + pickupId;
  await municipal(receive, 'POST', { facilityId }, 403);
  await supervisor(receive, 'POST', { facilityId: otherFacility }, 404);
  await supervisor(receive, 'POST', { facilityId }, 409);
  await supervisor(receive, 'POST', { facilityId, bagCodes }, 201);
  assert.equal(Number((await admin(register)).collected[0].collected), 2);
  const bagHistory = await client('bags/' + bagIds[0] + '/stamps');
  assert.deepEqual(bagHistory.stamps.map(row => row.stage), ['packed','requested','cancelled','requested','assigned','collected','reviewed','confirmed','facility_checked']);
  await municipal('bags/' + bagIds[0] + '/stamps', 'GET', undefined, 403);
  await admin('bags/stock', 'POST', { ...issue, quantity: 0, action: 'disabled', reference: randomUUID() });
  console.log('Bag issue, packing, reservation, scans and nine custody stamps passed');
  await supervisor(receive, 'POST', { facilityId }, 409);
  const inventory = await supervisor(mrf);
  assert.deepEqual(inventory.facilities.map(row => Number(row.id)), [facilityId]);
  const movement = inventory.movements.find(row => Number(row.pickupId) === pickupId);
  assert.equal(Number(movement.quantityKg), 10);
  const sourceMovementId = Number(movement.id);
  await supervisor(mrf + '/quality-assessments', 'POST', { sourceMovementId, grade: 'A', sampledKg: '1', contaminatedKg: '0.02' });
  const processing = { facilityId, inputCategoryId: categoryId, outputCategoryId: categoryId, inputKg: '5', recoveredKg: '4', lossKg: '1' };
  await supervisor(mrf + '/processing', 'POST', { ...processing, lossKg: '0' }, 422);
  await supervisor(mrf + '/processing', 'POST', processing, 201);
  const dispatch = { facilityId, categoryId, quantityKg: '3', counterparty: 'Test recycler', referenceNumber: run };
  await supervisor(mrf + '/dispatches', 'POST', { ...dispatch, quantityKg: '10' }, 409);
  const { id: dispatchMovementId } = await supervisor(mrf + '/dispatches', 'POST', dispatch, 201);
  const recycler = { dispatchMovementId, recyclerName: dispatch.counterparty, recyclerAuthorization: 'TEST', receiptReference: run, receivedOn: today, receivedKg: '3' };
  await supervisor(mrf + '/recycler-receipts', 'POST', { ...recycler, receivedKg: '2' }, 422);
  await supervisor(mrf + '/recycler-receipts', 'POST', recycler, 201);
  const summary = await municipal('staff/municipal-summary');
  assert.deepEqual(summary.clients.map(row => row.measuredKg), [10]);
  assert.deepEqual(summary.facilities.map(row => row.stockKg), [6]);
  const report = await admin('admin/insights/reports/summary?facilityId=' + facilityId);
  assert.equal(Number(report.quantitiesKg.closingKg), 6);
  assert.equal(Number(report.quantitiesKg.receivedKg), 10);
  assert.equal(Number(report.quantitiesKg.dispatchedKg), 3);
  assert.equal(Number(report.quantitiesKg.processingLossKg), 1);
  assert.deepEqual(report.reconciliation, []);
  const history = (await client(evidence + '/timeline')).events;
  assert.equal(history[0].label, 'Pickup requested');
  assert.equal(history.at(-1).label, 'Received at MRF');
  assert.equal(history.at(-1).weightKg, 10);
  console.log('MRF scope, receipt, quality, mass balance, dispatch, recycler and municipal reconciliation passed');

  const doc = await client('clients/me/statutory-documents', 'POST', png, 201, metadata({
    documentType: 'CTO', documentName: 'Sample certificate', validFrom: today, validUntil: today,
  }));
  await admin('admin/documents/' + doc.id + '/review', 'PATCH', approved);
  assert.deepEqual(await client('document-files/' + doc.id), png);
  const form = 'clients/me/documentary-evidence';
  const { id } = await client(form, 'POST', { categoryId, evidenceDate: today, quantityKg: '10', dailyWasteLogId: dailyLogId,
    pickupId, mrfMovementId: sourceMovementId, weighbridgeSlipNumber: run, recyclerName: 'Test recycler', pcbRegistration: 'TEST', gstInvoiceNumber: run, ewayBillNumber: run });
  const draft = form + '/' + id;
  await client(draft + '/submit', 'POST', {}, 422);
  const file = await client(draft + '/attachments', 'POST', png, 201, metadata({ documentType: 'weighbridge_slip', originalName: 'sample.png' }));
  await client(draft + '/submit', 'POST', {}, 202);
  await admin('admin/documentary-evidence/' + id + '/review', 'PATCH', approved);
  assert.deepEqual(await admin('evidence-files/' + file.id), png);
  for (const path of ['overview', 'audit-log', 'drivers', 'pickups', 'daily-waste-logs', 'insights/evidence', 'insights/reports/overview', 'compliance/findings']) {
    await admin('admin/' + path);
  }
  for (const path of ['documentary-evidence', 'insights/evidence']) {
    const csv = await admin('admin/' + path + '/export.csv', 'POST', {});
    assert.ok(Buffer.isBuffer(csv) && csv.length > 10);
  }
  await admin('admin/compliance/run', 'POST', {});
  assert.equal((await admin('admin/compliance/run', 'POST', {})).skipped, true);
  await client('notifications/me');
  assert.equal((await pendingFindings()).length, 0, 'confirmed pickup must clear the threshold');
  const additionalLogs = [];
  for (const measuredWeightKg of [3, 2]) {
    const row = await client('clients/me/daily-waste-logs', 'POST', { disclosureId, measuredOn: today, measuredWeightKg });
    additionalLogs.push({ dailyLogId: row.id, requestedWeightKg: measuredWeightKg });
  }
  const previousDay = new Date(Date.parse(today) - 86400000).toISOString().slice(0,10);
  for (const kg of [4,2]) {
    await client(logPath, 'POST', { disclosureId, measuredOn:previousDay, measuredWeightKg:kg });
  }
  const remaining = await pendingFindings();
  assert.equal(remaining.length,1);
  assert.equal(Number(remaining[0].measuredKg),11);
  assert.equal(remaining[0].measuredOn, previousDay);
  console.log('Threshold at 10 kg, confirmed subtraction and 11 kg accumulated across days passed');
  const second = await client('clients/me/pickups', 'POST', { allocations: additionalLogs }, 201);
  await supervisor('staff/pickup-assignments/' + second.id, 'PATCH', assign);
  const deviceLogin = await session()('auth/mobile/login', 'POST', credentials(driverAccount));
  const device = session(deviceLogin.accessToken);
  const followUp = 'driver/pickups/' + second.id;
  const share = await device(followUp + '/tracking/start', 'POST', { consent: true });
  const liveSample = status => session()('location-ingest/' + share.sessionId, 'POST', { ...point, time: Date.now() }, status, { 'x-swm-tracking-token': share.uploadToken });
  await liveSample(202);
  await device(followUp + '/photo', 'POST', png, 201, metadata({}));
  const record = weights => device(followUp + '/submit', 'POST', {
    ...proof, bagCodes: [], gpsLat: 11.5, gpsCapturedAt: new Date().toISOString(),
    allocations: additionalLogs.map(({ dailyLogId }, i) => ({ dailyLogId, collectedWeightKg: weights[i] })),
  }, [201, 422]);
  assert.equal((await record([4, 1])).error.code, 'SOURCE_WEIGHT_EXCEEDED');
  assert.equal((await record([3, 2])).status, 'exception');
  await supervisor('staff/pickup-reviews/' + second.id, 'PATCH', { decision: 'reviewed' }, 409);
  await admin('admin/pickups/' + second.id + '/review', 'PATCH', { decision: 'reviewed' }, 409);
  await supervisor('staff/pickup-reviews/' + second.id, 'PATCH', { decision: 'exception', remarks: 'Verify reported collection point.' });
  const correctPath = 'staff/pickup-reviews/' + second.id;
  await supervisor(correctPath, 'PATCH', {decision:'correction'}, 422);
  const {revision} = await supervisor(correctPath,'PATCH',{decision:'correction', remarks:'Collect new photo and location at the approved point.'});
  const revisionPhoto = 'pickup-evidence/' + second.id + '/photo?revision=' + revision;
  assert.deepEqual(await client(revisionPhoto), png);
  await municipal(revisionPhoto, 'GET', undefined, 404);
  if (unrelated) {
    await unrelated(revisionPhoto,'GET',undefined,404);
    await unrelated('pickup-evidence/' + second.id + '/timeline','GET',undefined,404);
    await unrelated('pickup-evidence/' + second.id + '/photo','GET',undefined,404);
    await unrelated('document-files/' + doc.id,'GET',undefined,404);
    await unrelated('evidence-files/' + file.id,'GET',undefined,404);
    console.log('Isolation checks passed for unrelated client, original and archived photos and private files');
  }
  const retry = { ...proof, bagCodes: [], revision, gpsCapturedAt:new Date().toISOString(),
    allocations: additionalLogs.map(({ dailyLogId, requestedWeightKg }) => ({ dailyLogId, collectedWeightKg:requestedWeightKg })) };
  await device(followUp + '/submit', 'POST', retry, 422);
  await device(followUp + '/photo', 'POST', png, 409, metadata({}));
  const replacement = await (await import('sharp')).default(png).resize(24,24).png().toBuffer();
  await device(followUp + '/photo?revision=' + revision, 'POST', replacement, 201, metadata({}));
  await admin('pickup-evidence/' + second.id + '/photo?copy=stamped', 'GET', undefined, 409);
  assert.equal((await device(followUp + '/submit', 'POST', retry)).status,'driver_picked');
  assert.deepEqual(await client(revisionPhoto), png);
  assert.deepEqual(await client('pickup-evidence/' + second.id + '/photo'),replacement);
  const previous = (await supervisor('pickup-evidence/' + second.id + '/timeline')).corrections;
  assert.equal(previous[0].gpsCheck,'outside');
  assert.equal(previous[0].allocations.length,2);
  await supervisor(correctPath,'PATCH',{decision:'reviewed'},409);
  await supervisor(correctPath,'PATCH',{decision:'reviewed',revision},200);
  console.log('Archive, original and replacement, stale review rejection and corrected pickup checks passed');
  if (browserChecks) {
    const { checkPortal } = await import('./staging-browser.mjs');
    await admin('bags/stock', 'POST', { ...issue,quantity:0,action:'enabled', reference:randomUUID() });
    const thirdLog = await client(logPath, 'POST', makeLog([6,4]));
    const bagsToCheck = (await client(register)).bags.filter(b => Number(b.log_id) === thirdLog.id);
    const third = await client('clients/me/pickups', 'POST', {allocations:[{
      dailyLogId:thirdLog.id, requestedWeightKg:10, bagIds:bagsToCheck.map(b=>Number(b.id)),
    }]});
    await admin('admin/pickups/' + third.id + '/assign','PATCH',assign);
    await checkPortal(origin, logins, bagsToCheck.map(b => b.label_code));
  }
  await device('auth/mobile/logout', 'POST', {});
  await liveSample(401);
  await admin('admin/users/' + clientId + '/status', 'PATCH', { status: 'disabled' });
  await client('auth/me', 'GET', undefined, 401);
  console.log('Forms 4 and 5, private files, reports, CSV, reminder idempotency and access revocation passed');

}

try {
  await start();
  await journey();
  console.log(requests + ' HTTP checks passed');
} catch (error) {
  console.error('Failed after', requests, 'requests:', error.code === 'ERR_ASSERTION' ? error.message : error.code || error.name, error.stack?.split('\n').filter(line => /staging-(acceptance|browser)\.mjs:/.test(line)).slice(0, 3));
  process.exitCode = 1;
} finally {
  globalThis.fetch = http;
  try {
    if (server) await new Promise(resolve => server.close(resolve));
    if (db) {
      await db.rollback();
      const [[left]] = await db.execute('SELECT COUNT(*) AS n FROM users WHERE email LIKE ?', ['%-' + run + '@example.invalid']);
      assert.equal(Number(left.n), 0);
      console.log('Rolled back and verified fixture accounts absent');
    }
  } finally {
    db?.release();
    await pool?.end();
    await rm(directory, { recursive: true, force: true });
  }
}
