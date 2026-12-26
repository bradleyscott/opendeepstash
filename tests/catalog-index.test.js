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

test('proxies the configured Blob catalog index without caching it', async () => {
  const handler = createCatalogIndexHandler({
    getBaseUrl: () => 'https://blob.example/catalog',
    fetchImpl: async (url) => {
      assert.equal(url, 'https://blob.example/catalog/index.json');
      return { ok: true, status: 200, text: async () => '{"version":1,"shards":[]}' };
    },
  });
  const result = await invoke(handler);
  assert.equal(result.status, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.body, '{"version":1,"shards":[]}');
});

test('returns 404 when catalog storage is not configured', async () => {
  const handler = createCatalogIndexHandler({ getBaseUrl: () => undefined });
  const result = await invoke(handler);
  assert.equal(result.status, 404);
});
