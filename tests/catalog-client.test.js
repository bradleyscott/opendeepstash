import test from 'node:test';
import assert from 'node:assert/strict';
import { CatalogClient } from '../catalog-client.js';

function lesson(id) {
  return {
    schemaVersion: 1,
    id,
    contentVersion: 'revision-1',
    title: id,
    topics: ['Physics'],
    format: 'cards',
    licenseLane: 'main',
    durationMinutes: 2,
    quality: 0.9,
    source: {
      label: id,
      url: 'https://example.com/lesson',
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes: 'Automatically segmented; not independently reviewed.',
    },
    provenance: {
      sourceId: 'example',
      sourceItemId: id,
      sourceRevision: 'revision-1',
      retrievedAt: '2026-12-26T00:00:00.000Z',
      reviewStatus: 'auto-published',
      autoAdapted: true,
      transformations: ['section segmentation'],
    },
    pages: [{ kicker: 'Introduction', title: id, text: ['Exact source text.'] }],
  };
}

function fetchCatalog(responses) {
  return async (url) => {
    if (!responses[url]) return { ok: false, status: 404 };
    return { ok: true, json: async () => responses[url] };
  };
}

test('progressively fetches shards and excludes seen or duplicate lessons', async () => {
  const client = new CatalogClient({
    seenIds: ['seen'],
    fetchImpl: fetchCatalog({
      '/catalog/index.json': { version: 1, shards: [{ url: '/catalog/one.json' }], firstShard: '/catalog/one.json' },
      '/catalog/one.json': { version: 1, index: 1, lessons: [lesson('seen'), lesson('new')], nextShard: '/catalog/two.json' },
      '/catalog/two.json': { version: 1, index: 2, lessons: [lesson('new'), lesson('later')], nextShard: null },
    }),
  });

  assert.deepEqual((await client.nextBatch()).lessons.map((item) => item.id), ['new']);
  assert.deepEqual((await client.nextBatch()).lessons.map((item) => item.id), ['later']);
  assert.deepEqual((await client.nextBatch()).lessons, []);
  assert.equal(client.hasMore, false);
});

test('excludes lessons rejected by the content filter', async () => {
  const client = new CatalogClient({
    lessonFilter: (item) => item.id !== 'blocked',
    fetchImpl: fetchCatalog({
      '/catalog/index.json': { version: 1, shards: [{ url: '/catalog/one.json' }], firstShard: '/catalog/one.json' },
      '/catalog/one.json': { version: 1, index: 1, lessons: [lesson('blocked'), lesson('allowed')], nextShard: null },
    }),
  });
  const batch = await client.nextBatch();
  assert.deepEqual(batch.lessons.map((item) => item.id), ['allowed']);
  assert.equal(client.hasMore, false);
});

test('skips invalid lessons and empty shards without publishing them', async () => {
  const client = new CatalogClient({
    fetchImpl: fetchCatalog({
      '/catalog/index.json': { version: 1, shards: [], firstShard: '/catalog/one.json' },
      '/catalog/one.json': { version: 1, index: 1, lessons: [{ id: 'invalid' }], nextShard: '/catalog/two.json' },
      '/catalog/two.json': { version: 1, index: 2, lessons: [lesson('valid')], nextShard: null },
    }),
  });
  const batch = await client.nextBatch();
  assert.deepEqual(batch.lessons.map((item) => item.id), ['valid']);
  assert.deepEqual(batch.skippedShards, [1]);
});

test('fails cleanly when the generated catalog is unavailable', async () => {
  const client = new CatalogClient({ fetchImpl: fetchCatalog({}) });
  await assert.rejects(client.nextBatch(), /HTTP 404/);
});

test('refreshes the index and loads shards appended after exhaustion', async () => {
  let phase = 1;
  const fetchImpl = async (url) => {
    if (url === '/catalog/index.json') {
      const index = phase === 1
        ? { version: 1, firstShard: '/catalog/one.json', shards: [{ url: '/catalog/one.json' }] }
        : {
            version: 1,
            firstShard: '/catalog/one.json',
            shards: [{ url: '/catalog/one.json' }, { url: '/catalog/two.json' }],
          };
      return { ok: true, json: async () => index };
    }
    if (url === '/catalog/one.json') {
      return { ok: true, json: async () => ({ version: 1, index: 1, lessons: [lesson('first')], nextShard: null }) };
    }
    if (url === '/catalog/two.json') {
      return { ok: true, json: async () => ({ version: 1, index: 2, lessons: [lesson('later')], nextShard: null }) };
    }
    return { ok: false, status: 404 };
  };

  const client = new CatalogClient({ fetchImpl });
  assert.deepEqual((await client.nextBatch()).lessons.map((item) => item.id), ['first']);
  assert.deepEqual((await client.nextBatch()).lessons, []);
  assert.equal(client.hasMore, false);

  phase = 2;
  assert.deepEqual((await client.nextBatch({ refresh: true })).lessons.map((item) => item.id), ['later']);
  assert.equal(client.hasMore, false);
});
