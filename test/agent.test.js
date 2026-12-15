import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BookingAgent } from '../src/booking-agent.js';
import { JsonAppointmentStore } from '../src/store.js';
import { createLlmExtractor } from '../src/llm.js';

async function makeAgent() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-booking-'));
  const store = new JsonAppointmentStore(path.join(dir, 'appointments.json'));
  const config = {
    businessName: 'Sunrise Clinic',
    emergencyNumber: '112',
  };
  const llmExtractor = { provider: 'none', extract: async () => ({}) };
  return { agent: new BookingAgent({ config, store, llmExtractor }), store };
}

test('collects booking details step by step and saves after confirmation', async () => {
  const { agent, store } = await makeAgent();
  assert.match((await agent.handleUtterance('Adaeze Okafor')).reply, /phone number/i);
  assert.match((await agent.handleUtterance('0803 555 1234')).reply, /service/i);
  assert.match((await agent.handleUtterance('dental checkup')).reply, /day and time/i);
  assert.match((await agent.handleUtterance('tomorrow at 10 a.m.')).reply, /Please confirm/i);
  const done = await agent.handleUtterance('yes');
  assert.equal(done.done, true);
  assert.match(done.reply, /booking request.*saved/i);
  const saved = await store.list();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'Adaeze Okafor');
  assert.equal(saved[0].callbackNumber, '08035551234');
  assert.equal(saved[0].service, 'dental checkup');
});

test('extracts a combined utterance', async () => {
  const { agent } = await makeAgent();
  const result = await agent.handleUtterance(
    'My name is Chidi Eze, my number is 0806 111 2222, I need a general consultation tomorrow at 9 a.m.',
  );
  assert.match(result.reply, /Please confirm/i);
  assert.match(result.reply, /Chidi Eze/);
  assert.match(result.reply, /08061112222/);
});

test('emergency stops booking and does not save', async () => {
  const { agent, store } = await makeAgent();
  const result = await agent.handleUtterance('I have chest pain and I cannot breathe');
  assert.equal(result.done, true);
  assert.match(result.reply, /call 112/i);
  assert.match(result.reply, /emergency department/i);
  assert.equal((await store.list()).length, 0);
});

test('refuses diagnosis and medicine advice', async () => {
  const { agent } = await makeAgent();
  const result = await agent.handleUtterance('Do I have malaria and what medicine should I take?');
  assert.match(result.reply, /cannot diagnose/i);
  assert.match(result.reply, /book an appointment/i);
  assert.doesNotMatch(result.reply, /you have malaria/i);
});

test('reprompts for an incomplete phone number', async () => {
  const { agent } = await makeAgent();
  await agent.handleUtterance('Funmi Ade');
  const result = await agent.handleUtterance('0803');
  assert.match(result.reply, /complete phone number/i);
});

test('allows correcting a detail before saving', async () => {
  const { agent, store } = await makeAgent();
  await agent.handleUtterance('My name is Tayo Bello, my number is 0803 555 1234, I need a checkup tomorrow at 10 a.m.');
  assert.match((await agent.handleUtterance('no')).reply, /Which detail/i);
  assert.match((await agent.handleUtterance('date and time')).reply, /day and time/i);
  assert.match((await agent.handleUtterance('Friday at 2 p.m.')).reply, /Friday at 2 p\.m\./i);
  await agent.handleUtterance('yes');
  const saved = await store.list();
  assert.equal(saved[0].preferredDateTime, 'Friday at 2 p.m');
});

test('LLM extractor falls back safely with no key and parses provider JSON', async () => {
  const none = createLlmExtractor({ provider: 'auto' });
  assert.equal(none.provider, 'none');
  assert.deepEqual(await none.extract({ utterance: 'hello' }), {});

  const fakeFetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: '{"name":"Ngozi Obi","service":"eye test"}' } }],
    }),
  });
  const openai = createLlmExtractor({
    provider: 'openai',
    openaiApiKey: 'test-key',
    openaiModel: 'test-model',
    timeoutMs: 1000,
  }, fakeFetch);
  assert.deepEqual(
    await openai.extract({ utterance: 'Ngozi Obi eye test', currentStep: 'name', knownFields: {} }),
    { name: 'Ngozi Obi', service: 'eye test' },
  );
});
