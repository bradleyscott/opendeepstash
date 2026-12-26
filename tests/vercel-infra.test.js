import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VercelBlobCatalogRepository } from '../src/catalog/vercel-blob-repository.js';
import { FileIngestionStateStore } from '../src/state/file-store.js';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';
import { UpstashIngestionStateStore } from '../src/state/upstash-store.js';
import { VercelBlobIngestionStateStore } from '../src/state/vercel-blob-store.js';

function lesson() {
  return {
    schemaVersion: 1,
    id: 'wikipedia-123',
    contentVersion: 'revision-1',
    title: 'A source lesson',
    topics: ['Physics'],
    format: 'cards',
    licenseLane: 'main',
    durationMinutes: 2,
    quality: 0.9,
    source: {
      label: 'Trusted source',
      url: 'https://example.com/lesson',
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes: 'Automatically segmented; not independently reviewed.',
    },
    provenance: {
      sourceId: 'example',
      sourceItemId: '123',
      sourceRevision: 'revision-1',
      retrievedAt: '2026-12-26T00:00:00.000Z',
      reviewStatus: 'auto-published',
      autoAdapted: true,
      transformations: ['section segmentation'],
    },
    pages: [{ kicker: 'Introduction', title: 'A lesson', text: ['Exact source text.'] }],
  };
}

test('publishes content-hashed immutable shards then index to Vercel Blob', async () => {
  const writes = [];
  const repository = new VercelBlobCatalogRepository({
    baseUrl: 'https://blob.example/catalog',
    putImpl: async (pathname, body, options) => writes.push({ pathname, body, options }),
    getImpl: async (pathname, options) => {
      assert.equal(options.useCache, false);
      const write = writes.find((item) => item.pathname === pathname);
      if (!write) return null;
      const bytes = new TextEncoder().encode(write.body);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      return { statusCode: 200, stream };
    },
  });

  const index = await repository.publish({ lessons: [lesson()], generatedAt: '2026-12-26T00:00:00.000Z' });
  assert.match(index.firstShard, /^https:\/\/blob\.example\/catalog\/shard-00001-[a-f0-9]{12}\.json$/);
  assert.equal(writes.length, 2);
  assert.match(writes[0].pathname, /^catalog\/shard-00001-[a-f0-9]{12}\.json$/);
  assert.equal(writes[1].pathname, 'catalog/index.json');
  assert.equal(JSON.parse(writes[1].body).shards[0].url, index.firstShard);
  assert.equal(writes[0].options.access, 'public');
  assert.equal((await repository.readIndex()).version, 1);
});

test('file state store persists cursors and locks across instances', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'openlearn-state-'));
  const path = join(directory, 'state.json');
  try {
    const first = new FileIngestionStateStore({ path });
    await first.set('source:wikipedia:cursor', { cmcontinue: 'page-2' });
    await first.increment('catalog:ready-count', 3);
    const token = await first.acquireLock('content:lock');
    assert.ok(token);

    const second = new FileIngestionStateStore({ path });
    assert.deepEqual(await second.get('source:wikipedia:cursor'), { cmcontinue: 'page-2' });
    assert.equal(await second.get('catalog:ready-count'), 3);
    assert.equal(await second.acquireLock('content:lock'), null);
    assert.equal(await second.releaseLock('content:lock', token), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('memory state store expires values and locks with TTLs', async () => {
  const store = new MemoryIngestionStateStore();
  await store.set('short-lived', 'value', { ttlSeconds: 0.01 });
  const token = await store.acquireLock('short-lock', { ttlSeconds: 0.01 });
  assert.ok(token);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(await store.get('short-lived', null), null);
  assert.ok(await store.acquireLock('short-lock', { ttlSeconds: 1 }));
  assert.equal(await store.releaseLock('short-lock', token), false);
});

test('memory state store handles cursors and lock ownership', async () => {
  const store = new MemoryIngestionStateStore();
  assert.equal(await store.get('missing', 'fallback'), 'fallback');
  await store.set('source:wikipedia:cursor', 4);
  assert.equal(await store.increment('source:wikipedia:cursor', 3), 7);
  const token = await store.acquireLock('content:lock');
  assert.ok(token);
  assert.equal(await store.acquireLock('content:lock'), null);
  assert.equal(await store.releaseLock('content:lock', 'wrong-token'), false);
  assert.equal(await store.releaseLock('content:lock', token), true);
});

function fakeBlobClient() {
  const store = new Map();
  let version = 0;
  return {
    store,
    async put(pathname, body, options = {}) {
      const existing = store.get(pathname);
      if (options.ifMatch !== undefined && existing?.etag !== options.ifMatch) {
        throw new Error('precondition failed');
      }
      if (!options.allowOverwrite && existing) throw new Error('blob already exists');
      const etag = `etag-${++version}`;
      store.set(pathname, { body, etag });
      return { pathname, etag };
    },
    async get(pathname) {
      const existing = store.get(pathname);
      if (!existing) return null;
      const bytes = new TextEncoder().encode(existing.body);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
      return { statusCode: 200, stream, blob: { etag: existing.etag, pathname } };
    },
    async del(pathname) {
      store.delete(pathname);
    },
  };
}

test('Vercel Blob state store persists values and uses atomic lock writes', async () => {
  const client = fakeBlobClient();
  const store = new VercelBlobIngestionStateStore({ client });
  await store.set('source:wikipedia:cursor', { cmcontinue: 'page-2' });
  assert.deepEqual(await store.get('source:wikipedia:cursor'), { cmcontinue: 'page-2' });
  assert.equal(await store.increment('catalog:ready-count', 2), 2);

  const token = await store.acquireLock('content:lock', { ttlSeconds: 30 });
  assert.ok(token);
  assert.equal(await store.acquireLock('content:lock', { ttlSeconds: 30 }), null);
  assert.equal(await store.releaseLock('content:lock', 'wrong-token'), false);
  assert.equal(await store.releaseLock('content:lock', token), true);
  const nextToken = await store.acquireLock('content:lock', { ttlSeconds: 30 });
  assert.ok(nextToken);
  assert.notEqual(nextToken, token);

  await store.set('short-lived', 'value', { ttlSeconds: 0.01 });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(await store.get('short-lived', null), null);
});

test('Upstash state adapter maps Redis operations and safe lock release', async () => {
  const values = new Map();
  const redis = {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value, options) => {
      if (options?.nx && values.has(key)) return null;
      values.set(key, value);
      return 'OK';
    },
    del: async (key) => values.delete(key) ? 1 : 0,
    incrby: async (key, amount) => {
      const next = (values.get(key) || 0) + amount;
      values.set(key, next);
      return next;
    },
    eval: async (_script, [key], [token]) => {
      if (values.get(key) !== token) return 0;
      values.delete(key);
      return 1;
    },
  };
  const store = new UpstashIngestionStateStore({ redis });
  await store.set('source:wikipedia:cursor', 1);
  assert.equal(await store.increment('source:wikipedia:cursor', 2), 3);
  const token = await store.acquireLock('content:lock');
  assert.ok(token);
  assert.equal(await store.acquireLock('content:lock'), null);
  assert.equal(await store.releaseLock('content:lock', 'wrong-token'), false);
  assert.equal(await store.releaseLock('content:lock', token), true);
});
