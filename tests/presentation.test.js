import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNumberHook,
  findSalientNumber,
  isQuestionCard,
  suggestRelatedLessons,
} from '../presentation.js';

test('detects question-title cards', () => {
  assert.equal(isQuestionCard({ title: 'What causes the seasons?', lead: 'Earth tilts.' }), true);
  assert.equal(isQuestionCard({ title: 'Overview', lead: 'Earth tilts.' }), false);
  assert.equal(isQuestionCard({ title: 'What is it?', recall: { prompt: 'x' } }), false);
  assert.equal(isQuestionCard({ title: 'What else does gravity do?', lead: 'Why do things fall down?' }), false);
});

test('finds salient numbers and units deterministically', () => {
  assert.deepEqual(findSalientNumber('Oceans store 96% of all water on Earth.'), {
    index: 13, raw: '96%', number: '96', unit: '%', value: 96, type: 'percent', score: 6,
  });
  const large = findSalientNumber('The distance is 91,400,000 miles from the Sun.');
  assert.equal(large.type, 'large');
  assert.equal(large.number, '91,400,000');
  assert.equal(large.unit, 'miles');
  assert.equal(findSalientNumber('In 1884 a filter was invented.').type, 'year');
  assert.equal(findSalientNumber('M249 Squad Automatic Weapon'), null);
  assert.equal(findSalientNumber('There are 2 things.'), null);
  assert.equal(findSalientNumber('September 17, 2026 Groundwater Basics'), null);
});

test('builds a guess hook when another same-type number exists', () => {
  const lesson = {
    pages: [
      { title: 'A', lead: 'Oceans store 96% of all water on Earth.' },
      { title: 'B', lead: 'Another source says 65% of estuaries are degraded.' },
    ],
  };
  const hook = buildNumberHook(lesson.pages[0], lesson, 1);
  assert.equal(hook.kind, 'guess');
  assert.equal(hook.maskedLead, 'Oceans store ? of all water on Earth.');
  assert.deepEqual([...hook.options].sort(), ['65%', '96%']);
  assert.equal(hook.options[hook.correctIndex], '96%');
  assert.equal(buildNumberHook(lesson.pages[0], lesson, 0).kind, 'stat');
});

test('falls back to a big-number stat when no same-type distractor exists', () => {
  const lesson = { pages: [{ title: 'A', lead: 'Oceans store 96% of all water on Earth.' }] };
  const hook = buildNumberHook(lesson.pages[0], lesson, 0);
  assert.equal(hook.kind, 'stat');
  assert.equal(hook.number.raw, '96%');
  assert.equal(buildNumberHook({ title: 'What is gravity?', lead: 'Gravity pulls 20 kg objects.' }, lesson, 0), null);
});

test('suggests related lessons by topic and title words, preferring another source', () => {
  const current = {
    id: 'nasa-water',
    title: 'How Much Water Is on Earth?',
    topics: ['Space and Earth science'],
    provenance: { sourceId: 'nasa-space-place' },
  };
  const lessons = [
    current,
    { id: 'usgs-water-cycle', title: 'Water cycle', topics: ['Earth science'], provenance: { sourceId: 'usgs-water-science-school' } },
    { id: 'noaa-acid', title: 'What is Ocean Acidification?', topics: ['Ocean and environment'], provenance: { sourceId: 'noaa-ocean-service' } },
    { id: 'nasa-gravity', title: 'What Is Gravity?', topics: ['Space and Earth science'], provenance: { sourceId: 'nasa-space-place' } },
  ];
  const related = suggestRelatedLessons(current, lessons, 2);
  assert.deepEqual(related.map((lesson) => lesson.id), ['nasa-gravity', 'usgs-water-cycle']);
});
