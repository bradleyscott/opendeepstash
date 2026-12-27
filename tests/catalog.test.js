import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertValidLessons, validateLesson } from '../catalog-schema.js';
import { retireLessonsFromSources } from '../src/catalog/retire.js';
import { writeCatalog } from '../src/catalog/store.js';

function lesson(id = 'wikipedia-123') {
  return {
    schemaVersion: 1,
    id,
    contentVersion: 'revision-1',
    title: 'A source lesson',
    topics: ['Physics'],
    format: 'cards',
    licenseLane: 'main',
    durationMinutes: 2,
    quality: 0.9,
    source: {
      label: 'Trusted source — A source lesson',
      url: 'https://example.com/lesson',
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes: 'Automatically segmented; not independently reviewed.',
    },
    provenance: {
      sourceId: 'example',
      sourceItemId: '123',
      sourceRevision: 'revision-1',
      retrievedAt: '2026-12-26T00:00:00.000Z',
      reviewStatus: 'auto-published',
      autoAdapted: true,
      transformations: ['section segmentation'],
    },
    pages: [{ kicker: 'Introduction', title: 'A lesson', text: ['Exact source text.'] }],
  };
}

test('validates a complete source lesson', () => {
  assert.deepEqual(validateLesson(lesson()), []);
});

test('rejects missing provenance and insecure source URLs', () => {
  const invalid = lesson();
  invalid.source.url = 'http://example.com/lesson';
  delete invalid.provenance.sourceRevision;
  const errors = validateLesson(invalid);
  assert.ok(errors.some((error) => error.includes('source.url must use HTTPS')));
  assert.ok(errors.some((error) => error.includes('provenance.sourceRevision')));
});

test('rejects pages without content', () => {
  const invalid = lesson();
  invalid.pages = [{ kicker: 'Empty page' }];
  assert.ok(validateLesson(invalid).some((error) => error.includes('must contain lesson content')));
});

test('rejects duplicate lesson ids', () => {
  assert.throws(() => assertValidLessons([lesson(), lesson()]), /Duplicate lesson id/);
});

test('retires lessons from disabled sources without touching other lessons', async () => {
  const retired = lesson('stats-nz-1');
  retired.provenance.sourceId = 'stats-nz';
  const kept = lesson('wikipedia-1');
  const writes = [];
  const repository = {
    lessons: [retired, kept],
    async readLessons() { return [...this.lessons]; },
    async publish({ lessons }) { writes.push(lessons); this.lessons = [...lessons]; return { lessonCount: lessons.length }; },
  };
  const first = await retireLessonsFromSources({ catalogRepository: repository, sourceIds: ['stats-nz'] });
  assert.equal(first.removed, 1);
  assert.deepEqual(repository.lessons.map((item) => item.id), ['wikipedia-1']);
  assert.equal(writes.length, 1);

  const second = await retireLessonsFromSources({ catalogRepository: repository, sourceIds: ['stats-nz'] });
  assert.equal(second.removed, 0);
  assert.equal(second.index, null);
  assert.equal(writes.length, 1);
});

test('writes deterministic paginated catalog shards', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'openlearn-catalog-'));
  try {
    const lessons = [lesson('source-c'), lesson('source-a'), lesson('source-b')];
    const index = await writeCatalog({ outputDir, lessons, shardSize: 2, generatedAt: '2026-12-26T00:00:00.000Z' });
    assert.equal(index.lessonCount, 3);
    assert.equal(index.shardCount, 2);
    assert.equal(index.firstShard, '/catalog/shard-00001.json');

    const first = JSON.parse(await readFile(join(outputDir, 'shard-00001.json'), 'utf8'));
    const second = JSON.parse(await readFile(join(outputDir, 'shard-00002.json'), 'utf8'));
    assert.deepEqual(first.lessons.map((item) => item.id), ['source-a', 'source-b']);
    assert.deepEqual(second.lessons.map((item) => item.id), ['source-c']);
    assert.equal(first.nextShard, '/catalog/shard-00002.json');
    assert.equal(second.nextShard, null);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
