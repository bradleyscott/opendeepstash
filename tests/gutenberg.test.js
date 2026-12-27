import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLesson } from '../catalog-schema.js';
import {
  buildGutenbergLesson,
  extractGutenbergBody,
  ingestGutenberg,
  parseFederalistEssays,
} from '../src/ingestion/gutenberg.js';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';

const fixture = `*** START OF THE PROJECT GUTENBERG EBOOK 1404 ***

THE FEDERALIST PAPERS

FEDERALIST No. 1

General Introduction

For the Independent Journal. Saturday, October 27, 1787

HAMILTON

To the People of the State of New York:

A long first paragraph explains why deliberation about government matters to the people of the state and why the subject deserves careful attention from every reader.

A second paragraph adds another substantial sentence so the extractor has enough source text for a concise second card from this essay.

PUBLIUS

FEDERALIST No. 2

Concerning Dangers from Foreign Force and Influence

For the Independent Journal. Wednesday, October 31, 1787

JAY

To the People of the State of New York:

Another opening paragraph describes how a united country can respond to external pressure and why coordination between the states deserves thoughtful examination.

A second paragraph in this essay provides additional source material for testing the incremental ingestion cursor across runs.

PUBLIUS

*** END OF THE PROJECT GUTENBERG EBOOK 1404 ***`;

const book = {
  id: '1404',
  title: 'The Federalist Papers',
  ebookUrl: 'https://www.gutenberg.org/ebooks/1404',
  textUrl: 'https://www.gutenberg.org/files/1404/1404-0.txt',
  topic: 'History and civics',
  essaysPerRun: 1,
};

test('parses Federalist essays and strips Project Gutenberg boilerplate', () => {
  const body = extractGutenbergBody(fixture, book);
  assert.ok(!body.includes('START OF THE PROJECT GUTENBERG'));
  assert.ok(!body.includes('END OF THE PROJECT GUTENBERG'));
  const essays = parseFederalistEssays(body);
  assert.equal(essays.length, 2);
  assert.equal(essays[0].number, 1);
  assert.equal(essays[0].author, 'Alexander Hamilton');
  assert.equal(essays[0].subtitle, 'General Introduction');
  assert.equal(essays[1].author, 'John Jay');
  assert.throws(() => extractGutenbergBody('no markers here', book), /start marker/);
});

test('builds a valid extractive Gutenberg lesson with mixed recall checks', () => {
  const essays = parseFederalistEssays(extractGutenbergBody(fixture, book));
  const lesson = buildGutenbergLesson(book, essays[0], '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.id, 'gutenberg-1404-1');
  assert.equal(lesson.licenseLane, 'main');
  assert.equal(lesson.provenance.sourceId, 'project-gutenberg');
  assert.match(lesson.source.label, /Alexander Hamilton/);
  assert.match(lesson.source.changes, /Not independently reviewed/);
  assert.ok(lesson.pages.length >= 3);
  assert.ok(lesson.pages.at(-1).recall.items.some((item) => item.type === 'cloze'));
  assert.deepEqual(validateLesson(lesson), []);
});

test('ingestGutenberg advances the maintained cursor across runs', async () => {
  const stateStore = new MemoryIngestionStateStore();
  const repository = {
    lessons: [],
    async readLessons() { return [...this.lessons]; },
    async publish({ lessons }) { this.lessons = [...lessons]; return { lessonCount: lessons.length }; },
  };
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => fixture,
  });
  const options = {
    stateStore,
    catalogRepository: repository,
    cacheDir: null,
    books: [book],
    fetchOptions: { fetchImpl, sleepImpl: async () => {} },
  };
  const first = await ingestGutenberg(options);
  assert.deepEqual(first.published.map((lesson) => lesson.id), ['gutenberg-1404-1']);
  assert.equal(await stateStore.get('gutenberg:v1:1404:next-essay'), 1);

  const second = await ingestGutenberg(options);
  assert.deepEqual(second.published.map((lesson) => lesson.id), ['gutenberg-1404-2']);
  assert.deepEqual(repository.lessons.map((lesson) => lesson.id).sort(), ['gutenberg-1404-1', 'gutenberg-1404-2']);
  assert.equal(await stateStore.get('gutenberg:v1:1404:next-essay'), 2);

  const third = await ingestGutenberg(options);
  assert.equal(third.published.length, 0);
  assert.match(third.skipped[0].reason, /All seeded essays processed/);
});
