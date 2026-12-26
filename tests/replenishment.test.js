import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplenishHandler } from '../api/replenish.js';
import {
  createReplenishService,
  parseReplenishRequest,
  ReplenishRequestError,
  runReplenishmentJob,
} from '../src/replenishment/service.js';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';

test('accepts only profile-free replenishment fields', () => {
  assert.deepEqual(parseReplenishRequest({}), { requestedCount: 20, reason: 'low-buffer' });
  assert.deepEqual(parseReplenishRequest({ requestedCount: 40, reason: 'low-buffer' }), { requestedCount: 40, reason: 'low-buffer' });
  assert.throws(() => parseReplenishRequest({ requestedCount: 41 }), ReplenishRequestError);
  assert.throws(() => parseReplenishRequest({ profile: { topics: ['Physics'] } }), /Unsupported request field/);
});

test('enqueues one refill, then deduplicates during cooldown', async () => {
  const stateStore = new MemoryIngestionStateStore();
  const enqueued = [];
  const service = createReplenishService({
    stateStore,
    enqueue: async (payload, options) => {
      enqueued.push({ payload, options });
      return 'message-1';
    },
    now: () => Date.parse('2026-12-26T00:00:00.000Z'),
    randomId: () => 'request-1',
  });

  const first = await service.requestRefill({ requestedCount: 20, reason: 'low-buffer' });
  assert.equal(first.status, 202);
  assert.equal(first.queued, true);
  assert.equal(first.messageId, 'message-1');
  assert.equal(enqueued[0].payload.requestId, 'request-1');
  assert.equal(enqueued[0].options.idempotencyKey, 'refill-request-1');

  const second = await service.requestRefill({ requestedCount: 20, reason: 'low-buffer' });
  assert.equal(second.status, 200);
  assert.equal(second.queued, false);
  assert.equal(second.reason, 'cooldown');
  assert.equal(enqueued.length, 1);
});

test('reports an active worker and releases the dispatch lock after enqueue failure', async () => {
  const activeStore = new MemoryIngestionStateStore();
  await activeStore.set('content:refill:active', { jobId: 'job-1' });
  const activeService = createReplenishService({ stateStore: activeStore, enqueue: async () => 'nope' });
  assert.deepEqual(await activeService.requestRefill({}), { status: 200, queued: false, reason: 'active' });

  const failingStore = new MemoryIngestionStateStore();
  let attempts = 0;
  const service = createReplenishService({
    stateStore: failingStore,
    enqueue: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('queue unavailable');
      return 'message-2';
    },
  });
  await assert.rejects(service.requestRefill({}), /queue unavailable/);
  assert.equal((await service.requestRefill({})).queued, true);
});

test('worker lock prevents overlap and isolates adapter failures', async () => {
  const stateStore = new MemoryIngestionStateStore();
  const repository = { readLessons: async () => [], publish: async () => ({}) };
  let sawActive = false;
  const summary = await runReplenishmentJob({
    stateStore,
    catalogRepository: repository,
    randomId: () => 'job-1',
    adapters: [
      async function goodAdapter({ stateStore: activeStore }) {
        sawActive = Boolean(await activeStore.get('content:refill:active'));
        return { published: [{ id: 'one' }, { id: 'two' }], skipped: [] };
      },
      async function badAdapter() {
        throw new Error('source unavailable');
      },
    ],
  });
  assert.equal(sawActive, true);
  assert.equal(summary.publishedCount, 2);
  assert.equal(summary.results.length, 2);
  assert.equal(summary.results[1].error, 'source unavailable');
  assert.equal(await stateStore.get('content:refill:active'), null);
  assert.deepEqual(await stateStore.get('content:refill:last-run'), summary);
});

test('replenish endpoint returns JSON status and rejects invalid input', async () => {
  const service = createReplenishService({
    stateStore: new MemoryIngestionStateStore(),
    enqueue: async () => 'message-1',
    randomId: () => 'request-1',
  });
  const invoke = async (req) => {
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      end(body) { this.body = body; },
    };
    await createReplenishHandler({ getService: () => service })(req, res);
    return { status: res.statusCode, headers: res.headers, body: JSON.parse(res.body) };
  };

  const accepted = await invoke({ method: 'POST', body: { requestedCount: 20, reason: 'low-buffer' } });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.body.queued, true);

  const rejected = await invoke({ method: 'POST', body: { profile: 'not allowed' } });
  assert.equal(rejected.status, 400);
  assert.match(rejected.body.error, /Unsupported request field/);

  const wrongMethod = await invoke({ method: 'GET' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.Allow, 'POST');
});
