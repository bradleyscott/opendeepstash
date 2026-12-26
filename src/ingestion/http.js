import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const DEFAULT_USER_AGENT = 'OpenDeepstash/0.1 (personal educational prototype; scheduled source ingestion)';

export async function fetchJson(url, options = {}) {
  const {
    cacheDir,
    maxAgeMs = 6 * 60 * 60 * 1000,
    timeoutMs = 15000,
    retries = 3,
    fetchImpl = fetch,
    sleepImpl = sleep,
    headers = {},
  } = options;
  const cachePath = cacheDir ? join(cacheDir, `${hash(String(url))}.json`) : null;

  if (cachePath) {
    const cached = await readCache(cachePath, maxAgeMs);
    if (cached !== null) return cached;
  }

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { 'User-Agent': DEFAULT_USER_AGENT, Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if ((response.status === 429 || response.status >= 500) && attempt < retries) {
        const retryAfter = Number(response.headers.get('retry-after'));
        await sleepImpl(Number.isFinite(retryAfter) ? retryAfter * 1000 : 500 * 2 ** attempt);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);

      const data = await response.json();
      if (cachePath) {
        await mkdir(cacheDir, { recursive: true });
        await writeFile(cachePath, JSON.stringify({ fetchedAt: new Date().toISOString(), data }), 'utf8');
      }
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleepImpl(500 * 2 ** attempt);
    }
  }
  throw lastError;
}

async function readCache(path, maxAgeMs) {
  try {
    const raw = await readFile(path, 'utf8');
    const { fetchedAt, data } = JSON.parse(raw);
    if (Date.now() - Date.parse(fetchedAt) > maxAgeMs) return null;
    return data;
  } catch {
    return null;
  }
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
