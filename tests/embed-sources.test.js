import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLesson } from '../catalog-schema.js';
import {
  buildPhetLesson,
  buildTepapaLesson,
  buildYouTubeLesson,
  ingestYouTube,
} from '../src/ingestion/embed-sources.js';

const phetHtml = `<html><head>
  <title>Wave Interference | Interference • Double Slit • Diffraction | PhET Simulations</title>
  <meta data-rh="true" name="description" content="Make waves with a dripping faucet or laser! Add a second source to create an interference pattern and explore diffraction."/>
</head><body></body></html>`;

test('builds a valid official PhET embed lesson without rehosting the simulation', () => {
  const lesson = buildPhetLesson({
    slug: 'wave-interference',
    title: 'Wave Interference',
    topic: 'Physics',
    pageUrl: 'https://phet.colorado.edu/en/simulations/wave-interference',
    embedUrl: 'https://phet.colorado.edu/sims/html/wave-interference/latest/wave-interference_all.html?locale=en',
  }, phetHtml, '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.id, 'phet-wave-interference');
  assert.equal(lesson.licenseLane, 'embed');
  assert.equal(lesson.pages[0].embed.url, 'https://phet.colorado.edu/sims/html/wave-interference/latest/wave-interference_all.html?locale=en');
  assert.match(lesson.source.changes, /no rehosting or modification/i);
  assert.deepEqual(validateLesson(lesson), []);
});

test('catalog schema rejects embeds outside the official allowlisted hosts', () => {
  const lesson = buildYouTubeLesson({
    channel: '@NASA',
    channelTitle: 'NASA',
    videoId: 'abc123',
    title: 'A test video',
    description: 'A short description from the official video metadata.',
    publishedAt: '2026-12-20T00:00:00.000Z',
    topic: 'Space and Earth science',
    retrievedAt: '2026-12-27T00:00:00.000Z',
  });
  assert.equal(lesson.licenseLane, 'embed');
  assert.equal(lesson.pages[0].embed.url, 'https://www.youtube-nocookie.com/embed/abc123');
  assert.deepEqual(validateLesson(lesson), []);

  const bad = structuredClone(lesson);
  bad.pages[0].embed.url = 'https://example.org/embed/abc123';
  assert.ok(validateLesson(bad).some((error) => error.includes('allowlisted provider')));
});

test('builds a Te Papa metadata-only card lesson without images', () => {
  const lesson = buildTepapaLesson({
    id: 'GH001234',
    title: 'Kiwi',
    description: 'A preserved kiwi specimen from Aotearoa New Zealand used for teaching about native birds.',
    maker: 'Unknown preparator',
  }, 'kiwi', '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.id, 'tepapa-gh001234');
  assert.equal(lesson.licenseLane, 'embed');
  assert.equal(lesson.pages.some((page) => page.image), false);
  assert.match(lesson.source.changes, /no collection images/i);
  assert.deepEqual(validateLesson(lesson), []);
});

test('YouTube ingestion fails closed without an API key', async () => {
  const result = await ingestYouTube({ apiKey: '', catalogRepository: { readLessons: async () => [] } });
  assert.deepEqual(result.published, []);
  assert.match(result.skipped[0].reason, /YOUTUBE_API_KEY is not set/);
});
