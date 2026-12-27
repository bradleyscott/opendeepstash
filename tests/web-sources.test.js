import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryIngestionStateStore } from '../src/state/memory-store.js';
import { buildCardsFromBlocks, buildWebLesson, ingestWebSources, isAllowedUrl } from '../src/ingestion/web-sources.js';

const testSource = {
  id: 'test-source',
  name: 'Test Source',
  sourceLabel: 'Test Source',
  topic: 'Science',
  license: 'Public domain (test)',
  licenseUrl: 'https://example.gov/license',
  termsUrl: 'https://example.gov/terms',
  lessonLicense: 'PD-USGov',
  quality: 0.9,
  maxPerRun: 1,
  changes: 'Automatically reduced; not independently reviewed.',
  seeds: ['https://example.gov/a'],
  discoveryIndexes: [],
  discovery: {
    allowedHosts: ['example.gov'],
    allowedPaths: [/^\/[a-z-]+$/],
    excludedPaths: [/^\/private/],
  },
  extract: {
    start: /<main\b/i,
    end: /<\/main>/i,
    skipClassPatterns: [/caption/i],
    ignorePatterns: [],
  },
};

function pageHtml(title, body, extraHead = '') {
  return `<html><head>${extraHead}</head><body><nav>Navigation</nav><main><h1>${title}</h1>${body}</main><footer>Footer</footer></body></html>`;
}

const pageA = pageHtml('Water arrives', `
  <p>Water moves through <a href="/b">the linked page</a> and through many parts of the landscape every day.</p>
  <p>People use water for drinking, growing food, and making products in factories around the world.</p>
  <h2>Where does it go?</h2>
  <p>Water flows downhill into streams and rivers, and eventually reaches lakes or the ocean.</p>
  <p>Some water soaks into the ground and stays there for a very long time.</p>`);

const pageB = pageHtml('Water is stored', `
  <p>Groundwater fills the spaces between rocks and soil below the surface of the land.</p>
  <p>Wells can bring groundwater to the surface for farms, homes, and businesses.</p>
  <h2>Why does it matter?</h2>
  <p>Communities depend on stored water during dry seasons when rain is scarce.</p>`);

function fakeFetch(pages) {
  return async (input) => {
    const url = String(input);
    if (!pages.has(url)) return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => pages.get(url) };
  };
}

