import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertValidLessons, CATALOG_VERSION } from './schema.js';

export async function writeCatalog({ outputDir, lessons, shardSize = 20, generatedAt = new Date().toISOString() }) {
  assertValidLessons(lessons);
  if (!Number.isInteger(shardSize) || shardSize < 1) throw new Error('shardSize must be a positive integer');

  const sortedLessons = [...lessons].sort((a, b) => a.id.localeCompare(b.id));
  const shardCount = Math.ceil(sortedLessons.length / shardSize);
  const shards = [];

  await mkdir(outputDir, { recursive: true });

  for (let index = 0; index < shardCount; index += 1) {
    const number = index + 1;
    const shardLessons = sortedLessons.slice(index * shardSize, (index + 1) * shardSize);
    const url = `/catalog/${shardFilename(number)}`;
    const shard = {
      version: CATALOG_VERSION,
      index: number,
      lessonCount: shardLessons.length,
      nextShard: number < shardCount ? `/catalog/${shardFilename(number + 1)}` : null,
      lessons: shardLessons,
    };
    await writeJsonAtomic(join(outputDir, shardFilename(number)), shard);
    shards.push({ url, lessonCount: shardLessons.length });
  }

  const catalogIndex = {
    version: CATALOG_VERSION,
    generatedAt,
    lessonCount: sortedLessons.length,
    shardCount,
    firstShard: shardCount ? shards[0].url : null,
    shards,
  };
  await writeJsonAtomic(join(outputDir, 'index.json'), catalogIndex);
  return catalogIndex;
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function shardFilename(number) {
  return `shard-${String(number).padStart(5, '0')}.json`;
}

async function writeJsonAtomic(path, value) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temporary, path);
}
