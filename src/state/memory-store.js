export class MemoryIngestionStateStore {
  constructor() {
    this.values = new Map();
    this.locks = new Map();
  }

  async get(key, fallback = null) {
    return this.values.has(key) ? structuredClone(this.values.get(key)) : fallback;
  }

  async set(key, value) {
    this.values.set(key, structuredClone(value));
    return value;
  }

  async delete(key) {
    this.values.delete(key);
  }

  async increment(key, amount = 1) {
    const value = (await this.get(key, 0)) + amount;
    await this.set(key, value);
    return value;
  }

  async acquireLock(name, { ttlSeconds = 300 } = {}) {
    if (this.locks.has(name)) return null;
    const token = crypto.randomUUID();
    this.locks.set(name, { token, expiresAt: Date.now() + ttlSeconds * 1000 });
    return token;
  }

  async releaseLock(name, token) {
    if (this.locks.get(name)?.token !== token) return false;
    this.locks.delete(name);
    return true;
  }
}
