const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiUnavailableError extends Error {
  constructor(reason = 'provider-unavailable') {
    super('Gemini is unavailable.');
    this.name = 'GeminiUnavailableError';
    this.reason = reason;
  }
}

function logGeminiIssue(operation, reason, details = {}) {
  // Keep diagnostics useful without logging credentials, prompt contents, or provider bodies.
  console.error(`[gemini] ${operation} failed`, { reason, ...details });
}

export function createGeminiClient({
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || DEFAULT_MODEL,
  apiBaseUrl = process.env.GEMINI_API_BASE_URL || DEFAULT_API_BASE_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8000,
  logger = logGeminiIssue,
} = {}) {
  async function generateContent(payload, { operation = 'generation', requestTimeoutMs = timeoutMs } = {}) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      logger(operation, 'missing-api-key');
      throw new GeminiUnavailableError('missing-api-key');
    }
    if (typeof fetchImpl !== 'function') {
      logger(operation, 'fetch-unavailable');
      throw new GeminiUnavailableError('fetch-unavailable');
    }

    const endpoint = `${apiBaseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent`;
    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        signal: AbortSignal.timeout(requestTimeoutMs),
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        logger(operation, 'provider-http-error', { status: response.status, model });
        throw new GeminiUnavailableError('provider-http-error');
      }
      try {
        return await response.json();
      } catch {
        logger(operation, 'invalid-provider-json', { model });
        throw new GeminiUnavailableError('invalid-provider-json');
      }
    } catch (error) {
      if (error instanceof GeminiUnavailableError) throw error;
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? 'request-timeout'
        : 'network-error';
      logger(operation, reason, { model });
      throw new GeminiUnavailableError(reason);
    }
  }

  return { generateContent, model };
}

export async function generateGeminiText({ systemInstruction, prompt, responseSchema, operation, timeoutMs } = {}) {
  const client = createGeminiClient();
  const result = await client.generateContent({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 160,
      responseMimeType: 'application/json',
      responseSchema,
    },
  }, { operation, requestTimeoutMs: timeoutMs });

  const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string') {
    logGeminiIssue(operation || 'generation', 'invalid-response', { model: client.model });
    throw new GeminiUnavailableError('invalid-response');
  }
  return text;
}
