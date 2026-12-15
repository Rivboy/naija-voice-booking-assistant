const DIGIT_WORDS = {
  zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

const KNOWN_SERVICES = [
  'general consultation', 'dental checkup', 'dental appointment', 'eye test',
  'vaccination', 'antenatal visit', 'physiotherapy', 'blood test',
  'health screening', 'follow-up appointment', 'follow up appointment',
  'haircut', 'hair appointment', 'car service', 'repair appointment',
  'consultation', 'checkup', 'check-up', 'appointment',
];

const DATE_TIME_HINT = /\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|morning|afternoon|evening|noon|midday|next week|this week|\d{1,2}(:\d{2})?\s*(am|pm)|\d{1,2}:\d{2}|\d{1,2}(st|nd|rd|th)?\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec))\b/i;

export function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
}

function titleCase(value) {
  return cleanText(value)
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

export function normalizePhone(value) {
  if (!value) return '';
  let text = String(value).toLowerCase();
  // Convert a run of spoken digits, e.g. "zero eight zero three".
  text = text.replace(/\b(zero|oh|o|one|two|three|four|five|six|seven|eight|nine)([\s-]+(zero|oh|o|one|two|three|four|five|six|seven|eight|nine))+\b/g,
    (match) => match.split(/[\s-]+/).map((word) => DIGIT_WORDS[word]).join(''));
  const plus = text.trim().startsWith('+') ? '+' : '';
  const digits = text.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return plus + digits;
}

export function extractPhone(text) {
  const spoken = normalizePhone(text);
  // Only accept a whole-utterance spoken-digit conversion when the utterance is mostly digits.
  const words = cleanText(text).split(' ').filter(Boolean);
  const digitWords = words.filter((w) => DIGIT_WORDS[w.toLowerCase()] !== undefined).length;
  if (spoken && digitWords >= 7 && digitWords / Math.max(words.length, 1) > 0.6) return spoken;

  const match = String(text || '').match(/\+?\d[\d\s-]{5,}\d/);
  return match ? normalizePhone(match[0]) : '';
}

export function extractName(text, currentStep) {
  const value = cleanText(text);
  const patterns = [
    /\bmy name is\s+([a-z][a-z' -]{1,60})/i,
    /\bthis is\s+([a-z][a-z' -]{1,60})/i,
    /\bi am\s+([a-z][a-z' -]{1,60})/i,
    /\bi'?m\s+([a-z][a-z' -]{1,60})/i,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match) {
      const candidate = cleanText(match[1].split(/\b(my number|phone|callback|i need|i want|for|tomorrow|today)\b/i)[0]);
      if (candidate && candidate.split(' ').length <= 5) return titleCase(candidate);
    }
  }
  if (currentStep === 'name' && /^[a-z][a-z' -]{1,60}$/i.test(value) && value.split(' ').length <= 5) {
    if (!/\b(appointment|consultation|checkup|tomorrow|today|emergency)\b/i.test(value)) {
      return titleCase(value);
    }
  }
  return '';
}

export function extractService(text, currentStep) {
  const value = cleanText(text);
  const lower = value.toLowerCase();
  for (const service of KNOWN_SERVICES) {
    if (lower.includes(service)) return service.replace('follow up', 'follow-up');
  }
  const match = value.match(/\b(?:book|need|want|schedule)(?:\s+an?|\s+the)?\s+([a-z][a-z' -]{2,50}?)(?:\s+appointment|\s+for\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\s+on\s+|\s+at\s+\d|$)/i);
  if (match) {
    const candidate = cleanText(match[1]);
    if (candidate && !/\b(to|a|an|the)\b/i.test(candidate)) return candidate.toLowerCase();
  }
  if (currentStep === 'service') {
    const candidate = cleanText(value.replace(/^(i (want|need|would like) to book|please book|book)\s+/i, ''));
    if (candidate && candidate.split(' ').length <= 6 && !DATE_TIME_HINT.test(candidate)) {
      return candidate.toLowerCase();
    }
  }
  return '';
}

export function extractDateTime(text, currentStep) {
  const value = cleanText(text);
  if (!DATE_TIME_HINT.test(value)) return '';
  if (currentStep === 'preferredDateTime') return value;

  const patterns = [
    /\b((?:today|tomorrow|next week|this week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+(?:morning|afternoon|evening|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?)/i,
    /\b((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)/i,
    /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)/i,
    /\b(at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match) return cleanText(match[1]);
  }
  return '';
}

export function extractDeterministic(text, currentStep) {
  return {
    name: extractName(text, currentStep),
    callbackNumber: extractPhone(text),
    service: extractService(text, currentStep),
    preferredDateTime: extractDateTime(text, currentStep),
  };
}

export function validateExtracted(fields = {}) {
  const out = {};
  if (typeof fields.name === 'string') {
    const name = cleanText(fields.name);
    if (name && name.length <= 80 && /^[a-z][a-z' -]*$/i.test(name)) out.name = titleCase(name);
  }
  if (typeof fields.callbackNumber === 'string') {
    const phone = normalizePhone(fields.callbackNumber);
    if (phone) out.callbackNumber = phone;
  }
  if (typeof fields.service === 'string') {
    const service = cleanText(fields.service).toLowerCase();
    if (service && service.length <= 80) out.service = service;
  }
  if (typeof fields.preferredDateTime === 'string') {
    const when = cleanText(fields.preferredDateTime);
    if (when && when.length <= 80 && DATE_TIME_HINT.test(when)) out.preferredDateTime = when;
  }
  return out;
}
