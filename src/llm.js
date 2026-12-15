import { validateExtracted } from './extract.js';

const SYSTEM_PROMPT = `You extract booking details from one caller utterance for a clinic/business appointment line.
Return ONLY a JSON object with any of these string fields you can clearly identify: name, callbackNumber, service, preferredDateTime.
Do not infer missing details. Do not diagnose, assess symptoms, or give medical advice. If a field is not clearly present, omit it.`;

function parseJson(text) {
  if (!text) return {};
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return {}; }
    }
    return {};
  }
}

async function fetchJson(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`LLM provider returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function selectProvider(llmConfig) {
  const requested = llmConfig.provider || 'auto';
  if (requested === 'none') return 'none';
  if (requested !== 'auto') return requested;
  if (llmConfig.openaiApiKey) return 'openai';
  if (llmConfig.anthropicApiKey) return 'anthropic';
  if (llmConfig.geminiApiKey) return 'gemini';
  return 'none';
}

export function createLlmExtractor(llmConfig, fetchImpl = globalThis.fetch) {
  const provider = selectProvider(llmConfig);

  return {
    provider,
    async extract({ utterance, currentStep, knownFields }) {
      if (provider === 'none' || !fetchImpl) return {};
      const userPrompt = `Current step: ${currentStep || 'collecting'}\nAlready known: ${JSON.stringify(knownFields || {})}\nCaller said: ${utterance}`;

      try {
        if (provider === 'openai') {
          if (!llmConfig.openaiApiKey) return {};
          const data = await fetchJson(fetchImpl, 'https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${llmConfig.openaiApiKey}`,
            },
            body: JSON.stringify({
              model: llmConfig.openaiModel,
              temperature: 0,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: userPrompt },
              ],
            }),
          }, llmConfig.timeoutMs);
          return validateExtracted(parseJson(data?.choices?.[0]?.message?.content));
        }

        if (provider === 'anthropic') {
          if (!llmConfig.anthropicApiKey) return {};
          const data = await fetchJson(fetchImpl, 'https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-api-key': llmConfig.anthropicApiKey,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model: llmConfig.anthropicModel,
              max_tokens: 300,
              temperature: 0,
              system: SYSTEM_PROMPT,
              messages: [{ role: 'user', content: userPrompt }],
            }),
          }, llmConfig.timeoutMs);
          const text = (data?.content || []).map((part) => part.text || '').join('');
          return validateExtracted(parseJson(text));
        }

        if (provider === 'gemini') {
          if (!llmConfig.geminiApiKey) return {};
          const model = encodeURIComponent(llmConfig.geminiModel);
          const data = await fetchJson(
            fetchImpl,
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'x-goog-api-key': llmConfig.geminiApiKey,
              },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
                contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
                generationConfig: { temperature: 0, responseMimeType: 'application/json' },
              }),
            },
            llmConfig.timeoutMs,
          );
          const text = (data?.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('');
          return validateExtracted(parseJson(text));
        }
      } catch {
        // The deterministic flow is the safety net; provider failures must not break a call.
        return {};
      }
      return {};
    },
  };
}
