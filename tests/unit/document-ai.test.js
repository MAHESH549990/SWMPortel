import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeStatutoryDocument, buildDocumentAnalysisRequest } from '../../backend/src/services/document-ai.js';

const sample = {
  summary: 'A permit is visible with a printed expiry date.',
  documentTypeAssessment: 'matches',
  extractedFields: [{ label: 'Expiry date', value: '2027-03-31', confidence: 'medium', evidence: 'Valid until 31 March 2027' }],
  potentialIssues: [],
  unreadableSections: [],
  needsHumanReview: true,
};
const mockResponse = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });

test('analysis request uses bounded PDF input, structured output and no stored provider response', () => {
  const request = buildDocumentAnalysisRequest({ buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', documentType: 'Consent to Operate', validFrom: '2026-01-01', validUntil: '2027-01-01', model: 'gpt-4o-mini' });
  assert.equal(request.store, false);
  assert.equal(request.model, 'gpt-4o-mini');
  assert.equal(request.text.format.type, 'json_schema');
  assert.equal(request.input[0].content[1].type, 'input_file');
  assert.match(request.input[0].content[1].file_data, /^data:application\/pdf;base64,/);
  assert.match(request.instructions, /untrusted input/);
  assert.match(request.instructions, /human reviewer/);
  assert.doesNotMatch(JSON.stringify(request), /client@example\.org|customer name/i);
});

test('analysis request sends image evidence as an image input', () => {
  const request = buildDocumentAnalysisRequest({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]), mimeType: 'image/jpeg', documentType: 'PCB authorization', model: 'gpt-4o-mini' });
  assert.equal(request.input[0].content[1].type, 'input_image');
  assert.match(request.input[0].content[1].image_url, /^data:image\/jpeg;base64,/);
});

test('analysis extracts only validated structured output and sends the key only as a bearer header', async () => {
  let sentUrl; let sentOptions;
  const result = await analyzeStatutoryDocument({
    buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', documentType: 'Consent to Operate', apiKey: 'synthetic-secret', model: 'gpt-4o-mini',
    fetchImpl: async (url, options) => { sentUrl = url; sentOptions = options; return mockResponse({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(sample) }] }] }); },
  });
  assert.equal(sentUrl, 'https://api.openai.com/v1/responses');
  assert.equal(sentOptions.headers.Authorization, 'Bearer synthetic-secret');
  assert.doesNotMatch(sentOptions.body, /synthetic-secret/);
  assert.deepEqual(result, sample);
});

test('provider errors are sanitized and malformed or non-advisory output is rejected', async () => {
  await assert.rejects(
    analyzeStatutoryDocument({ buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', apiKey: 'synthetic-secret', model: 'gpt-4o-mini', fetchImpl: async () => mockResponse({ error: { message: 'private provider response text' } }, 401) }),
    (error) => error.code === 'AI_PROVIDER_AUTH_FAILED' && !error.message.includes('private provider response text'),
  );
  await assert.rejects(
    analyzeStatutoryDocument({ buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', apiKey: 'synthetic-secret', model: 'gpt-4o-mini', fetchImpl: async () => mockResponse({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...sample, needsHumanReview: false }) }] }] }) }),
    (error) => error.code === 'AI_PROVIDER_INVALID_RESPONSE',
  );
  await assert.rejects(
    analyzeStatutoryDocument({ buffer: Buffer.from('%PDF-synthetic'), mimeType: 'application/pdf', apiKey: 'synthetic-secret', model: 'gpt-4o-mini', fetchImpl: async () => { throw new Error('provider network detail'); } }),
    (error) => error.code === 'AI_PROVIDER_UNAVAILABLE' && !error.message.includes('provider network detail'),
  );
});

test('unsupported files, oversized files and missing provider settings fail before transmission', async () => {
  assert.throws(() => buildDocumentAnalysisRequest({ buffer: Buffer.from('%PDF-'), mimeType: 'application/x-msdownload', model: 'gpt-4o-mini' }), (error) => error.code === 'AI_DOCUMENT_TYPE_UNSUPPORTED');
  assert.throws(() => buildDocumentAnalysisRequest({ buffer: Buffer.alloc(10 * 1024 * 1024 + 1), mimeType: 'application/pdf', model: 'gpt-4o-mini' }), (error) => error.code === 'AI_DOCUMENT_SIZE_INVALID');
  await assert.rejects(analyzeStatutoryDocument({ buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', apiKey: '', model: 'gpt-4o-mini', fetchImpl: async () => assert.fail('No provider call expected.') }), (error) => error.code === 'AI_ANALYSIS_NOT_CONFIGURED');
});
