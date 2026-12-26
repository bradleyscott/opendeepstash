import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWikipediaLesson,
  chunkParagraphs,
  evaluateWikipediaQuality,
  parseWikipediaSections,
} from '../src/ingestion/wikipedia.js';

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

test('builds an extractive lesson with revision, attribution, and recall provenance', () => {
  const lesson = buildWikipediaLesson(page(), { topic: 'Psychology' }, { label: 'Featured article', score: 0.98 }, '2026-12-26T00:00:00.000Z');
  assert.equal(lesson.id, 'wikipedia-59160');
  assert.equal(lesson.contentVersion, '123456');
  assert.equal(lesson.source.revisionUrl, 'https://en.wikipedia.org/w/index.php?title=Confirmation%20bias&oldid=123456');
  assert.equal(lesson.provenance.qualityClass, 'Featured article');
  assert.equal(lesson.pages.at(-1).recall.revealText, extract.split('\n\n')[0]);
  assert.ok(!lesson.pages.some((page) => page.title === 'References'));
  assert.ok(lesson.source.changes.includes('Not independently reviewed'));
});

test('pagination preserves all wording when chunks are rejoined', () => {
  const paragraphs = ['First paragraph.', 'Second paragraph.', 'A very long paragraph that should be split. '.repeat(100)];
  const chunks = chunkParagraphs(paragraphs, 100);
  assert.ok(chunks.length > 2);
  assert.equal(chunks.flat().join(' '), paragraphs.join(' ').replace(/\s+/g, ' ').trim());
});
