import { ingestWikipedia } from '../src/ingestion/wikipedia.js';

const result = await ingestWikipedia();
console.log(JSON.stringify({
  published: result.published.map((lesson) => ({ id: lesson.id, title: lesson.title, pages: lesson.pages.length })),
  skipped: result.skipped,
  catalog: {
    lessons: result.index.lessonCount,
    shards: result.index.shardCount,
    generatedAt: result.index.generatedAt,
  },
}, null, 2));
