import { assertValidLessons, CATALOG_VERSION } from '../../catalog-schema.js';

export function buildCatalog({ lessons, shardSize = 20, generatedAt = new Date().toISOString(), basePath = '/catalog' }) {
  assertValidLessons(lessons);
  if (!Number.isInteger(shardSize) || shardSize < 1) throw new Error('shardSize must be a positive integer');

  const sortedLessons = [...lessons].sort((a, b) => a.id.localeCompare(b.id));
  const shardCount = Math.ceil(sortedLessons.length / shardSize);
  const shards = [];

  for (let index = 0; index < shardCount; index += 1) {
    const number = index + 1;
    const shardLessons = sortedLessons.slice(index * shardSize, (index + 1) * shardSize);
    const url = shardUrl(basePath, number);
    shards.push({
      version: CATALOG_VERSION,
      index: number,
      lessonCount: shardLessons.length,
      nextShard: number < shardCount ? shardUrl(basePath, number + 1) : null,
      lessons: shardLessons,
      url,
    });
  }

  return {
    index: {
      version: CATALOG_VERSION,
      generatedAt,
      lessonCount: sortedLessons.length,
      shardCount,
      firstShard: shardCount ? shards[0].url : null,
      shards: shards.map(({ url, lessonCount }) => ({ url, lessonCount })),
    },
    shards,
  };
}

function shardUrl(basePath, number) {
  return `${basePath.replace(/\/$/, '')}/shard-${String(number).padStart(5, '0')}.json`;
}
