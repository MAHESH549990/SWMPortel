import test from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';

test('AI document analysis is disabled by default and requires provider credentials when enabled', async () => {
  configureTestEnvironment();
  const defaults = await import('../../backend/src/config/env.js?ai-defaults');
  assert.deepEqual(defaults.env.aiAnalysis, { enabled: false, provider: 'none', apiKey: '', model: '' });

  process.env.ENABLE_AI = 'true';
  process.env.AI_PROVIDER = 'none';
  await assert.rejects(import('../../backend/src/config/env.js?ai-missing-provider'), /Invalid or missing environment configuration: ENABLE_AI/);

  process.env.AI_PROVIDER = 'openai';
  process.env.AI_API_KEY = 'synthetic-ai-secret-key';
  process.env.AI_MODEL = 'gpt-4o-mini';
  const configured = await import('../../backend/src/config/env.js?ai-configured');
  assert.deepEqual(configured.env.aiAnalysis, { enabled: true, provider: 'openai', apiKey: 'synthetic-ai-secret-key', model: 'gpt-4o-mini' });
});
