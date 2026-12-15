import crypto from 'node:crypto';

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildTwiml({ websocketUrl, greeting, businessName, voiceLanguage = 'en-GB', ttsProvider = 'Amazon', ttsVoice = 'Emma-Neural' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="${escapeXml(websocketUrl)}" welcomeGreeting="${escapeXml(greeting)}" dtmfDetection="true" language="${escapeXml(voiceLanguage)}" ttsLanguage="${escapeXml(voiceLanguage)}" ttsProvider="${escapeXml(ttsProvider)}" voice="${escapeXml(ttsVoice)}">
      <Parameter name="businessName" value="${escapeXml(businessName)}" />
    </ConversationRelay>
  </Connect>
</Response>`;
}

// Trial-compatible fallback: ConversationRelay is blocked on Twilio trial
// accounts, but <Say> and <Gather> (speech + DTMF) are supported.
export function buildGatherTwiml({ actionUrl, prompt, done = false, voiceLanguage = 'en-GB' }) {
  const say = `<Say voice="Polly.Emma-Neural" language="${escapeXml(voiceLanguage)}">${escapeXml(prompt)}</Say>`;
  if (done) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${say}
  <Hangup />
</Response>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech dtmf" action="${escapeXml(actionUrl)}" method="POST" language="${escapeXml(voiceLanguage)}" speechTimeout="auto" timeout="8" actionOnEmptyResult="true">
    ${say}
  </Gather>
</Response>`;
}

export function twilioSignature(authToken, url, params = {}) {
  const sortedKeys = Object.keys(params).sort();
  const data = url + sortedKeys.map((key) => `${key}${params[key]}`).join('');
  return crypto.createHmac('sha1', authToken).update(data).digest('base64');
}

export function validateTwilioSignature(authToken, signature, url, params = {}) {
  if (!authToken) return true; // Local development only; set TWILIO_AUTH_TOKEN in production.
  if (!signature) return false;
  const expected = twilioSignature(authToken, url, params);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function publicUrl(req, config, pathname) {
  if (config.publicBaseUrl) {
    return `${config.publicBaseUrl}${pathname}`;
  }
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${config.port}`;
  return `${proto}://${host}${pathname}`;
}

export function websocketUrl(req, config) {
  const httpUrl = publicUrl(req, config, '/ws');
  return httpUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
}
