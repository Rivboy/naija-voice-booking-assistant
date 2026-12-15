import { extractDeterministic, validateExtracted } from './extract.js';
import { detectEmergency, detectMedicalAdviceRequest, emergencyReply, medicalAdviceReply } from './safety.js';

const FIELD_ORDER = ['name', 'callbackNumber', 'service', 'preferredDateTime'];
const PROMPTS = {
  name: 'Please tell me your full name.',
  callbackNumber: 'What phone number should we call you back on?',
  service: 'What service would you like to book?',
  preferredDateTime: 'What day and time would you prefer? For example, tomorrow at 10 a.m.',
};

export function welcomeGreeting(businessName) {
  return `Hello, welcome to ${businessName}. I can help you request an appointment. Please tell me your full name.`;
}

export class BookingAgent {
  constructor({ config, store, llmExtractor }) {
    this.config = config;
    this.store = store;
    this.llmExtractor = llmExtractor;
    this.fields = {};
    this.state = 'collecting'; // collecting | confirming | correcting | done
    this.call = {};
    this.savedAppointment = null;
  }

  setCall(call) {
    this.call = call || {};
    if (!this.fields.callbackNumber && call?.from) {
      const { callbackNumber } = validateExtracted({ callbackNumber: call.from });
      // Do not silently assume the calling number is the callback number;
      // it is only used if the caller confirms it in conversation.
      this.callingNumber = callbackNumber || '';
    }
  }

  nextMissingField() {
    return FIELD_ORDER.find((field) => !this.fields[field]) || null;
  }

  summaryText() {
    const f = this.fields;
    return `${f.name}, callback number ${f.callbackNumber}, ${f.service}, preferred ${f.preferredDateTime}`;
  }

  async handleUtterance(rawText) {
    const text = String(rawText || '').trim();
    if (this.state === 'done') {
      return { reply: 'Thank you. Goodbye.', done: true };
    }
    if (!text) {
      const field = this.nextMissingField();
      return { reply: field ? PROMPTS[field] : 'Please say yes if the details are correct.' };
    }

    if (detectEmergency(text)) {
      this.state = 'done';
      return {
        reply: emergencyReply(this.config.emergencyNumber),
        done: true,
        reason: 'emergency',
      };
    }

    if (/\b(cancel|start over|restart)\b/i.test(text)) {
      this.fields = {};
      this.state = 'collecting';
      return { reply: `No problem, let us start again. ${PROMPTS.name}` };
    }

    if (/\b(speak|talk) to (a )?(human|person|someone|staff)\b/i.test(text)) {
      this.state = 'done';
      return {
        reply: 'I cannot transfer this call yet. Please call the business directly, or stay on the line if this is urgent and seek emergency help.',
        done: true,
        reason: 'live-agent-handoff',
      };
    }

    if (detectMedicalAdviceRequest(text)) {
      // Refuse advice, do not store symptoms, and steer back to booking.
      if (!this.fields.service) {
        return { reply: medicalAdviceReply() };
      }
      const field = this.nextMissingField();
      return {
        reply: `I cannot diagnose you or advise on medicine or treatment. ${field ? PROMPTS[field] : 'Please say yes if the booking details are correct.'}`,
      };
    }

    if (this.state === 'confirming') {
      if (/^(yes|yeah|correct|that'?s right|confirm|okay|ok)\b/i.test(text)) {
        const appointment = await this.store.add({
          businessName: this.config.businessName,
          name: this.fields.name,
          callbackNumber: this.fields.callbackNumber,
          service: this.fields.service,
          preferredDateTime: this.fields.preferredDateTime,
          callSid: this.call.callSid || '',
          source: 'twilio-conversation-relay',
        });
        this.savedAppointment = appointment;
        this.state = 'done';
        return {
          reply: `Thank you, ${this.fields.name}. Your booking request for ${this.fields.service} on ${this.fields.preferredDateTime} has been saved. ${this.config.businessName} will call ${this.fields.callbackNumber} to confirm. Goodbye.`,
          done: true,
          reason: 'booking-saved',
          appointment,
        };
      }
      if (/^(no|not correct|wrong|change)\b/i.test(text)) {
        this.state = 'correcting';
        return { reply: 'Which detail should I change: name, callback number, service, or date and time?' };
      }
      return { reply: `Please say yes if this is correct: ${this.summaryText()}. Or say no to change a detail.` };
    }

    if (this.state === 'correcting') {
      const lower = text.toLowerCase();
      let field = null;
      if (/\bname\b/.test(lower)) field = 'name';
      else if (/\b(number|phone|callback)\b/.test(lower)) field = 'callbackNumber';
      else if (/\bservice\b/.test(lower)) field = 'service';
      else if (/\b(date|time|day)\b/.test(lower)) field = 'preferredDateTime';

      if (field) {
        delete this.fields[field];
        this.state = 'collecting';
        return { reply: PROMPTS[field] };
      }
      // Treat the utterance as corrected information and re-confirm below.
      this.state = 'collecting';
    }

    const currentStep = this.nextMissingField();
    const deterministic = extractDeterministic(text, currentStep);
    let llmFields = {};
    if (this.llmExtractor) {
      llmFields = await this.llmExtractor.extract({
        utterance: text,
        currentStep,
        knownFields: this.fields,
      });
    }
    // Deterministic values win, especially phone numbers.
    const merged = validateExtracted({ ...llmFields, ...Object.fromEntries(
      Object.entries(deterministic).filter(([, value]) => value),
    ) });

    // If the caller says "use this number" / "same number", use the calling number.
    if (!merged.callbackNumber && this.callingNumber && /\b(this|same) number\b/i.test(text)) {
      merged.callbackNumber = this.callingNumber;
    }

    Object.assign(this.fields, merged);

    const missing = this.nextMissingField();
    if (missing) {
      // Give a specific reprompt when a phone attempt was invalid.
      if (missing === 'callbackNumber' && currentStep === 'callbackNumber' && /\d/.test(text)) {
        return { reply: 'I did not get a complete phone number. Please say the full callback number slowly, or key it in.' };
      }
      return { reply: PROMPTS[missing] };
    }

    this.state = 'confirming';
    return {
      reply: `Please confirm: ${this.summaryText()}. Say yes to save this booking request, or no to change a detail.`,
    };
  }

  async handleDtmf(digit) {
    // Keypad entry is only used for callback numbers.
    if (this.nextMissingField() !== 'callbackNumber') return null;
    this.dtmfBuffer = `${this.dtmfBuffer || ''}${digit}`;
    if (this.dtmfBuffer.length >= 11) {
      const number = this.dtmfBuffer;
      this.dtmfBuffer = '';
      return this.handleUtterance(number);
    }
    return null;
  }
}
