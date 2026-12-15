import http from 'node:http';
import { WebSocketServer } from 'ws';
import { loadConfig } from './config.js';
import { JsonAppointmentStore, ownerSummary } from './store.js';
import { createLlmExtractor } from './llm.js';
import { BookingAgent, welcomeGreeting } from './booking-agent.js';
import { buildGatherTwiml, buildTwiml, publicUrl, validateTwilioSignature, websocketUrl } from './twilio.js';

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(payload);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function parseParams(req, body) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(body));
  }
  return {};
}

function ownerAuthorized(req, url, config) {
  if (!config.ownerToken) return true;
  const header = req.headers['x-owner-token'];
  const query = url.searchParams.get('token');
  return header === config.ownerToken || query === config.ownerToken;
}

export function createApp(config = loadConfig(), deps = {}) {
  const store = deps.store || new JsonAppointmentStore(config.dataFile);
  const llmExtractor = deps.llmExtractor || createLlmExtractor(config.llm);
  const demoAgents = new Map();
  const gatherAgents = new Map(); // CallSid -> { agent, lastSeen }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'naija-voice-booking-assistant',
          businessName: config.businessName,
          llmProvider: llmExtractor.provider || 'none',
        });
      }

      if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/voice') {
        const body = req.method === 'POST' ? await readBody(req) : '';
        const params = parseParams(req, body);
        const signatureUrl = publicUrl(req, config, `${url.pathname}${url.search}`);
        const valid = validateTwilioSignature(
          config.twilioAuthToken,
          req.headers['x-twilio-signature'],
          signatureUrl,
          params,
        );
        if (!valid) return sendJson(res, 403, { error: 'Invalid Twilio signature' });

        const twiml = buildTwiml({
          websocketUrl: websocketUrl(req, config),
          greeting: welcomeGreeting(config.businessName),
          businessName: config.businessName,
          voiceLanguage: config.voiceLanguage,
          ttsProvider: config.ttsProvider,
          ttsVoice: config.ttsVoice,
        });
        res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
        return res.end(twiml);
      }

      // Trial-compatible voice flow using <Gather>/<Say> instead of
      // ConversationRelay, which Twilio blocks on trial accounts.
      if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/voice-gather') {
        const body = req.method === 'POST' ? await readBody(req) : '';
        const params = parseParams(req, body);
        const signatureUrl = publicUrl(req, config, `${url.pathname}${url.search}`);
        const valid = validateTwilioSignature(
          config.twilioAuthToken,
          req.headers['x-twilio-signature'],
          signatureUrl,
          params,
        );
        if (!valid) return sendJson(res, 403, { error: 'Invalid Twilio signature' });

        const callKey = params.CallSid || params.From || 'trial-call';
        const now = Date.now();
        for (const [key, entry] of gatherAgents) {
          if (now - entry.lastSeen > 30 * 60 * 1000) gatherAgents.delete(key);
        }
        let entry = gatherAgents.get(callKey);
        const utterance = String(params.SpeechResult || params.Digits || '').trim();
        let prompt;
        let done = false;
        if (!entry) {
          const agent = new BookingAgent({ config, store, llmExtractor });
          agent.setCall({ callSid: params.CallSid || '', from: params.From || '', to: params.To || '' });
          entry = { agent, lastSeen: now };
          gatherAgents.set(callKey, entry);
          prompt = welcomeGreeting(config.businessName);
          if (utterance) {
            const result = await agent.handleUtterance(utterance);
            prompt = result.reply;
            done = Boolean(result.done);
          }
        } else {
          entry.lastSeen = now;
          const result = await entry.agent.handleUtterance(utterance);
          prompt = result.reply;
          done = Boolean(result.done);
        }
        if (done) gatherAgents.delete(callKey);
        const twiml = buildGatherTwiml({
          actionUrl: publicUrl(req, config, '/voice-gather'),
          prompt,
          done,
          voiceLanguage: config.voiceLanguage,
        });
        res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
        return res.end(twiml);
      }

      if (req.method === 'GET' && url.pathname === '/api/appointments') {
        if (!ownerAuthorized(req, url, config)) return sendJson(res, 401, { error: 'Unauthorized' });
        const appointments = await store.list();
        return sendJson(res, 200, {
          businessName: config.businessName,
          count: appointments.length,
          summary: ownerSummary(appointments, config.businessName),
          appointments,
        });
      }

      if (req.method === 'GET' && (url.pathname === '/owner' || url.pathname === '/')) {
        if (!ownerAuthorized(req, url, config)) return sendJson(res, 401, { error: 'Unauthorized' });
        const appointments = await store.list();
        const rows = appointments.map((item) => `<tr>
          <td>${escapeHtml(item.name)}</td>
          <td>${escapeHtml(item.callbackNumber)}</td>
          <td>${escapeHtml(item.service)}</td>
          <td>${escapeHtml(item.preferredDateTime)}</td>
          <td>${escapeHtml(item.status)}</td>
          <td>${escapeHtml(item.createdAt)}</td>
        </tr>`).join('');
        const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(config.businessName)} booking requests</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;line-height:1.45}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:.55rem;text-align:left}th{background:#f3f4f6}</style>
</head><body>
<h1>${escapeHtml(config.businessName)} booking requests</h1>
<p>${appointments.length} request(s). Call each person back to confirm availability.</p>
<table><thead><tr><th>Name</th><th>Callback</th><th>Service</th><th>Preferred time</th><th>Status</th><th>Received</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">No booking requests yet.</td></tr>'}</tbody></table>
</body></html>`;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(html);
      }

      if (req.method === 'POST' && url.pathname === '/demo/message') {
        if (!config.enableDemoApi) return sendJson(res, 404, { error: 'Demo API disabled' });
        const body = await readBody(req);
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { error: 'Invalid JSON' }); }
        const sessionId = String(payload.sessionId || 'demo');
        if (!demoAgents.has(sessionId)) {
          demoAgents.set(sessionId, new BookingAgent({ config, store, llmExtractor }));
        }
        const agent = demoAgents.get(sessionId);
        const result = await agent.handleUtterance(String(payload.text || ''));
        if (result.done) demoAgents.delete(sessionId);
        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (error) {
      console.error(error);
      return sendJson(res, 500, { error: 'Internal server error' });
    }
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const signatureUrl = websocketUrl(req, config);
    const valid = validateTwilioSignature(
      config.twilioAuthToken,
      req.headers['x-twilio-signature'],
      signatureUrl,
      {},
    );
    if (!valid) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    const agent = new BookingAgent({ config, store, llmExtractor });
    let endTimer = null;

    const sendText = (token) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'text', token, last: true, interruptible: true }));
      }
    };

    const finish = (result) => {
      if (!result?.done) return;
      // Give TTS time to speak the final message before ending the relay session.
      endTimer = setTimeout(() => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({
            type: 'end',
            handoffData: JSON.stringify({ reason: result.reason || 'complete' }),
          }));
          ws.close();
        }
      }, 3500);
      endTimer.unref?.();
    };

    ws.on('message', async (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }

      try {
        if (message.type === 'setup') {
          agent.setCall({
            callSid: message.callSid || '',
            from: message.from || '',
            to: message.to || '',
            sessionId: message.sessionId || '',
          });
          return;
        }

        if (message.type === 'prompt' && message.last) {
          const result = await agent.handleUtterance(message.voicePrompt || '');
          sendText(result.reply);
          finish(result);
          return;
        }

        if (message.type === 'dtmf') {
          const result = await agent.handleDtmf(message.digit || '');
          if (result) {
            sendText(result.reply);
            finish(result);
          }
          return;
        }

        if (message.type === 'interrupt' || message.type === 'info') {
          return;
        }

        if (message.type === 'error') {
          console.error('Conversation Relay error:', message.description || message);
        }
      } catch (error) {
        console.error(error);
        sendText('Sorry, something went wrong. Please call back in a moment.');
      }
    });

    ws.on('close', () => {
      if (endTimer) clearTimeout(endTimer);
    });
  });

  return { server, store, llmExtractor };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadConfig();
  const { server, llmExtractor } = createApp(config);
  server.listen(config.port, config.host, () => {
    console.log(`Voice booking assistant listening on http://${config.host}:${config.port}`);
    console.log(`Business: ${config.businessName}; LLM provider: ${llmExtractor.provider}`);
    if (!config.twilioAuthToken) {
      console.warn('TWILIO_AUTH_TOKEN is not set: signature validation is disabled for local development.');
    }
  });
}
