import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { createReplenishHandler } from './api/replenish.js';
import { LocalCatalogRepository } from './src/catalog/local-repository.js';
import { ingestEmbedSources } from './src/ingestion/embed-sources.js';
import { ingestGutenberg } from './src/ingestion/gutenberg.js';
import { NONCOMMERCIAL_WEB_SOURCES } from './src/ingestion/noncommercial-sources.js';
import { ingestOurWorldInData } from './src/ingestion/ourworldindata.js';
import { ingestStatsNz } from './src/ingestion/stats-nz.js';
import { ingestWebSources } from './src/ingestion/web-sources.js';
import { ingestWikipedia } from './src/ingestion/wikipedia.js';
import { createReplenishService, runReplenishmentJob } from './src/replenishment/service.js';
import { FileIngestionStateStore } from './src/state/file-store.js';

const root = process.cwd();
const port = Number(process.env.PORT || 4173);
const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const localStateStore = new FileIngestionStateStore({ path: '.cache/ingestion-state.json' });
const localCatalogRepository = new LocalCatalogRepository({ outputDir: 'catalog' });

async function localWikipediaAdapter(deps) {
  const requested = deps.request?.requestedCount ?? 20;
  return ingestWikipedia({
    ...deps,
    write: true,
    maxCandidates: Math.min(Math.max(4, Math.ceil(requested * 0.45)), 10),
  });
}

async function localWebSourcesAdapter(deps) {
  return ingestWebSources({ ...deps, write: true });
}

async function localNoncommercialWebSourcesAdapter(deps) {
  return ingestWebSources({ ...deps, write: true, sources: NONCOMMERCIAL_WEB_SOURCES });
}

async function localOurWorldInDataAdapter(deps) {
  return ingestOurWorldInData({ ...deps, write: true });
}

async function localGutenbergAdapter(deps) {
  return ingestGutenberg({ ...deps, write: true });
}

async function localEmbedSourcesAdapter(deps) {
  return ingestEmbedSources({ ...deps, write: true });
}

async function localStatsNzAdapter(deps) {
  if (!process.env.STATS_NZ_API_KEY) {
    return { published: [], skipped: [{ title: 'Stats NZ', reason: 'Skipped: STATS_NZ_API_KEY is not set' }] };
  }
  return ingestStatsNz({ ...deps, write: true, apiKey: process.env.STATS_NZ_API_KEY });
}

function localAdapters(env = process.env) {
  const lanes = new Set((env.SOURCE_LANES || 'main').split(',').map((lane) => lane.trim()).filter(Boolean));
  const adapters = [];
  if (lanes.has('main')) {
    adapters.push(localWikipediaAdapter, localWebSourcesAdapter, localOurWorldInDataAdapter, localGutenbergAdapter, localStatsNzAdapter);
  }
  if (lanes.has('noncommercial')) adapters.push(localNoncommercialWebSourcesAdapter);
  if (lanes.has('embed')) adapters.push(localEmbedSourcesAdapter);
  return adapters;
}

const localService = createReplenishService({
  stateStore: localStateStore,
  cooldownSeconds: Number(process.env.REPLENISH_COOLDOWN_SECONDS || 300),
  enqueue: async (payload) => {
    setImmediate(() => {
      runReplenishmentJob({
        stateStore: localStateStore,
        catalogRepository: localCatalogRepository,
        adapters: localAdapters(),
        request: payload,
      }).then((result) => {
        if (result.skipped) console.log(`Local replenishment skipped: ${result.reason}`);
        else console.log(`Local replenishment finished: ${result.publishedCount} lesson(s) published`);
      }).catch((error) => console.error('Local replenishment failed', error));
    });
    return `local-${payload.requestId}`;
  },
});
const localReplenishHandler = createReplenishHandler({ getService: () => localService });

createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname === '/api/replenish') {
      await localReplenishHandler(request, response);
      return;
    }

    const filePath = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!filePath.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end('Forbidden');
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': types[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  }
}).listen(port, () => {
  console.log(`OpenDeepstash prototype: http://localhost:${port}`);
});
