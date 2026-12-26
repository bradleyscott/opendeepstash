import test from 'node:test';
import assert from 'node:assert/strict';
import { VercelBlobCatalogRepository } from '../src/catalog/vercel-blob-repository.js';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';
import { UpstashIngestionStateStore } from '../src/state/upstash-store.js';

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

test('publishes immutable shard then index to Vercel Blob', async () => {
  const writes = [];
  const repository = new VercelBlobCatalogRepository({
    baseUrl: 'https://blob.example/catalog',
    putImpl: async (pathname, body, options) => writes.push({ pathname, body, options }),
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ version: 1 }) }),
  });

  const index = await repository.publish({ lessons: [lesson()], generatedAt: '2026-12-26T00:00:00.000Z' });
  assert.equal(index.firstShard, 'https://blob.example/catalog/shard-00001.json');
  assert.equal(writes.length, 2);
  assert.equal(writes[0].pathname, index.firstShard);
  assert.equal(writes[1].pathname, 'https://blob.example/catalog/index.json');
  assert.equal(JSON.parse(writes[1].body).shards[0].url, index.firstShard);
  assert.equal(writes[0].options.access, 'public');
  assert.equal((await repository.readIndex()).version, 1);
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
