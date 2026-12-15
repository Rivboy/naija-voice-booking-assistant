# Naija Voice Booking Assistant

A Twilio Conversation Relay voice agent that helps small clinics and businesses
in Nigeria take appointment requests by phone.

The caller speaks naturally. The assistant collects:

- full name
- callback number
- service needed
- preferred day and time

It then reads the details back, saves the booking request after confirmation,
and shows the owner a simple summary dashboard. The business calls back to
confirm availability.

## Safety guardrails

- The assistant does **not** diagnose, assess symptoms, prescribe, or advise on
  medicine or treatment.
- If a caller describes an emergency, booking stops and the assistant tells
  them to call the configured emergency number (default `112`) or go to the
  nearest emergency department.
- Transcripts are not stored. Only booking fields and call metadata are saved.

## How it works

```text
Caller -> Twilio phone number -> POST /voice (TwiML)
       -> <Connect><ConversationRelay> -> WebSocket /ws
       -> booking agent -> optional LLM field extraction
       -> deterministic safety + confirmation flow
       -> JSON appointment store -> /owner dashboard
```

Twilio Conversation Relay handles speech-to-text, text-to-speech, turn-taking,
and interruptions. The assistant speaks with a British voice by default
(`en-GB`, Amazon Polly `Emma-Neural`); change `VOICE_LANGUAGE`, `TTS_PROVIDER`,
and `TTS_VOICE` in `.env` to use another voice. This server receives `setup` / `prompt` JSON messages and
replies with `text` token messages.

An LLM is optional. If an OpenAI, Anthropic, or Gemini API key is configured,
the model only extracts booking fields as JSON. A deterministic parser and
state machine validate everything, handle confirmation/corrections, and run the
full flow with no API key for local demos and tests.

## Requirements

- Node.js 20+
- For live calls: a Twilio account with Conversation Relay access, a
  voice-capable Twilio phone number, and a public HTTPS/WSS deployment

## Local setup

```bash
npm install
cp .env.example .env
npm test
npm run demo
npm start
```

Then open:

- Health: `http://localhost:3000/health`
- Owner dashboard: `http://localhost:3000/owner`
- Appointments JSON: `http://localhost:3000/api/appointments`

If `OWNER_TOKEN` is set, send it as `x-owner-token` header or `?token=...`.

For a local text demo API, set `ENABLE_DEMO_API=true` and POST JSON like:

```bash
curl -X POST http://localhost:3000/demo/message \
  -H 'content-type: application/json' \
  -d '{"sessionId":"demo","text":"Adaeze Okafor"}'
```

Keep the demo API disabled in production.

## Twilio setup

1. Deploy this server to a public HTTPS host.
2. Set environment variables:
   - `PUBLIC_BASE_URL=https://your-public-host`
   - `TWILIO_AUTH_TOKEN=<your Twilio auth token>`
   - `BUSINESS_NAME=<clinic or business name>`
   - `OWNER_TOKEN=<a long random value>`
   - Optionally one LLM API key.
3. In Twilio, configure the phone number voice webhook to:
   `https://your-public-host/voice` using HTTP POST.
4. Call the number. Twilio fetches TwiML, then opens
   `wss://your-public-host/ws` for Conversation Relay.

Signature validation is enforced when `TWILIO_AUTH_TOKEN` is set. Without it,
validation is disabled for local development only.

## Environment variables

See `.env.example`. No secrets are included in this repository.

## Tests

```bash
npm test
```

Tests cover the booking flow, combined utterances, corrections, emergency and
medical-advice guardrails, LLM fallback/parsing, TwiML generation, Twilio
signature validation, health/TwiML/demo endpoints, and the owner summary.

## Project structure

```text
src/server.js         HTTP endpoints + Conversation Relay WebSocket handler
src/booking-agent.js  Conversation state machine and confirmation flow
src/extract.js        Deterministic field extraction and validation
src/llm.js            Optional OpenAI / Anthropic / Gemini extraction
src/safety.js         Emergency and medical-advice guardrails
src/store.js          JSON appointment storage and owner summary
src/twilio.js         TwiML generation and signature validation
test/                 Node test suite
DEMO_SCRIPT.md        Under-3-minute demo plan
DEVPOST.md            Devpost description draft
```

## License

MIT. See `LICENSE`.
