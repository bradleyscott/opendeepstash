import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildWikipediaLesson,
  chunkParagraphs,
  discoverWikipediaCandidates,
  evaluateWikipediaQuality,
  ingestWikipedia,
  parseWikipediaSections,
} from '../src/ingestion/wikipedia.js';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';

const extract = `Confirmation bias is the tendency to favor information that confirms existing beliefs. This paragraph is long enough to be selected as a substantive introduction for testing purposes and remains unchanged.\n\n== Definition ==\nPeople tend to search for evidence that supports what they already believe. This paragraph is also long enough to be selected as a useful source section for the lesson.\n\nA second paragraph explains the same idea using a concrete example from an experiment.\n\n== References ==\nThis section must not become a lesson page because it is only a bibliography.\n`;

function page(categories = [{ title: 'Category:Featured articles' }]) {
  return {
    pageid: 59160,
    title: 'Confirmation bias',
    fullurl: 'https://en.wikipedia.org/wiki/Confirmation_bias',
    extract,
    revisions: [{ revid: 123456, timestamp: '2026-12-20T00:00:00Z' }],
    categories,
  };
}

test('parses the overview and wiki section headings', () => {
  const sections = parseWikipediaSections(extract);
  assert.deepEqual(sections.map((section) => section.title), ['Overview', 'Definition', 'References']);
  assert.ok(sections[0].paragraphs[0].startsWith('Confirmation bias'));
});

test('quality gates accept Featured articles and reject maintenance-tagged content', () => {
  assert.equal(evaluateWikipediaQuality(page()).label, 'Featured article');
  assert.match(
    evaluateWikipediaQuality(page([{ title: 'Category:Featured articles' }, { title: 'Category:Articles with unsourced statements' }])).skipReason,
    /Maintenance tags/,
  );
  assert.match(evaluateWikipediaQuality(page([])).skipReason, /Not a Featured or Good article/);
});

test('builds an extractive lesson with concise one-idea cards and provenance', () => {
  const lesson = buildWikipediaLesson(page(), { topic: 'Psychology' }, { label: 'Featured article', score: 0.98 }, '2026-12-26T00:00:00.000Z');
  assert.equal(lesson.id, 'wikipedia-59160');
  assert.equal(lesson.contentVersion, '123456-v2');
  assert.equal(lesson.provenance.presentationVersion, 2);
  assert.equal(lesson.source.revisionUrl, 'https://en.wikipedia.org/w/index.php?title=Confirmation%20bias&oldid=123456');
  assert.equal(lesson.provenance.qualityClass, 'Featured article');
  assert.equal(lesson.pages.at(-1).recall.revealText, lesson.pages[0].lead);
  assert.ok(!lesson.pages.some((page) => page.title === 'References'));
  assert.ok(lesson.source.changes.includes('Not independently reviewed'));

  const ideaCards = lesson.pages.slice(0, -1);
  assert.ok(ideaCards.length <= 4);
  for (const card of ideaCards) {
    assert.ok(card.lead.length <= 321);
    assert.ok(card.text.length <= 1);
    assert.ok(card.text.every((sentence) => sentence.length <= 190));
    assert.ok(card.lead.length + card.text.join(' ').length <= 520);
  }
});

test('pagination preserves all wording when chunks are rejoined', () => {
  const paragraphs = ['First paragraph.', 'Second paragraph.', 'A very long paragraph that should be split. '.repeat(100)];
  const chunks = chunkParagraphs(paragraphs, 100);
  assert.ok(chunks.length > 2);
  assert.equal(chunks.flat().join(' '), paragraphs.join(' ').replace(/\s+/g, ' ').trim());
});

function fakePage(pageid, title, revision) {
  return {
    pageid,
    title,
    fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    extract: `${title} is a featured topic with enough words to make a substantive introductory paragraph for an automated lesson. It remains unchanged in this fixture.\n\n== Details ==\n${title} has a detailed section with enough content to be selected as a lesson page by the deterministic adapter. This text is preserved without rewriting.\n\nAnother paragraph provides additional explanation for the reader and satisfies the section length threshold.`,
    revisions: [{ revid: revision, timestamp: '2026-12-20T00:00:00Z' }],
    categories: [{ title: 'Category:Featured articles' }],
  };
}

function jsonResponse(data) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => data,
  };
}

function incrementalFetch() {
  const pages = new Map([
    ['Alpha', fakePage(1, 'Alpha', 101)],
    ['Beta', fakePage(2, 'Beta', 102)],
    ['Gamma', fakePage(3, 'Gamma', 103)],
  ]);
  return async (input) => {
    const url = new URL(String(input));
    if (url.searchParams.get('list') === 'categorymembers') {
      if (url.searchParams.get('cmcontinue')) {
        return jsonResponse({ query: { categorymembers: [{ pageid: 3, ns: 0, title: 'Gamma' }] } });
      }
      return jsonResponse({
        query: { categorymembers: [{ pageid: 1, ns: 0, title: 'Alpha' }, { pageid: 2, ns: 0, title: 'Beta' }] },
        continue: { cmcontinue: 'page-2' },
      });
    }
    const title = url.searchParams.get('titles');
    return jsonResponse({ query: { pages: [pages.get(title)] } });
  };
}

test('discovers category members and persists the cursor', async () => {
  const stateStore = new MemoryIngestionStateStore();
  const fetchOptions = { fetchImpl: incrementalFetch(), sleepImpl: async () => {}, cacheDir: null };
  const first = await discoverWikipediaCandidates({ category: 'Category:Featured articles', stateStore, fetchOptions });
  assert.deepEqual(first.map((item) => item.title), ['Alpha', 'Beta']);
  const second = await discoverWikipediaCandidates({ category: 'Category:Featured articles', stateStore, fetchOptions });
  assert.deepEqual(second.map((item) => item.title), ['Gamma']);
  assert.deepEqual(await discoverWikipediaCandidates({ category: 'Category:Featured articles', stateStore, fetchOptions }), []);
});

test('ingests only new lessons on successive runs and merges the catalog', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'openlearn-wiki-'));
  const manifestPath = join(directory, 'sources.json');
  await writeFile(manifestPath, JSON.stringify({
    sources: [{
      id: 'wikipedia',
      seeds: [],
      discovery: [{ category: 'Category:Featured articles', topic: 'General knowledge' }],
    }],
  }));
  const stateStore = new MemoryIngestionStateStore();
  const lessons = [];
  const catalogRepository = {
    readLessons: async () => lessons,
    publish: async ({ lessons: next }) => {
      lessons.splice(0, lessons.length, ...next);
      return { lessonCount: lessons.length };
    },
  };
  const options = {
    manifestPath,
    cacheDir: null,
    maxCandidates: 2,
    stateStore,
    catalogRepository,
    fetchOptions: { fetchImpl: incrementalFetch(), sleepImpl: async () => {} },
  };
  try {
    const first = await ingestWikipedia(options);
    assert.deepEqual(first.published.map((lesson) => lesson.title), ['Alpha', 'Beta']);
    assert.equal(first.mergedCount, 2);

    const second = await ingestWikipedia({ ...options, maxCandidates: 5 });
    assert.deepEqual(second.published.map((lesson) => lesson.title), ['Gamma']);
    assert.deepEqual(lessons.map((lesson) => lesson.title).sort(), ['Alpha', 'Beta', 'Gamma']);

    const third = await ingestWikipedia({ ...options, maxCandidates: 5 });
    assert.deepEqual(third.published, []);
    assert.equal(third.mergedCount, 3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
