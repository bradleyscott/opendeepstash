import { head, put } from '@vercel/blob';
import { buildCatalog } from './build.js';

export class VercelBlobCatalogRepository {
  constructor({
    baseUrl = process.env.CATALOG_PUBLIC_BASE_URL,
    pathPrefix = process.env.CATALOG_BLOB_PREFIX || 'catalog',
    putImpl = put,
    headImpl = head,
    fetchImpl = fetch,
  } = {}) {
    this.baseUrl = baseUrl ? baseUrl.replace(/\/$/, '') : null;
    this.pathPrefix = pathPrefix.replace(/^\/|\/$/g, '') || 'catalog';
    this.putImpl = putImpl;
    this.headImpl = headImpl;
    this.fetchImpl = fetchImpl;
  }

  async resolveBaseUrl() {
    if (this.baseUrl) return this.baseUrl;
    try {
      const existing = await this.headImpl(`${this.pathPrefix}/index.json`);
      if (existing?.url) {
        this.baseUrl = existing.url.replace(/\/index\.json$/, '');
        return this.baseUrl;
      }
    } catch {
      // No index has been published yet; establish the base from a probe below.
    }
    const probe = await this.putImpl(
      `${this.pathPrefix}/.base-probe.json`,
      '{}',
      this.putOptions({ allowOverwrite: true, cacheControlMaxAge: 60 }),
    );
    if (!probe?.url) throw new Error('Could not resolve public base URL from Vercel Blob');
    this.baseUrl = probe.url.replace(/\/\.base-probe\.json$/, '');
    return this.baseUrl;
  }

  async publish({ lessons, shardSize = 20, generatedAt = new Date().toISOString() }) {
    const baseUrl = await this.resolveBaseUrl();
    const { index, shards } = buildCatalog({ lessons, shardSize, generatedAt, basePath: baseUrl });

    for (const shard of shards) {
      const { url: _publicUrl, ...body } = shard;
      const pathname = `${this.pathPrefix}/shard-${String(shard.index).padStart(5, '0')}.json`;
      await this.putJson(pathname, body, 60 * 60 * 24 * 365);
    }
    await this.putJson(`${this.pathPrefix}/index.json`, index, 60);
    return index;
  }

  async readIndex() {
    const baseUrl = await this.resolveBaseUrl();
    const response = await this.fetchImpl(`${baseUrl}/index.json`, {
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
    await this.putImpl(pathname, JSON.stringify(value, null, 2), this.putOptions({ allowOverwrite: true, cacheControlMaxAge }));
  }

  putOptions({ allowOverwrite, cacheControlMaxAge }) {
    return {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge,
    };
  }
}
