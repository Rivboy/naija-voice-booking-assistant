import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { JsonAppointmentStore, ownerSummary } from '../src/store.js';
import { createLlmExtractor } from '../src/llm.js';
import { BookingAgent, welcomeGreeting } from '../src/booking-agent.js';

const config = loadConfig({
  ...process.env,
  DATA_FILE: process.env.DATA_FILE || path.resolve('data/demo-appointments.json'),
});
const store = new JsonAppointmentStore(config.dataFile);
const agent = new BookingAgent({
  config,
  store,
  llmExtractor: createLlmExtractor(config.llm),
});

const script = [
  'Adaeze Okafor',
  '0803 555 1234',
  'dental checkup',
  'tomorrow at 10 a.m.',
  'yes',
];

console.log(`Assistant: ${welcomeGreeting(config.businessName)}`);
for (const line of script) {
  console.log(`Caller: ${line}`);
  const result = await agent.handleUtterance(line);
  console.log(`Assistant: ${result.reply}`);
}
console.log('\nOwner summary:');
console.log(ownerSummary(await store.list(), config.businessName));
