import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySignal,
  describeScore,
  emptyProfile,
  rankLessons,
  scoreLesson,
} from '../recommender.js';

const science = {
  id: 'science',
  title: 'Science',
  topics: ['science'],
  format: 'cards',
  durationMinutes: 2,
  quality: 0.9,
};
const history = {
  id: 'history',
  title: 'History',
  topics: ['history'],
  format: 'cards',
  durationMinutes: 2,
  quality: 0.9,
};

test('explicit positive signals increase topic affinity', () => {
  const profile = applySignal(emptyProfile(), science, 'save');
  assert.ok(scoreLesson(science, profile) > scoreLesson(science, emptyProfile()));
  assert.ok(profile.topics.science > 0);
});

test('negative signals lower topic affinity', () => {
  const profile = applySignal(emptyProfile(), science, 'dislike');
  assert.ok(scoreLesson(science, profile) < scoreLesson(science, emptyProfile()));
  assert.ok(profile.topics.science < 0);
});

test('dwell time is bounded and cannot be gamed by leaving a lesson open', () => {
  const short = applySignal(emptyProfile(), science, 'view', { seconds: 20 });
  const long = applySignal(emptyProfile(), science, 'view', { seconds: 999999 });
  assert.ok(Math.abs(scoreLesson(science, long) - scoreLesson(science, short)) < 0.15);
  assert.ok(long.topics.science <= 0.25);
});

test('selected topics affect ranking', () => {
  const profile = { ...emptyProfile(), selectedTopics: ['history'] };
  assert.deepEqual(rankLessons([science, history], profile)[0].id, 'history');
});

test('ranking penalizes immediate topic repetition', () => {
  const scienceTwo = { ...science, id: 'science-two' };
  const ranked = rankLessons([science, scienceTwo, history], emptyProfile());
  assert.equal(ranked[1].id, 'history');
});

test('self-recall is recorded as a modest confidence signal', () => {
  const profile = applySignal(emptyProfile(), science, 'recall_self', { rating: 'got_it' });
  assert.ok(profile.topics.science > 0);
  assert.ok(profile.topics.science < 0.2);
  assert.equal(profile.events.at(-1).rating, 'got_it');
});

test('recommendations have human-readable explanations', () => {
  const profile = applySignal(emptyProfile(), science, 'like');
  assert.ok(describeScore(science, profile).some((reason) => reason.includes('boosted')));
});
