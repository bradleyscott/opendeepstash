import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLessonAppropriateness, isLessonAppropriate } from '../content-policy.js';

function lesson({ title = 'A lesson', sourceId = 'wikipedia', pages = null, audience } = {}) {
  return {
    title,
    topics: ['General knowledge'],
    provenance: { sourceId, ...(audience ? { audience } : {}) },
    pages: pages || [{ title, lead: 'A general source sentence suitable for a lifelong learner.', text: [] }],
  };
}

test('filters sources targeted at children and young students', () => {
  const nasa = lesson({ title: 'What Is Gravity?', sourceId: 'nasa-space-place' });
  assert.equal(isLessonAppropriate(nasa), false);
  assert.match(evaluateLessonAppropriateness(nasa).reason, /children/);

  const usgs = lesson({ title: 'Water cycle', sourceId: 'usgs-water-science-school' });
  assert.equal(isLessonAppropriate(usgs), false);
  assert.match(evaluateLessonAppropriateness(usgs).reason, /young students/);

  const craft = lesson({ title: 'Make a Pinwheel Galaxy Pinwheel', sourceId: 'other' });
  assert.equal(isLessonAppropriate(craft), false);
});

test('filters mature-topic lessons, including when the term appears on a later card', () => {
  assert.equal(isLessonAppropriate(lesson({
    title: 'Persecution of homosexual men in Nazi Germany',
    pages: [{ title: 'Overview', lead: 'Before 1933, male homosexual acts were illegal in Germany.', text: [] }],
  })), false);
  assert.equal(isLessonAppropriate(lesson({
    title: 'Bæddel and bædling',
    pages: [{ title: 'Overview', lead: 'Old English terms referring to gender, sex, or sexuality outside the norm.', text: [] }],
  })), false);
  assert.equal(isLessonAppropriate(lesson({
    title: 'La Salute è in voi',
    pages: [{ title: 'Overview', lead: 'An early 1900s bomb-making handbook associated with anarchists.', text: [] }],
  })), false);
  assert.equal(isLessonAppropriate(lesson({
    title: 'A normal lesson',
    pages: [
      { title: 'Overview', lead: 'This card is completely suitable for a general audience.', text: [] },
      { title: 'Later card', lead: 'The next card describes a historical murder in detail.', text: [] },
    ],
  })), false);
});

test('keeps general-audience lessons and accepts declared general audience', () => {
  assert.equal(isLessonAppropriate(lesson({
    title: 'Immune system',
    pages: [{ title: 'Overview', lead: 'The immune system is a network of biological systems that protects an organism from diseases.', text: [] }],
  })), true);
  assert.equal(isLessonAppropriate(lesson({
    title: 'Water cycle',
    sourceId: 'niwa',
    audience: 'general',
    pages: [{ title: 'Overview', lead: 'Water moves through the landscape and between the ocean and atmosphere.', text: [] }],
  })), true);
});