test('buildWebLesson produces concise source cards and mixed recall checks', () => {
  const lesson = buildWebLesson(testSource, 'https://example.gov/a', pageA, '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.id, 'test-source-a');
  assert.equal(lesson.title, 'Water arrives');
  assert.equal(lesson.source.label, 'Test Source — Water arrives');
  assert.equal(lesson.provenance.sourceId, 'test-source');
  assert.equal(lesson.provenance.sourceUrl, 'https://example.gov/a');
  assert.ok(lesson.pages.length >= 3);
  const ideas = lesson.pages.filter((page) => !page.recall);
  assert.ok(ideas.length <= 4);
  assert.equal(ideas[0].kicker, 'Overview');
  assert.ok(ideas.every((page) => page.lead.length <= 321));
  for (const page of ideas) {
    assert.ok(page.text.length <= 1);
    assert.ok(page.text.every((sentence) => sentence.length <= 190));
  }
  const recall = lesson.pages.at(-1);
  assert.equal(recall.title, 'Check yourself');
  assert.ok(recall.recall.items.some((item) => item.type === 'cloze'));
  assert.ok(recall.recall.items.some((item) => item.type === 'choice'));
  for (const item of recall.recall.items) {
    if (item.type === 'choice') {
      assert.ok(item.options.includes(item.answer));
      assert.equal(item.options[item.correct], item.answer);
    }
  }
});

test('buildCardsFromBlocks removes duplicate sentences and keeps headings as card titles', () => {
  const repeated = 'This exact source sentence should only be used once in the final lesson cards.';
  const blocks = [
    { type: 'heading', level: 1, text: 'Page title' },
    { type: 'paragraph', text: `${repeated} The first paragraph adds another full sentence with useful information.` },
    { type: 'heading', level: 2, text: 'First heading' },
    { type: 'paragraph', text: `${repeated} A new sentence in the first headed section explains more about the topic.` },
    { type: 'heading', level: 2, text: 'This is a deck sentence written as a heading. It belongs in the body text instead.' },
    { type: 'paragraph', text: 'Another distinct sentence provides enough content for the next card in the lesson.' },
    { type: 'heading', level: 2, text: 'Second heading' },
    { type: 'paragraph', text: 'A final source sentence gives the last card something concrete to explain.' },
  ];
  const pages = buildCardsFromBlocks(blocks, 'Page title');
  assert.equal(pages[0].title, 'Page title');
  assert.ok(pages.some((page) => page.title === 'First heading'));
  assert.ok(pages.some((page) => page.title === 'Second heading'));
  assert.ok(!pages.some((page) => page.title?.startsWith('This is a deck sentence')));
  const leads = pages.map((page) => page.lead);
  assert.equal(leads.filter((lead) => lead.includes('This exact source sentence')).length, 1);
});

test('extracts DOC custom elements and preserves the noncommercial lane', () => {
  const docSource = {
    ...testSource,
    id: 'doc-test',
    lane: 'noncommercial',
    sourceLabel: 'DOC test',
    lessonLicense: 'CC-BY-4.0',
    extractor: 'doc-nz',
  };
  const html = `<html><head><title>Kiwi: New Zealand birds</title>
    <meta name="Title" content="Kiwi"></head><body><main>
    <doc-introduction-text>The kiwi is a unique and curious bird that cannot fly and has loose, hair-like feathers and strong legs.</doc-introduction-text>
    <doc-resizable-product-card title="Brown kiwi"><template #description>Brown kiwi live in the North Island and have several distinct forms that scientists continue to study.</template></doc-resizable-product-card>
    <doc-resizable-product-card title="Great spotted kiwi"><template #description>This is the largest kiwi species and lives in the South Island among steep and remote habitats.</template></doc-resizable-product-card>
    </main></body></html>`;
  const lesson = buildWebLesson(docSource, 'https://example.govt.nz/kiwi', html, '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.licenseLane, 'noncommercial');
  assert.equal(lesson.title, 'Kiwi');
  const titles = lesson.pages.map((page) => page.title);
  assert.ok(titles.includes('Brown kiwi'));
  assert.ok(titles.includes('Great spotted kiwi'));
});

test('isAllowedUrl enforces host, path, and exclusion rules', () => {
  assert.equal(isAllowedUrl(testSource, 'https://example.gov/water'), true);
  assert.equal(isAllowedUrl(testSource, 'https://example.gov/private/water'), false);
  assert.equal(isAllowedUrl(testSource, 'https://other.gov/water'), false);
  assert.equal(isAllowedUrl(testSource, 'https://example.gov/water/deep'), false);
});

test('ingestWebSources advances through seeds and discovered links across runs', async () => {
  const stateStore = new MemoryIngestionStateStore();
  const repository = {
    lessons: [],
    async readLessons() { return [...this.lessons]; },
    async publish({ lessons }) { this.lessons = [...lessons]; return { lessonCount: lessons.length }; },
  };
  const options = {
    stateStore,
    catalogRepository: repository,
    cacheDir: null,
    sources: [testSource],
    fetchOptions: { fetchImpl: fakeFetch(new Map([
      ['https://example.gov/a', pageA],
      ['https://example.gov/b', pageB],
    ])), sleepImpl: async () => {} },
  };

  const first = await ingestWebSources(options);
  assert.deepEqual(first.published.map((lesson) => lesson.title), ['Water arrives']);
  assert.equal(first.mergedCount, 1);
  assert.deepEqual(await stateStore.get('web:v1:test-source:queue'), ['https://example.gov/b']);

  const second = await ingestWebSources(options);
  assert.deepEqual(second.published.map((lesson) => lesson.title), ['Water is stored']);
  assert.deepEqual(repository.lessons.map((lesson) => lesson.title).sort(), ['Water arrives', 'Water is stored']);
});
