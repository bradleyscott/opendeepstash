import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogIndexHandler } from '../api/catalog-index.js';

function invoke(handler, method = 'GET') {
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; },
  };
  return handler({ method }, res).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    body: res.body,
  }));
}

function streamFor(text) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

test('reads the catalog index directly from the Blob store without caching it', async () => {
  let requestedPath;
  const handler = createCatalogIndexHandler({
    getPath: () => 'catalog/index.json',
    getImpl: async (pathname, options) => {
      requestedPath = pathname;
      assert.equal(options.useCache, false);
      return { statusCode: 200, stream: streamFor('{"version":1,"shards":[]}') };
    },
  });
  const result = await invoke(handler);
  assert.equal(requestedPath, 'catalog/index.json');
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.body, '{"version":1,"shards":[]}');
});

test('returns an empty valid index before the first catalog is published', async () => {
  const handler = createCatalogIndexHandler({ getImpl: async () => null });
  const result = await invoke(handler);
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), {
    version: 1,
    generatedAt: null,
    lessonCount: 0,
    shardCount: 0,
    firstShard: null,
    shards: [],
  });
});
