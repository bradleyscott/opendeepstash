import { buildCatalog } from './build.js';

export class VercelBlobCatalogRepository {
  constructor({
    baseUrl = process.env.CATALOG_PUBLIC_BASE_URL,
    pathPrefix = process.env.CATALOG_BLOB_PREFIX || 'catalog',
    putImpl,
    fetchImpl = fetch,
  } = {}) {
    if (!baseUrl) throw new Error('CATALOG_PUBLIC_BASE_URL is required for Vercel Blob catalog storage');
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.pathPrefix = pathPrefix.replace(/^\/|\/$/g, '') || 'catalog';
    this.putImpl = putImpl || defaultPut;
    this.fetchImpl = fetchImpl;
  }

  async publish({ lessons, shardSize = 20, generatedAt = new Date().toISOString() }) {
    const { index, shards } = buildCatalog({ lessons, shardSize, generatedAt, basePath: this.baseUrl });

    for (const shard of shards) {
      const { url: _publicUrl, ...body } = shard;
      const pathname = `${this.pathPrefix}/shard-${String(shard.index).padStart(5, '0')}.json`;
      await this.putJson(pathname, body, 60 * 60 * 24 * 365);
    }
    await this.putJson(`${this.pathPrefix}/index.json`, index, 60);
    return index;
  }

  async readIndex() {
    const response = await this.fetchImpl(`${this.baseUrl}/index.json`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Catalog index read failed with HTTP ${response.status}`);
    return response.json();
  }

  async readLessons() {
    const index = await this.readIndex();
    if (!index) return [];
    const lessons = [];
    for (const shard of index.shards || []) {
      const response = await this.fetchImpl(shard.url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Catalog shard read failed with HTTP ${response.status}`);
      const body = await response.json();
      lessons.push(...(body.lessons || []));
    }
    return lessons;
  }

  async putJson(pathname, value, cacheControlMaxAge) {
    await this.putImpl(pathname, JSON.stringify(value, null, 2), {
      access: 'public',
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge,
    });
  }
}

async function defaultPut(pathname, body, options) {
  const { put } = await import('@vercel/blob');
  return put(pathname, body, options);
}
