const EMERGENCY_PATTERNS = [
  /\bemergency\b/i,
  /\bchest pain\b/i,
  /\b(can'?t|cannot|difficulty|trouble) breath/i,
  /\bnot breathing\b/i,
  /\bunconscious\b/i,
  /\bpassed out\b/i,
  /\bseizure\b/i,
  /\bstroke\b/i,
  /\bbleeding (heavily|a lot|badly)\b/i,
  /\bheavy bleeding\b/i,
  /\bsevere (pain|bleeding|allergic reaction)\b/i,
  /\ballergic reaction\b/i,
  /\bpoison(ed|ing)?\b/i,
  /\boverdose\b/i,
  /\bsuicid(e|al)\b/i,
  /\bkill myself\b/i,
  /\bheart attack\b/i,
  /\bserious accident\b/i,
  /\bin labour\b.*\b(bleeding|pain|now)\b/i,
];

const MEDICAL_ADVICE_PATTERNS = [
  /\bdiagnos(e|is)\b/i,
  /\bwhat (is|do you think is) wrong with me\b/i,
  /\bwhat (medicine|drug|medication|treatment) should i (take|use)\b/i,
  /\bwhich (medicine|drug|medication) should i\b/i,
  /\bhow (much|many).*\b(take|dosage|dose)\b/i,
  /\bdosage\b/i,
  /\bprescri(be|ption)\b/i,
  /\bshould i take\b/i,
  /\bcan i take\b.*\b(medicine|drug|tablet|antibiotic|paracetamol|ibuprofen)\b/i,
  /\bdo i have\b.*\b(malaria|typhoid|infection|diabetes|hypertension|asthma|ulcer)\b/i,
  /\bis it (malaria|typhoid|an infection|serious)\b/i,
];

export function detectEmergency(text) {
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(text || ''));
}

export function detectMedicalAdviceRequest(text) {
  return MEDICAL_ADVICE_PATTERNS.some((pattern) => pattern.test(text || ''));
}

export function emergencyReply(emergencyNumber = '112') {
  return `This sounds urgent. Please call ${emergencyNumber} now or go to the nearest emergency department right away. I cannot assess emergencies or continue booking on this call.`;
}

export function medicalAdviceReply() {
  return 'I cannot diagnose you or advise on medicine or treatment. I can help you book an appointment with a qualified professional. What service would you like to book?';
}
