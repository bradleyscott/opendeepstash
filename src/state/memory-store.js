export class MemoryIngestionStateStore {
  constructor() {
    this.values = new Map();
    this.expiries = new Map();
    this.locks = new Map();
  }

  async get(key, fallback = null) {
    this.expireValue(key);
    return this.values.has(key) ? structuredClone(this.values.get(key)) : fallback;
  }

  async set(key, value, { ttlSeconds } = {}) {
    this.values.set(key, structuredClone(value));
    if (ttlSeconds) this.expiries.set(key, Date.now() + ttlSeconds * 1000);
    else this.expiries.delete(key);
    return value;
  }

  async delete(key) {
    this.values.delete(key);
    this.expiries.delete(key);
  }

  async increment(key, amount = 1) {
    const value = (await this.get(key, 0)) + amount;
    const expiry = this.expiries.get(key);
    await this.set(key, value, expiry ? { ttlSeconds: Math.max(0.001, (expiry - Date.now()) / 1000) } : undefined);
    return value;
  }

  async acquireLock(name, { ttlSeconds = 300 } = {}) {
    const existing = this.locks.get(name);
    if (existing && existing.expiresAt > Date.now()) return null;
    if (existing) this.locks.delete(name);
    const token = crypto.randomUUID();
    this.locks.set(name, { token, expiresAt: Date.now() + ttlSeconds * 1000 });
    return token;
  }

  async releaseLock(name, token) {
    if (this.locks.get(name)?.token !== token) return false;
    this.locks.delete(name);
    return true;
  }

  expireValue(key) {
    const expiresAt = this.expiries.get(key);
    if (expiresAt && expiresAt <= Date.now()) {
      this.values.delete(key);
      this.expiries.delete(key);
    }
  }
}
