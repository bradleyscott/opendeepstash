import { LocalCatalogRepository } from '../src/catalog/local-repository.js';
import { ingestStatsNz } from '../src/ingestion/stats-nz.js';

if (!process.env.STATS_NZ_API_KEY) {
  console.error('Set STATS_NZ_API_KEY before running Stats NZ ingestion. Get a subscription key at https://portal.apis.stats.govt.nz/how-to-subscribe');
  process.exitCode = 1;
} else {
  const repository = new LocalCatalogRepository({ outputDir: 'catalog' });
  const result = await ingestStatsNz({ catalogRepository: repository });
  const index = await repository.readIndex();
  console.log(JSON.stringify({
    published: result.published.map((lesson) => ({ id: lesson.id, title: lesson.title, rows: lesson.provenance.selectedRowCount })),
    skipped: result.skipped,
    catalog: index ? {
      lessons: index.lessonCount,
      shards: index.shardCount,
      generatedAt: index.generatedAt,
    } : null,
  }, null, 2));
}
