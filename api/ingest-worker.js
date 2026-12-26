import { QueueClient } from '@vercel/queue';
import { Redis } from '@upstash/redis';
import { VercelBlobCatalogRepository } from '../src/catalog/vercel-blob-repository.js';
import { ingestStatsNz } from '../src/ingestion/stats-nz.js';
import { ingestWikipedia } from '../src/ingestion/wikipedia.js';
import { runReplenishmentJob } from '../src/replenishment/service.js';
import { UpstashIngestionStateStore } from '../src/state/upstash-store.js';

const queue = new QueueClient();

async function wikipediaAdapter(deps) {
  const requested = deps.request?.requestedCount ?? 20;
  return ingestWikipedia({
    ...deps,
    write: true,
    cacheDir: null,
    maxCandidates: Math.min(requested, 20),
  });
}

async function statsNzAdapter(deps) {
  if (!process.env.STATS_NZ_API_KEY) {
    return { published: [], skipped: [{ title: 'Stats NZ', reason: 'Skipped: STATS_NZ_API_KEY is not set' }] };
  }
  return ingestStatsNz({ ...deps, write: true, cacheDir: null });
}

async function processReplenishment(message) {
  const stateStore = new UpstashIngestionStateStore({ redis: Redis.fromEnv() });
  const catalogRepository = new VercelBlobCatalogRepository({
    baseUrl: process.env.CATALOG_PUBLIC_BASE_URL,
  });
  const result = await runReplenishmentJob({
    stateStore,
    catalogRepository,
    adapters: [wikipediaAdapter, statsNzAdapter],
    request: message,
  });
  console.log('Content replenishment result', JSON.stringify({
    requestId: message?.requestId ?? null,
    ...result,
  }));
  return result;
}

export const handler = queue.handleNodeCallback(processReplenishment, { visibilityTimeoutSeconds: 300 });
export default handler;
