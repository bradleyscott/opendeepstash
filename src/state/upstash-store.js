export class UpstashIngestionStateStore {
  constructor({ redis } = {}) {
    this.redisPromise = redis ? Promise.resolve(redis) : defaultRedis();
  }

  async get(key, fallback = null) {
    const redis = await this.redisPromise;
    const value = await redis.get(key);
    return value === null || value === undefined ? fallback : value;
  }

  async set(key, value, { ttlSeconds } = {}) {
    const redis = await this.redisPromise;
    await redis.set(key, value, ttlSeconds ? { ex: ttlSeconds } : undefined);
    return value;
  }

  async delete(key) {
    const redis = await this.redisPromise;
    await redis.del(key);
  }

  async increment(key, amount = 1) {
    const redis = await this.redisPromise;
    return redis.incrby(key, amount);
  }

  async acquireLock(name, { ttlSeconds = 300 } = {}) {
    const redis = await this.redisPromise;
    const token = crypto.randomUUID();
    const result = await redis.set(name, token, { nx: true, ex: ttlSeconds });
    return result === 'OK' ? token : null;
  }

  async releaseLock(name, token) {
    const redis = await this.redisPromise;
    const script = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;
    return (await redis.eval(script, [name], [token])) === 1;
  }
}

async function defaultRedis() {
  const { Redis } = await import('@upstash/redis');
  return Redis.fromEnv();
}
