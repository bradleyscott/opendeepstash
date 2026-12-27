import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapters, enabledLanes } from '../api/ingest-worker.js';

test('source lanes are opt-in and default to main only', () => {
  assert.deepEqual([...enabledLanes({})], ['main']);
  assert.deepEqual([...enabledLanes({ SOURCE_LANES: 'main, noncommercial,embed' })], ['main', 'noncommercial', 'embed']);
  assert.equal(createAdapters({}).length, 5);
  assert.equal(createAdapters({ SOURCE_LANES: 'main,noncommercial' }).length, 6);
  assert.equal(createAdapters({ SOURCE_LANES: 'main,noncommercial,embed' }).length, 7);
});
