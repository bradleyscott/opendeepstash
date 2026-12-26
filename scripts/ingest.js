import { LocalCatalogRepository } from '../src/catalog/local-repository.js';
import { ingestWikipedia } from '../src/ingestion/wikipedia.js';
import { ingestStatsNz } from '../src/ingestion/stats-nz.js';

const repository = new LocalCatalogRepository({ outputDir: 'catalog' });
const wikipedia = await ingestWikipedia({ catalogRepository: repository });
const statsNz = process.env.STATS_NZ_API_KEY
  ? await ingestStatsNz({ catalogRepository: repository })
  : { published: [], skipped: [{ title: 'Stats NZ', reason: 'Skipped: STATS_NZ_API_KEY is not set' }] };
const index = await repository.readIndex();

console.log(JSON.stringify({
  published: {
    wikipedia: wikipedia.published.length,
    statsNz: statsNz.published.length,
    total: wikipedia.published.length + statsNz.published.length,
  },
  skipped: [...wikipedia.skipped, ...statsNz.skipped],
  catalog: index ? { lessons: index.lessonCount, shards: index.shardCount, generatedAt: index.generatedAt } : null,
}, null, 2));
