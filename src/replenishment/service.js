export const REPLENISH_TOPIC = 'content-replenish-v2';
export const STATE_KEYS = {
  active: 'content:v2:refill-active',
  dispatch: 'content:v2:refill-dispatch',
  lastRequested: 'content:v2:refill-last-requested',
  lastRun: 'content:v2:refill-last-run',
  lock: 'content:v2:ingest-lock',
};
const ALLOWED_FIELDS = new Set(['requestedCount', 'reason']);

export class ReplenishRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReplenishRequestError';
  }
}

export function parseReplenishRequest(input) {
  const body = input ?? {};
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new ReplenishRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new ReplenishRequestError(`Unsupported request field: ${key}. Send only requestedCount and reason; learner data is not accepted.`);
    }
  }
  const requestedCount = body.requestedCount ?? 20;
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 40) {
    throw new ReplenishRequestError('requestedCount must be an integer between 1 and 40');
  }
  const reason = body.reason ?? 'low-buffer';
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 64) {
    throw new ReplenishRequestError('reason must be a short non-empty string');
  }
  return { requestedCount, reason };
}

export function createReplenishService({
  stateStore,
  enqueue,
  cooldownSeconds = 300,
  now = () => Date.now(),
  randomId = () => crypto.randomUUID(),
} = {}) {
  if (!stateStore || typeof enqueue !== 'function') {
    throw new Error('stateStore and enqueue are required');
  }

  return {
    async requestRefill(input) {
      const request = parseReplenishRequest(input);
      if (await stateStore.get(STATE_KEYS.active)) {
        return { status: 200, queued: false, reason: 'active' };
      }

      const dispatchToken = await stateStore.acquireLock(STATE_KEYS.dispatch, { ttlSeconds: cooldownSeconds });
      if (!dispatchToken) {
        return { status: 200, queued: false, reason: 'cooldown' };
      }

      const requestId = randomId();
      const payload = {
        ...request,
        requestId,
        requestedAt: new Date(now()).toISOString(),
      };
      try {
        await stateStore.set(STATE_KEYS.lastRequested, payload, { ttlSeconds: Math.max(cooldownSeconds * 4, 3600) });
        const messageId = await enqueue(payload, { idempotencyKey: `refill-${requestId}` });
        return { status: 202, queued: true, requestId, messageId };
      } catch (error) {
        await stateStore.releaseLock(STATE_KEYS.dispatch, dispatchToken);
        throw error;
      }
    },
  };
}

export async function runReplenishmentJob({
  stateStore,
  catalogRepository,
  adapters,
  request = null,
  lockTtlSeconds = 300,
  now = () => Date.now(),
  randomId = () => crypto.randomUUID(),
} = {}) {
  if (!stateStore || !catalogRepository || !Array.isArray(adapters)) {
    throw new Error('stateStore, catalogRepository, and adapters are required');
  }
  const lockToken = await stateStore.acquireLock(STATE_KEYS.lock, { ttlSeconds: lockTtlSeconds });
  if (!lockToken) return { skipped: true, reason: 'lock-held' };

  const jobId = randomId();
  const startedAt = new Date(now()).toISOString();
  const bufferedCatalog = createBufferedCatalogRepository(catalogRepository);
  try {
    await stateStore.set(STATE_KEYS.active, { jobId, startedAt }, { ttlSeconds: lockTtlSeconds });
    const results = [];
    let publishedCount = 0;
    for (let index = 0; index < adapters.length; index += 1) {
      const adapter = adapters[index];
      const source = adapter.name || `adapter-${index + 1}`;
      try {
        const result = await adapter({ catalogRepository: bufferedCatalog, stateStore, request });
        const published = result?.published?.length ?? 0;
        publishedCount += published;
        results.push({ source, published, skipped: result?.skipped ?? [] });
      } catch (error) {
        results.push({ source, published: 0, error: error.message });
      }
    }
    const summary = {
      jobId,
      startedAt,
      completedAt: new Date(now()).toISOString(),
      publishedCount,
      results,
    };
    await stateStore.set(STATE_KEYS.lastRun, summary);
    return summary;
  } finally {
    await stateStore.delete(STATE_KEYS.active);
    await stateStore.releaseLock(STATE_KEYS.lock, lockToken);
  }
}

function createBufferedCatalogRepository(repository) {
  let cachedLessons = null;
  return {
    async readLessons() {
      if (!cachedLessons) {
        cachedLessons = typeof repository.readLessons === 'function' ? await repository.readLessons() : [];
      }
      return [...cachedLessons];
    },
    async publish(options) {
      const next = Array.isArray(options?.lessons) ? [...options.lessons] : [];
      const result = await repository.publish(options);
      cachedLessons = next;
      return result;
    },
  };
}
