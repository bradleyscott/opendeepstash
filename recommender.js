export const PROFILE_VERSION = 1;

export function emptyProfile() {
  return {
    version: PROFILE_VERSION,
    topics: {},
    formats: {},
    selectedTopics: [],
    exploration: 0.2,
    events: [],
  };
}

export function cleanProfile(value) {
  const profile = { ...emptyProfile(), ...(value || {}) };
  profile.topics = Object.fromEntries(
    Object.entries(profile.topics || {}).filter(([, score]) => Number.isFinite(score)),
  );
  profile.formats = Object.fromEntries(
    Object.entries(profile.formats || {}).filter(([, score]) => Number.isFinite(score)),
  );
  profile.selectedTopics = Array.isArray(profile.selectedTopics) ? profile.selectedTopics : [];
  profile.exploration = Math.min(0.4, Math.max(0, Number(profile.exploration) || 0));
  profile.events = Array.isArray(profile.events) ? profile.events.slice(-100) : [];
  return profile;
}

const signals = {
  like: { topic: 0.9, format: 0.35 },
  save: { topic: 1.2, format: 0.45 },
  dislike: { topic: -1.3, format: -0.25 },
  complete: { topic: 0.45, format: 0.2 },
  skip: { topic: -0.35, format: -0.08 },
  quiz_correct: { topic: 0.3, format: 0.1 },
  recall_self: { topic: 0.1, format: 0.04 },
};

export function applySignal(profile, lesson, type, details = {}) {
  const next = cleanProfile(profile);
  if (!signals[type] && type !== 'view') return next;

  let signal = signals[type] || { topic: 0, format: 0 };
  if (type === 'recall_self') {
    const weights = { again: -0.05, almost: 0.08, got_it: 0.15 };
    const topicWeight = weights[details.rating] ?? 0;
    signal = { topic: topicWeight, format: topicWeight / 3 };
  }
  for (const topic of lesson.topics) {
    next.topics[topic] = clamp((next.topics[topic] || 0) + signal.topic / lesson.topics.length, -4, 6);
  }
  next.formats[lesson.format] = clamp(
    (next.formats[lesson.format] || 0) + signal.format,
    -3,
    4,
  );

  if (type === 'view') {
    const expectedSeconds = Math.max(10, lesson.durationMinutes * 60);
    const dwellRatio = clamp((Number(details.seconds) || 0) / expectedSeconds, 0, 1);
    const weight = Math.max(-0.15, Math.min(0.25, dwellRatio - 0.2));
    for (const topic of lesson.topics) {
      next.topics[topic] = clamp((next.topics[topic] || 0) + weight / lesson.topics.length, -4, 6);
    }
  }

  next.events.push({
    lessonId: lesson.id,
    type,
    at: new Date().toISOString(),
    ...(details.rating ? { rating: details.rating } : {}),
  });
  next.events = next.events.slice(-100);
  return next;
}

export function scoreLesson(lesson, profile, recentTopics = []) {
  const current = cleanProfile(profile);
  const topicScore = average(lesson.topics.map((topic) => current.topics[topic] || 0));
  const selectedBoost = lesson.topics.some((topic) => current.selectedTopics.includes(topic)) ? 0.65 : 0;
  const formatScore = current.formats[lesson.format] || 0;
  const repeated = recentTopics.filter((topic) => lesson.topics.includes(topic)).length;
  const novelty = deterministicFraction(lesson.id);

  return (
    0.7 * Math.tanh(topicScore / 2) +
    selectedBoost +
    0.2 * Math.tanh(formatScore) +
    0.12 * (lesson.quality || 0.8) +
    current.exploration * novelty -
    0.32 * repeated
  );
}

export function rankLessons(lessons, profile) {
  const remaining = [...lessons];
  const ranked = [];
  const recentTopics = [];

  while (remaining.length) {
    remaining.sort(
      (a, b) => scoreLesson(b, profile, recentTopics) - scoreLesson(a, profile, recentTopics),
    );
    const [next] = remaining.splice(0, 1);
    ranked.push(next);
    recentTopics.unshift(...next.topics);
    recentTopics.length = Math.min(recentTopics.length, 4);
  }

  return ranked;
}

export function describeScore(lesson, profile) {
  const current = cleanProfile(profile);
  const reasons = [];
  if (lesson.topics.some((topic) => current.selectedTopics.includes(topic))) {
    reasons.push('It matches a topic you explicitly chose.');
  }
  const affinity = average(lesson.topics.map((topic) => current.topics[topic] || 0));
  if (affinity > 0.15) reasons.push('Your previous saves, completions, or “more” signals boosted this topic.');
  if (affinity < -0.15) reasons.push('It is being shown sparingly because you asked for less of this topic.');
  if ((current.formats[lesson.format] || 0) > 0.15) reasons.push(`You seem to respond well to ${lesson.format} lessons.`);
  if (!reasons.length) reasons.push('It adds variety while the feed learns what you find useful.');
  return reasons;
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function deterministicFraction(text) {
  let hash = 2166136261;
  for (const character of text) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}
