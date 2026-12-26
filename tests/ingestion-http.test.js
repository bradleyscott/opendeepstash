import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchJson } from '../src/ingestion/http.js';

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => data,
  };
}

test('caches successful API responses, including URL object inputs', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'openlearn-http-'));
  let calls = 0;
  try {
    const options = {
      cacheDir,
      fetchImpl: async () => {
        calls += 1;
        return response(200, { answer: 42 });
      },
    };
    const url = new URL('https://example.com/data');
    assert.deepEqual(await fetchJson(url, options), { answer: 42 });
    assert.deepEqual(await fetchJson(url, options), { answer: 42 });
    assert.equal(calls, 1);
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test('retries rate-limited requests before succeeding', async () => {
  let calls = 0;
  const result = await fetchJson('https://example.com/data', {
    sleepImpl: async () => {},
    fetchImpl: async () => {
      calls += 1;
      return calls === 1 ? response(429, {}) : response(200, { ok: true });
    },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 2);
});
