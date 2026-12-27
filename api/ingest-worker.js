import { QueueClient } from '@vercel/queue';
import { VercelBlobCatalogRepository } from '../src/catalog/vercel-blob-repository.js';
import { ingestEmbedSources } from '../src/ingestion/embed-sources.js';
import { ingestGutenberg } from '../src/ingestion/gutenberg.js';
import { NONCOMMERCIAL_WEB_SOURCES } from '../src/ingestion/noncommercial-sources.js';
import { ingestOurWorldInData } from '../src/ingestion/ourworldindata.js';
import { ingestStatsNz } from '../src/ingestion/stats-nz.js';
import { ingestWebSources, WEB_SOURCES } from '../src/ingestion/web-sources.js';
import { ingestWikipedia } from '../src/ingestion/wikipedia.js';
import { runReplenishmentJob } from '../src/replenishment/service.js';
import { VercelBlobIngestionStateStore } from '../src/state/vercel-blob-store.js';

const queue = new QueueClient();

export function enabledLanes(env = process.env) {
  const raw = env.SOURCE_LANES || 'main';
  return new Set(raw.split(',').map((lane) => lane.trim()).filter(Boolean));
}

async function wikipediaAdapter(deps) {
  const requested = deps.request?.requestedCount ?? 20;
  return ingestWikipedia({
    ...deps,
    write: true,
    cacheDir: null,
    // Leave room for the other allowlisted sources in each refill.
    maxCandidates: Math.min(Math.max(4, Math.ceil(requested * 0.45)), 10),
  });
}

async function mainWebSourcesAdapter(deps) {
  return ingestWebSources({
    ...deps,
    write: true,
    cacheDir: null,
    sources: WEB_SOURCES,
  });
}

async function noncommercialWebSourcesAdapter(deps) {
  return ingestWebSources({
    ...deps,
    write: true,
    cacheDir: null,
    sources: NONCOMMERCIAL_WEB_SOURCES,
  });
}

async function ourWorldInDataAdapter(deps) {
  return ingestOurWorldInData({ ...deps, write: true, cacheDir: null });
}

async function gutenbergAdapter(deps) {
  return ingestGutenberg({ ...deps, write: true, cacheDir: null });
}

async function statsNzAdapter(deps) {
  if (!process.env.STATS_NZ_API_KEY) {
    return { published: [], skipped: [{ title: 'Stats NZ', reason: 'Skipped: STATS_NZ_API_KEY is not set' }] };
  }
  return ingestStatsNz({ ...deps, write: true, cacheDir: null });
}

async function embedSourcesAdapter(deps) {
  return ingestEmbedSources({ ...deps, write: true, cacheDir: null });
}

export function createAdapters(env = process.env) {
  const lanes = enabledLanes(env);
  const adapters = [];
  if (lanes.has('main')) {
    adapters.push(wikipediaAdapter, mainWebSourcesAdapter, ourWorldInDataAdapter, gutenbergAdapter, statsNzAdapter);
  }
  if (lanes.has('noncommercial')) adapters.push(noncommercialWebSourcesAdapter);
  if (lanes.has('embed')) adapters.push(embedSourcesAdapter);
  return adapters;
}

async function processReplenishment(message) {
  const stateStore = new VercelBlobIngestionStateStore();
  const catalogRepository = new VercelBlobCatalogRepository({
    baseUrl: process.env.CATALOG_PUBLIC_BASE_URL,
  });
  const result = await runReplenishmentJob({
    stateStore,
    catalogRepository,
    adapters: createAdapters(),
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
