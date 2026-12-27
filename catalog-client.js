import { CATALOG_VERSION, validateLesson } from './catalog-schema.js';

export class CatalogClient {
  constructor({ indexUrl = '/catalog/index.json', fetchImpl = fetch, seenIds = [], lessonFilter = null } = {}) {
    this.indexUrl = indexUrl;
    this.fetchImpl = fetchImpl;
    this.seenIds = new Set(seenIds);
    this.loadedIds = new Set();
    this.consumedShards = new Set();
    this.nextShardUrl = null;
    this.initialized = false;
    this.lessonFilter = typeof lessonFilter === 'function' ? lessonFilter : null;
  }

  async initialize() {
    const index = await fetchJson(this.indexUrl, this.fetchImpl);
    validateIndex(index);
    this.nextShardUrl = index.firstShard;
    this.initialized = true;
    return index;
  }

  async nextBatch({ refresh = false } = {}) {
    if (!this.initialized) await this.initialize();
    if (!this.nextShardUrl && refresh) await this.refreshIndex();
    const skippedShards = [];

    while (this.nextShardUrl) {
      const shardUrl = this.nextShardUrl;
      const shard = await fetchJson(shardUrl, this.fetchImpl);
      if (shard.version !== CATALOG_VERSION || !Array.isArray(shard.lessons)) {
        throw new Error(`Unsupported catalog shard at ${shardUrl}`);
      }
      this.consumedShards.add(shardUrl);
      this.nextShardUrl = shard.nextShard;

      const lessons = [];
      for (const lesson of shard.lessons) {
        const errors = validateLesson(lesson);
        if (errors.length || this.loadedIds.has(lesson.id) || this.seenIds.has(lesson.id)) continue;
        if (this.lessonFilter && !this.lessonFilter(lesson)) continue;
        this.loadedIds.add(lesson.id);
        lessons.push(lesson);
      }
      if (lessons.length) return { lessons, skippedShards };
      skippedShards.push(shard.index);
    }

    return { lessons: [], skippedShards };
  }

  async refreshIndex() {
    const index = await fetchJson(this.indexUrl, this.fetchImpl);
    validateIndex(index);
    this.nextShardUrl = index.shards
      .map((shard) => shard.url)
      .find((url) => !this.consumedShards.has(url)) || null;
    return index;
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

function validateIndex(index) {
  if (index.version !== CATALOG_VERSION || !Array.isArray(index.shards)) {
    throw new Error('Unsupported catalog index');
  }
}
