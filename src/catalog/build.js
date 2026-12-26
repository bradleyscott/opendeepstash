import { createHash } from 'node:crypto';
import { assertValidLessons, CATALOG_VERSION } from '../../catalog-schema.js';

export function buildCatalog({
  lessons,
  shardSize = 20,
  generatedAt = new Date().toISOString(),
  basePath = '/catalog',
  versioned = false,
}) {
  assertValidLessons(lessons);
  if (!Number.isInteger(shardSize) || shardSize < 1) throw new Error('shardSize must be a positive integer');

  const sortedLessons = [...lessons].sort((a, b) => a.id.localeCompare(b.id));
  const shardCount = Math.ceil(sortedLessons.length / shardSize);
  const groups = [];
  for (let index = 0; index < shardCount; index += 1) {
    groups.push(sortedLessons.slice(index * shardSize, (index + 1) * shardSize));
  }
  const entries = groups.map((shardLessons, index) => {
    const number = index + 1;
    const hash = versioned
      ? createHash('sha256').update(JSON.stringify(shardLessons)).digest('hex').slice(0, 12)
      : null;
    return { number, shardLessons, url: shardUrl(basePath, number, hash) };
  });
  const shards = entries.map((entry, index) => ({
    version: CATALOG_VERSION,
    index: entry.number,
    lessonCount: entry.shardLessons.length,
    nextShard: entries[index + 1]?.url || null,
    lessons: entry.shardLessons,
    url: entry.url,
  }));

  return {
    index: {
      version: CATALOG_VERSION,
      generatedAt,
      lessonCount: sortedLessons.length,
      shardCount,
      firstShard: shards[0]?.url || null,
      shards: shards.map(({ url, lessonCount }) => ({ url, lessonCount })),
    },
    shards,
  };
}

function shardUrl(basePath, number, hash) {
  const suffix = hash ? `-${hash}` : '';
  return `${basePath.replace(/\/$/, '')}/shard-${String(number).padStart(5, '0')}${suffix}.json`;
}
