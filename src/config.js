import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

export function loadConfig(env = process.env) {
  return {
    host: env.HOST || '0.0.0.0',
    port: Number(env.PORT || 3000),
    businessName: env.BUSINESS_NAME || 'Sunrise Clinic',
    businessType: env.BUSINESS_TYPE || 'clinic',
    emergencyNumber: env.EMERGENCY_NUMBER || '112',
    voiceLanguage: env.VOICE_LANGUAGE || 'en-GB',
    ttsProvider: env.TTS_PROVIDER || 'Amazon',
    ttsVoice: env.TTS_VOICE || 'Emma-Neural',
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
    ownerToken: env.OWNER_TOKEN || '',
    enableDemoApi: bool(env.ENABLE_DEMO_API, false),
    dataFile: env.DATA_FILE
      ? path.resolve(env.DATA_FILE)
      : path.join(projectRoot, 'data', 'appointments.json'),
    llm: {
      provider: (env.LLM_PROVIDER || 'auto').toLowerCase(),
      openaiApiKey: env.OPENAI_API_KEY || '',
      openaiModel: env.OPENAI_MODEL || 'gpt-4o-mini',
      anthropicApiKey: env.ANTHROPIC_API_KEY || '',
      anthropicModel: env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
      geminiApiKey: env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '',
      geminiModel: env.GEMINI_MODEL || 'gemini-2.0-flash',
      timeoutMs: Number(env.LLM_TIMEOUT_MS || 6000),
    },
  };
}
