import WebSocket from 'ws';

// Simulates Twilio Conversation Relay messages against a running local server.
// Usage: npm start (in another terminal), then: node scripts/ws-smoke.js [ws-url]
const url = process.argv[2] || 'ws://127.0.0.1:3000/ws';
const turns = ['Adaeze Okafor', '0803 555 1234', 'dental checkup', 'tomorrow at 10 a.m.', 'yes'];
let index = 0;

const ws = new WebSocket(url);

ws.on('open', () => {
  ws.send(JSON.stringify({
    type: 'setup',
    callSid: 'CA-local-smoke',
    from: '+2348035551234',
    to: '+10000000000',
    sessionId: 'VX-local-smoke',
    customParameters: {},
  }));
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: turns[index++], lang: 'en-US', last: true }));
});

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  console.log('Server:', JSON.stringify(message));
  if (message.type === 'text' && index < turns.length) {
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: turns[index++], lang: 'en-US', last: true }));
  } else if (message.type === 'end') {
    ws.close();
  }
});

ws.on('close', () => process.exit(0));
setTimeout(() => {
  console.error('Timed out waiting for Conversation Relay end message');
  process.exit(1);
}, 10000);
