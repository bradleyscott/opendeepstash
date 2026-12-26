import { LocalCatalogRepository } from '../src/catalog/local-repository.js';
import { ingestWikipedia } from '../src/ingestion/wikipedia.js';

const repository = new LocalCatalogRepository({ outputDir: 'catalog' });
const result = await ingestWikipedia({ catalogRepository: repository });
const index = await repository.readIndex();
console.log(JSON.stringify({
  published: result.published.map((lesson) => ({ id: lesson.id, title: lesson.title, pages: lesson.pages.length })),
  skipped: result.skipped,
  catalog: index ? {
    lessons: index.lessonCount,
    shards: index.shardCount,
    generatedAt: index.generatedAt,
  } : null,
}, null, 2));
