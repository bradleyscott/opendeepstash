import { CATALOG_VERSION, validateLesson } from './src/catalog/schema.js';

export class CatalogClient {
  constructor({ indexUrl = '/catalog/index.json', fetchImpl = fetch, seenIds = [] } = {}) {
    this.indexUrl = indexUrl;
    this.fetchImpl = fetchImpl;
    this.seenIds = new Set(seenIds);
    this.loadedIds = new Set();
    this.nextShardUrl = null;
    this.initialized = false;
  }

  async initialize() {
    const index = await fetchJson(this.indexUrl, this.fetchImpl);
    if (index.version !== CATALOG_VERSION || !Array.isArray(index.shards)) {
      throw new Error('Unsupported catalog index');
    }
    this.nextShardUrl = index.firstShard;
    this.initialized = true;
    return index;
  }

  async nextBatch() {
    if (!this.initialized) await this.initialize();
    const skippedShards = [];

    while (this.nextShardUrl) {
      const shard = await fetchJson(this.nextShardUrl, this.fetchImpl);
      if (shard.version !== CATALOG_VERSION || !Array.isArray(shard.lessons)) {
        throw new Error(`Unsupported catalog shard at ${this.nextShardUrl}`);
      }
      this.nextShardUrl = shard.nextShard;

      const lessons = [];
      for (const lesson of shard.lessons) {
        const errors = validateLesson(lesson);
        if (errors.length || this.loadedIds.has(lesson.id) || this.seenIds.has(lesson.id)) continue;
        this.loadedIds.add(lesson.id);
        lessons.push(lesson);
      }
      if (lessons.length) return { lessons, skippedShards };
      skippedShards.push(shard.index);
    }

    return { lessons: [], skippedShards };
  }

  get hasMore() {
    return Boolean(this.nextShardUrl);
  }
}

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Catalog request failed with HTTP ${response.status}`);
  return response.json();
}
