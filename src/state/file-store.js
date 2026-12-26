import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MemoryIngestionStateStore } from './memory-store.js';

export class FileIngestionStateStore extends MemoryIngestionStateStore {
  constructor({ path = '.cache/ingestion-state.json' } = {}) {
    super();
    this.path = path;
    this.loaded = false;
  }

  async get(key, fallback = null) {
    await this.load();
    return super.get(key, fallback);
  }

  async set(key, value, options) {
    await this.load();
    const result = await super.set(key, value, options);
    await this.save();
    return result;
  }

  async delete(key) {
    await this.load();
    await super.delete(key);
    await this.save();
  }

  async increment(key, amount = 1) {
    await this.load();
    const result = await super.increment(key, amount);
    await this.save();
    return result;
  }

  async acquireLock(name, options) {
    await this.load();
    const token = await super.acquireLock(name, options);
    if (token) await this.save();
    return token;
  }

  async releaseLock(name, token) {
    await this.load();
    const released = await super.releaseLock(name, token);
    if (released) await this.save();
    return released;
  }

  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const data = JSON.parse(await readFile(this.path, 'utf8'));
      this.values = new Map(Object.entries(data.values || {}));
      this.expiries = new Map(Object.entries(data.expiries || {}).map(([key, value]) => [key, Number(value)]));
      this.locks = new Map(Object.entries(data.locks || {}));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async save() {
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    await writeFile(temporary, JSON.stringify({
      values: Object.fromEntries(this.values),
      expiries: Object.fromEntries(this.expiries),
      locks: Object.fromEntries(this.locks),
    }, null, 2), 'utf8');
    await rename(temporary, this.path);
  }
}
