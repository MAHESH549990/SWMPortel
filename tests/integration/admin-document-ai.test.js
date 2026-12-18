import test from 'node:test';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID,createHash } from 'node:crypto';
import { configureTestEnvironment } from '../helpers/env.js';

configureTestEnvironment();
const storagePath = join(tmpdir(), `swm-document-ai-${randomUUID()}`);
Object.assign(process.env, {
  ENABLE_AI: 'true', AI_PROVIDER: 'openai', AI_API_KEY: 'synthetic-ai-key', AI_MODEL: 'gpt-4o-mini',
  STORAGE_LOCAL_PATH: storagePath,
});

const { pool } = await import('../../backend/src/db/pool.js');
const documentRoutes = (await import('../../backend/src/routes/admin-documents.js')).default;
after(() => pool.end());

test('AI analysis route requires admin, CSRF and confirmation, then persists advisory without changing review status', async () => {
  await mkdir(storagePath, { recursive: true });
  const key = `${randomUUID()}.pdf`;
  const file = Buffer.from('%PDF-synthetic statutory evidence');
  await writeFile(join(storagePath, key), file);

  const originalExecute = pool.execute;
  const originalGetConnection = pool.getConnection;
  const originalFetch = globalThis.fetch;
  let role = 'admin';
  let documentStatus = 'pending_review';
  let providerCalls = 0;
  const storedRows = [];
  const statements = [];
  const advisory = {
    summary: 'A permit is visible with a printed expiry date.',
    documentTypeAssessment: 'matches',
    extractedFields: [{ label: 'Expiry date', value: '2027-03-31', confidence: 'medium', evidence: 'Valid until 31 March 2027' }],
    potentialIssues: [], unreadableSections: [], needsHumanReview: true,
  };
  pool.execute = async (sql, values = []) => {
    const statement = String(sql);
    statements.push(statement);
    if (statement.includes('SELECT id, name, email, role, status, email_verified_at FROM users')) return [[{ id: 41, name: 'Synthetic reviewer', email: 'reviewer@example.test', role, status: 'active' }], []];
    if (statement.includes('FROM client_statutory_documents WHERE id=?')) return [[{ id: 9, client_user_id: 52, document_type: 'Consent to Operate', valid_from: '2026-01-01', valid_until: '2027-01-01', storage_key: key, mime_type: 'application/pdf', byte_size: file.length, sha256:createHash('sha256').update(file).digest('hex'), status: documentStatus }], []];
    throw new Error(`Unexpected pool query: ${statement}`);
  };
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, values = []) {
      const statement = String(sql);
      statements.push(statement);
      if (statement.includes('INSERT INTO statutory_document_ai_analyses')) {
        storedRows.push({ status: values[3], result: values[4] ? JSON.parse(values[4]) : null, failureCode: values[5] });
        return [{ insertId: 601 }, []];
      }
      if (statement.includes('INSERT INTO audit_events')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected connection query: ${statement}`);
    },
  };
  pool.getConnection = async () => connection;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.session = { userId: 41, csrfToken: 'synthetic-csrf' }; req.requestId = 'synthetic-ai-request'; next(); });
  app.use('/api/v1/admin/documents', documentRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/admin/documents/9/ai-analysis`;
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith('https://api.openai.com/')) {
      providerCalls += 1;
      const request = JSON.parse(options.body);
      assert.equal(request.store, false);
      assert.equal(options.headers.Authorization, 'Bearer synthetic-ai-key');
      return new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(advisory) }] }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalFetch(input, options);
  };

  try {
    role = 'client';
    const deniedRole = await originalFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'synthetic-csrf' }, body: JSON.stringify({ confirmExternalProcessing: true }) });
    assert.equal(deniedRole.status, 403);

    role = 'admin';
    const missingConsent = await originalFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'synthetic-csrf' }, body: JSON.stringify({}) });
    assert.equal(missingConsent.status, 422);
    assert.equal(providerCalls, 0);

    documentStatus = 'approved';
    const noLongerPending = await originalFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'synthetic-csrf' }, body: JSON.stringify({ confirmExternalProcessing: true }) });
    assert.equal(noLongerPending.status, 409);
    assert.equal(providerCalls, 0);

    documentStatus = 'pending_review';
    await writeFile(join(storagePath,key),Buffer.from('%PDF-'+ 'X'.repeat(file.length-5)));
    const corrupted=await originalFetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'synthetic-csrf'},body:JSON.stringify({confirmExternalProcessing:true})});
    assert.equal(corrupted.status,409);
    assert.equal(providerCalls,0);
    await writeFile(join(storagePath,key),file);
    const completed = await originalFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'synthetic-csrf' }, body: JSON.stringify({ confirmExternalProcessing: true }) });
    assert.equal(completed.status, 200);
    const payload = await completed.json();
    assert.equal(payload.data.humanDecisionRequired, true);
    assert.equal(payload.data.result.needsHumanReview, true);
    assert.equal(providerCalls, 1);
    assert.deepEqual(storedRows, [{ status: 'completed', result: advisory, failureCode: null }]);
    assert.equal(statements.some((sql) => /UPDATE\s+client_statutory_documents/i.test(sql)), false);
  } finally {
    globalThis.fetch = originalFetch;
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(storagePath, { recursive: true, force: true });
  }
});
