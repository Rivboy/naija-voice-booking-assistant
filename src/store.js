import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export class JsonAppointmentStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.queue = Promise.resolve();
  }

  async readAll() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async add(appointment) {
    const run = async () => {
      const all = await this.readAll();
      const record = {
        id: crypto.randomUUID(),
        status: 'requested',
        createdAt: new Date().toISOString(),
        ...appointment,
      };
      all.push(record);
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(tmp, `${JSON.stringify(all, null, 2)}\n`, 'utf8');
      await fs.rename(tmp, this.filePath);
      return record;
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  async list() {
    const all = await this.readAll();
    return [...all].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }
}

export function ownerSummary(appointments, businessName) {
  const lines = [`${businessName} booking requests: ${appointments.length}`];
  for (const item of appointments) {
    lines.push(
      `- ${item.name} | ${item.callbackNumber} | ${item.service} | ${item.preferredDateTime} | ${item.status}`,
    );
  }
  return lines.join('\n');
}
