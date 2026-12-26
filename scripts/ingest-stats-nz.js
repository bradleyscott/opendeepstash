import { ingestStatsNz } from '../src/ingestion/stats-nz.js';

if (!process.env.STATS_NZ_API_KEY) {
  console.error('Set STATS_NZ_API_KEY before running Stats NZ ingestion. Get a subscription key at https://portal.apis.stats.govt.nz/how-to-subscribe');
  process.exitCode = 1;
} else {
  const result = await ingestStatsNz();
  console.log(JSON.stringify({
    published: result.published.map((lesson) => ({ id: lesson.id, title: lesson.title, rows: lesson.provenance.selectedRowCount })),
    skipped: result.skipped,
    catalog: result.index ? {
      lessons: result.index.lessonCount,
      shards: result.index.shardCount,
      generatedAt: result.index.generatedAt,
    } : null,
  }, null, 2));
}
