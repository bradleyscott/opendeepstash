import { writeCatalog } from '../src/catalog/store.js';
import { ingestWikipedia } from '../src/ingestion/wikipedia.js';
import { ingestStatsNz } from '../src/ingestion/stats-nz.js';

const generatedAt = new Date().toISOString();
const wikipedia = await ingestWikipedia({ write: false });
const statsNz = process.env.STATS_NZ_API_KEY
  ? await ingestStatsNz({ write: false })
  : { published: [], skipped: [{ title: 'Stats NZ', reason: 'Skipped: STATS_NZ_API_KEY is not set' }] };
const published = [...wikipedia.published, ...statsNz.published];
const index = await writeCatalog({ outputDir: 'catalog', lessons: published, generatedAt });

console.log(JSON.stringify({
  published: {
    wikipedia: wikipedia.published.length,
    statsNz: statsNz.published.length,
    total: published.length,
  },
  skipped: [...wikipedia.skipped, ...statsNz.skipped],
  catalog: { lessons: index.lessonCount, shards: index.shardCount, generatedAt },
}, null, 2));
