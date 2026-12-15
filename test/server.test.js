import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { buildTwiml, twilioSignature, validateTwilioSignature } from '../src/twilio.js';

test('builds Conversation Relay TwiML with escaped greeting', () => {
  const twiml = buildTwiml({
    websocketUrl: 'wss://example.com/ws',
    greeting: 'Hello & welcome',
    businessName: 'Sunrise <Clinic>',
  });
  assert.match(twiml, /<Connect>/);
  assert.match(twiml, /<ConversationRelay url="wss:\/\/example\.com\/ws"/);
  assert.match(twiml, /Hello &amp; welcome/);
  assert.match(twiml, /Sunrise &lt;Clinic&gt;/);
  assert.match(twiml, /language="en-GB"/);
  assert.match(twiml, /ttsProvider="Amazon"/);
  assert.match(twiml, /voice="Emma-Neural"/);
});

test('validates Twilio HMAC-SHA1 signatures', () => {
  const signature = twilioSignature('secret-token', 'https://example.com/voice', { CallSid: 'CA123', From: '+2348000000000' });
  assert.equal(
    validateTwilioSignature('secret-token', signature, 'https://example.com/voice', { From: '+2348000000000', CallSid: 'CA123' }),
    true,
  );
  assert.equal(
    validateTwilioSignature('secret-token', signature, 'https://example.com/voice', { CallSid: 'CA999' }),
    false,
  );
});

test('serves health, TwiML, demo booking, and owner summary', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-booking-server-'));
  const config = {
    host: '127.0.0.1',
    port: 0,
    businessName: 'Sunrise Clinic',
    businessType: 'clinic',
    emergencyNumber: '112',
    publicBaseUrl: '',
    twilioAuthToken: '',
    ownerToken: 'owner-secret',
    enableDemoApi: true,
    dataFile: path.join(dir, 'appointments.json'),
    llm: { provider: 'none', timeoutMs: 1000 },
  };
  const { server } = createApp(config);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(`${base}/health`).then((r) => r.json());
  assert.equal(health.ok, true);

  const twiml = await fetch(`${base}/voice`, { method: 'POST' }).then((r) => r.text());
  assert.match(twiml, /ConversationRelay/);
  assert.match(twiml, /ws:\/\/127\.0\.0\.1/);

  const turns = [
    'Adaeze Okafor',
    '0803 555 1234',
    'dental checkup',
    'tomorrow at 10 a.m.',
    'yes',
  ];
  let last;
  for (const text of turns) {
    last = await fetch(`${base}/demo/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 'test', text }),
    }).then((r) => r.json());
  }
  assert.equal(last.done, true);

  const unauthorized = await fetch(`${base}/api/appointments`);
  assert.equal(unauthorized.status, 401);

  const owner = await fetch(`${base}/api/appointments`, {
    headers: { 'x-owner-token': 'owner-secret' },
  }).then((r) => r.json());
  assert.equal(owner.count, 1);
  assert.match(owner.summary, /Adaeze Okafor/);
});
