import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildCatalog } from './build.js';

export async function writeCatalog({ outputDir, lessons, shardSize = 20, generatedAt = new Date().toISOString() }) {
  const { index, shards } = buildCatalog({ lessons, shardSize, generatedAt });
  await mkdir(outputDir, { recursive: true });

  for (const shard of shards) {
    const { url, ...body } = shard;
    await writeJsonAtomic(join(outputDir, shardFilename(shard.index)), body);
  }
  await writeJsonAtomic(join(outputDir, 'index.json'), index);
  return index;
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
