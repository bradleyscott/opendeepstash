import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildClozeItem,
  buildImageAsset,
  buildWikipediaLesson,
  chunkParagraphs,
  discoverWikipediaCandidates,
  evaluateWikipediaQuality,
  ingestWikipedia,
  isAllowedImageLicense,
  parseWikipediaSections,
  splitSourceSentences,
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
  const image = {
    kind: 'image',
    url: 'https://thumb.wikimedia.org/test.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
    alt: 'A test diagram',
    credit: 'Example Author',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    transformations: ['Displayed as a remote thumbnail without modification'],
    reviewStatus: 'auto-published',
  };
  const secondImage = { ...image, url: 'https://thumb.wikimedia.org/test-2.jpg', alt: 'A second diagram' };
  const lesson = buildWikipediaLesson(
    page(),
    { topic: 'Psychology' },
    { label: 'Featured article', score: 0.98 },
    '2026-12-26T00:00:00.000Z',
    new Map([[0, image], [1, secondImage]]),
  );
  assert.equal(lesson.id, 'wikipedia-59160');
  assert.equal(lesson.pages[0].image.credit, 'Example Author');
  assert.equal(lesson.pages[0].image.license, 'CC BY-SA 4.0');
  assert.equal(lesson.pages[1].image.alt, 'A second diagram');
  assert.deepEqual(lesson.provenance.assets, [lesson.pages[0].image, lesson.pages[1].image]);
  assert.equal(lesson.contentVersion, '123456-v5');
  assert.equal(lesson.provenance.presentationVersion, 5);
  assert.equal(lesson.pages[0].kicker, 'Overview');
  assert.equal(lesson.source.revisionUrl, 'https://en.wikipedia.org/w/index.php?title=Confirmation%20bias&oldid=123456');
  assert.equal(lesson.provenance.qualityClass, 'Featured article');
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
  assert.equal(ideaCards[1].kicker, `Idea 2 of ${ideaCards.length}`);

  const recall = lesson.pages.at(-1).recall;
  assert.equal(lesson.pages.at(-1).title, 'Check yourself');
  assert.equal(recall.revealText, lesson.pages[0].lead);
  assert.ok(recall.items.length >= 1 && recall.items.length <= 2);
  assert.equal(recall.items[0].type, 'cloze');
  assert.equal(recall.items[0].answer, 'Confirmation bias');
  for (const item of recall.items) {
    if (item.type === 'cloze') {
      assert.ok(item.prompt.includes('_____'));
      assert.ok(item.prompt.includes(item.answer) === false);
    } else {
      assert.equal(item.type, 'choice');
      assert.ok(item.options.includes(item.answer));
      assert.equal(item.options[item.correct], item.answer);
    }
  }
  assert.ok(recall.items.some((item) => item.type === 'choice'));
});

test('splits sentences without breaking common abbreviations', () => {
  assert.deepEqual(
    splitSourceSentences(['In 1965, the M2 Browning was used by the U.S. Army. It was adopted by the U.S. Marine Corps.']),
    ['In 1965, the M2 Browning was used by the U.S. Army.', 'It was adopted by the U.S. Marine Corps.'],
  );
  assert.deepEqual(
    splitSourceSentences(['Dr. Smith met J. K. Rowling in the U.K. She went home.']),
    ['Dr. Smith met J. K. Rowling in the U.K.', 'She went home.'],
  );
  assert.deepEqual(
    splitSourceSentences(['The missile weighs about 10 kg. It is 1.2 m long.']),
    ['The missile weighs about 10 kg.', 'It is 1.2 m long.'],
  );
});

test('builds deterministic source cloze items', () => {
  assert.deepEqual(
    buildClozeItem('In 1965, the test ended.', { lessonTitle: '' }),
    { prompt: 'In _____, the test ended.', answer: '1965' },
  );
  assert.deepEqual(
    buildClozeItem('Confirmation bias is the tendency to favor existing beliefs.', { lessonTitle: 'Confirmation bias' }),
    { prompt: '_____ is the tendency to favor existing beliefs.', answer: 'Confirmation bias' },
  );
  assert.deepEqual(
    buildClozeItem('The missile weighs about 10 kg.'),
    { prompt: 'The missile weighs about _____.', answer: '10 kg' },
  );
});

test('accepts only reusable Commons image licenses and extracts credit metadata', () => {
  assert.equal(isAllowedImageLicense('CC BY-SA 4.0'), true);
  assert.equal(isAllowedImageLicense('CC BY 2.5', '', 'https://creativecommons.org/licenses/by/2.5'), true);
  assert.equal(isAllowedImageLicense('CC0'), true);
  assert.equal(isAllowedImageLicense('CC BY-NC-SA 4.0'), false);
  assert.equal(isAllowedImageLicense('CC BY-ND 4.0'), false);
  assert.equal(isAllowedImageLicense('Non-free fair use'), false);

  const asset = buildImageAsset({
    title: 'File:Test diagram.jpg',
    imageinfo: [{
      thumburl: 'https://thumb.wikimedia.org/test.jpg',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test_diagram.jpg',
      thumbwidth: 960,
      thumbheight: 540,
      extmetadata: {
        LicenseShortName: { value: 'CC BY 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0' },
        Artist: { value: '<a href="https://example.org">Jane Doe</a>' },
        ImageDescription: { value: '<p>A labelled test diagram.</p>' },
      },
    }],
  });
  assert.equal(asset.credit, 'Jane Doe');
  assert.equal(asset.alt, 'A labelled test diagram.');
  assert.equal(asset.licenseUrl, 'https://creativecommons.org/licenses/by/4.0');

  const rejected = buildImageAsset({
    title: 'File:Poster.jpg',
    imageinfo: [{
      thumburl: 'https://thumb.wikimedia.org/poster.jpg',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Poster.jpg',
      extmetadata: {
        LicenseShortName: { value: 'CC BY-NC 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-nc/4.0' },
        Artist: { value: 'Someone' },
      },
    }],
  });
  assert.equal(rejected, null);

  const publicDomainSvg = buildImageAsset({
    title: 'File:Old diagram.svg',
    missing: true,
    imageinfo: [{
      thumburl: 'https://thumb.wikimedia.org/old-diagram.png',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Old_diagram.svg',
      extmetadata: {
        LicenseShortName: { value: 'Public domain' },
        UsageTerms: { value: 'Public domain' },
        Artist: { value: 'Painter' },
      },
    }],
  });
  assert.equal(publicDomainSvg.license, 'Public domain');
  assert.equal(publicDomainSvg.licenseUrl, publicDomainSvg.pageUrl);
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
