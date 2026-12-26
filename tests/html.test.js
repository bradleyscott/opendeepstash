import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHtmlTitle,
  extractLinks,
  extractReadableContent,
  sliceHtml,
} from '../src/ingestion/html.js';

test('slices a readable region between markers', () => {
  const html = '<html><nav>menu</nav><main><h1>Hello</h1><p>Body</p></main><footer>end</footer></html>';
  const region = sliceHtml(html, /<main\b/i, /<\/main>/i);
  assert.equal(region, '<main><h1>Hello</h1><p>Body</p>');
});

test('extracts titles, headings, paragraphs, leaf divs, and list items while skipping chrome', () => {
  const html = `
    <html><body>
      <nav>Navigation only</nav>
      <main>
        <h1>Page <em>Title</em></h1>
        <div class="caption">A caption to skip</div>
        <div class="lead">A <strong>leaf</strong> div with enough text to become a paragraph.</div>
        <h2>First section</h2>
        <p>First paragraph with a <a href="/source">source link</a> and plenty of useful words.</p>
        <p><a href="/a">Link one</a> <a href="/b">link two</a> <a href="/c">link three</a></p>
        <figure><figcaption>Figure caption should be skipped</figcaption></figure>
        <ul><li>List item with enough text to be included as a paragraph.</li></ul>
      </main>
      <footer>Footer text should never appear</footer>
    </body></html>`;
  assert.equal(extractHtmlTitle(html), 'Page Title');
  const blocks = extractReadableContent(html, { skipClassPatterns: [/caption/i] });
  assert.deepEqual(blocks.map((block) => [block.type, block.text]), [
    ['heading', 'Page Title'],
    ['paragraph', 'A leaf div with enough text to become a paragraph.'],
    ['heading', 'First section'],
    ['paragraph', 'First paragraph with a source link and plenty of useful words.'],
    ['paragraph', 'List item with enough text to be included as a paragraph.'],
  ]);
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[2].level, 2);
});

test('extracts resolved links and ignores fragments and mailto links', () => {
  const links = extractLinks(`
    <a href="/next?x=1&amp;y=2">Next</a>
    <a href="https://example.org/page#part">External</a>
    <a href="#section">Jump</a>
    <a href="mailto:test@example.org">Mail</a>
    <a href="javascript:void(0)">Script</a>`, 'https://example.org/start/');
  assert.deepEqual(links, [
    { url: 'https://example.org/next?x=1&y=2', text: 'Next' },
    { url: 'https://example.org/page', text: 'External' },
  ]);
});
