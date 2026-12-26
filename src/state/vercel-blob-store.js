import { del, get, put } from '@vercel/blob';

export class VercelBlobIngestionStateStore {
  constructor({ client, prefix = 'state' } = {}) {
    this.client = client || { del, get, put };
    this.prefix = prefix.replace(/^\/|\/$/g, '') || 'state';
  }

  async get(key, fallback = null) {
    const entry = await this.read(pathnameFor(this.prefix, 'values', key));
    if (!entry) return fallback;
    if (entry.data.expiresAt && entry.data.expiresAt <= Date.now()) {
      await this.client.del(entry.pathname).catch(() => {});
      return fallback;
    }
    return entry.data.value;
  }

  async set(key, value, { ttlSeconds } = {}) {
    await this.client.put(
      pathnameFor(this.prefix, 'values', key),
      JSON.stringify({
        key,
        value,
        expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
      }),
      this.putOptions({ allowOverwrite: true }),
    );
    return value;
  }

  async delete(key) {
    await this.client.del(pathnameFor(this.prefix, 'values', key)).catch(() => {});
  }

  async increment(key, amount = 1) {
    const value = (await this.get(key, 0)) + amount;
    await this.set(key, value);
    return value;
  }

  async acquireLock(name, { ttlSeconds = 300 } = {}) {
    const pathname = pathnameFor(this.prefix, 'locks', name);
    const token = crypto.randomUUID();
    const body = JSON.stringify({ token, expiresAt: Date.now() + ttlSeconds * 1000 });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = await this.read(pathname);
      try {
        if (!existing) {
          await this.client.put(pathname, body, this.putOptions({ allowOverwrite: false }));
          return token;
        }
        if (existing.data.expiresAt > Date.now()) return null;
        try {
          await this.client.put(pathname, body, this.putOptions({ allowOverwrite: true, ifMatch: existing.etag }));
          return token;
        } catch {
          // Some Blob responses expose an ETag that conditional put rejects. Never leave an expired lock permanent: force-replace, then verify we still own the token.
          await this.client.put(pathname, body, this.putOptions({ allowOverwrite: true }));
          const verified = await this.read(pathname);
          return verified?.data?.token === token ? token : null;
        }
      } catch {
        // Another invocation won the race for this lock; retry the read or give up.
      }
    }
    return null;
  }

  async releaseLock(name, token) {
    const pathname = pathnameFor(this.prefix, 'locks', name);
    const existing = await this.read(pathname);
    if (!existing || existing.data.token !== token) return false;
    await this.client.del(existing.pathname);
    return true;
  }

  async read(pathname) {
    const result = await this.client.get(pathname, { access: 'public', useCache: false });
    if (!result || result.statusCode !== 200) return null;
    const text = await new Response(result.stream).text();
    return { data: JSON.parse(text), etag: result.blob.etag, pathname: result.blob.pathname };
  }

  putOptions({ allowOverwrite, ifMatch } = {}) {
    return {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite,
      ...(ifMatch ? { ifMatch } : {}),
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 60,
    };
  }
}

function pathnameFor(prefix, kind, key) {
  return `${prefix}/${kind}/${Buffer.from(key).toString('base64url')}.json`;
}
