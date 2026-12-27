import assert from 'node:assert/strict';
import test from 'node:test';
import { createGeminiModerator, ModerationUnavailableError } from '../src/services/geminiModeration.js';

function geminiResponse(abusive) {
  return {
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ abusive }) }] } }],
    }),
  };
}

test('Gemini moderator calls generateContent and returns a normal-message decision', async () => {
  let observedRequest;
  const moderate = createGeminiModerator({
    apiKey: 'test-key',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: async (url, options) => {
      observedRequest = { url, options };
      return geminiResponse(false);
    },
    logger: () => {},
  });

  assert.deepEqual(await moderate('What a great shot!'), { abusive: false });
  assert.match(observedRequest.url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(observedRequest.options.headers['x-goog-api-key'], 'test-key');
  assert.match(observedRequest.options.body, /What a great shot/);
});

test('Gemini moderator returns an abusive decision without approving it', async () => {
  const moderate = createGeminiModerator({
    apiKey: 'test-key',
    fetchImpl: async () => geminiResponse(true),
    logger: () => {},
  });

  assert.deepEqual(await moderate('abusive sample'), { abusive: true });
});

test('Gemini provider failures log safe diagnostics and fail closed', async () => {
  const logs = [];
  const moderate = createGeminiModerator({
    apiKey: 'test-key',
    fetchImpl: async () => ({ ok: false, status: 403 }),
    logger: (...args) => logs.push(args),
  });

  await assert.rejects(moderate('hello'), (error) => error instanceof ModerationUnavailableError);
  assert.deepEqual(logs, [['provider-http-error', { status: 403, model: 'gemini-3.5-flash-lite' }]]);
});

test('Gemini timeout is logged without logging provider details', async () => {
  const logs = [];
  const timeout = new Error('private network detail');
  timeout.name = 'TimeoutError';
  const moderate = createGeminiModerator({
    apiKey: 'test-key',
    fetchImpl: async () => { throw timeout; },
    logger: (...args) => logs.push(args),
  });

  await assert.rejects(moderate('hello'), (error) => error instanceof ModerationUnavailableError);
  assert.equal(logs[0][0], 'request-timeout');
  assert.equal(JSON.stringify(logs).includes('private network detail'), false);
});

test('missing Gemini key is logged and moderation remains unavailable', async () => {
  const logs = [];
  const moderate = createGeminiModerator({ apiKey: '  ', logger: (...args) => logs.push(args) });

  await assert.rejects(moderate('hello'), (error) => error instanceof ModerationUnavailableError);
  assert.deepEqual(logs, [['missing-api-key']]);
});
