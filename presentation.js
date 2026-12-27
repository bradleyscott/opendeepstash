const NUMBER_PATTERN = /\$?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:%|percent|million|billion|trillion|thousand|km|kg|mg|cm|mm|miles?|mi|ft|years?|days?|hours?|seconds?))?/gi;
const DATE_PREFIX = /(?:(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)\.?\s+\d{1,2},?\s+|\d{1,2}\s+(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec)\.?\s+)$/i;
const RELATED_STOPWORDS = new Set([
  'what', 'when', 'where', 'which', 'while', 'with', 'from', 'that', 'this', 'these', 'those',
  'have', 'has', 'into', 'onto', 'about', 'does', 'your', 'their', 'there', 'they', 'will',
  'would', 'could', 'should', 'more', 'most', 'than', 'then', 'also', 'just', 'some', 'many',
  'much', 'very', 'like', 'over', 'under', 'between', 'during', 'after', 'before',
]);

export function isQuestionCard(page) {
  if (!page?.lead || page.recall || page.quiz) return false;
  if (typeof page.title !== 'string' || !page.title.trim().endsWith('?')) return false;
  if (String(page.lead).trim().endsWith('?')) return false;
  return true;
}

export function findSalientNumber(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const candidates = [];
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    const index = match.index ?? 0;
    if (index > 0 && /[A-Za-z]/.test(text[index - 1])) continue;
    const raw = match[0].trim();
    if (!raw) continue;
    const numericMatch = /^\$?\d+(?:,\d{3})*(?:\.\d+)?/.exec(raw);
    if (!numericMatch) continue;
    const number = numericMatch[0];
    const unit = raw.slice(number.length).trim();
    const normalized = number.replace(/^\$/, '').replace(/,/g, '');
    const value = Number(normalized);
    if (!Number.isFinite(value)) continue;

    let type = 'plain';
    let score = 1;
    if (/%|percent/i.test(unit)) {
      type = 'percent';
      score = 6;
    } else if (number.startsWith('$') || /million|billion|trillion|thousand/i.test(unit) || /,/.test(number) || Math.abs(value) >= 10000) {
      type = 'large';
      score = 5;
    } else if (unit) {
      type = 'measure';
      score = 4;
    } else if (/^(?:1\d{3}|20\d{2})$/.test(normalized)) {
      const datePrefix = text.slice(Math.max(0, index - 26), index);
      if (DATE_PREFIX.test(datePrefix)) continue;
      type = 'year';
      score = 3;
    } else if (normalized.includes('.')) {
      type = 'decimal';
      score = 2;
    } else if (normalized.length >= 2) {
      type = 'plain';
      score = 2;
    }
    if (score < 3) continue;
    candidates.push({ index, raw, number, unit, value, type, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return candidates[0];
}

export function buildNumberHook(page, lesson, pageIndex = 0) {
  if (!page?.lead || page.image || isQuestionCard(page) || page.recall || page.quiz) return null;
  const number = findSalientNumber(page.lead);
  if (!number) return null;

  const otherNumbers = [];
  for (const other of lesson?.pages || []) {
    if (other === page || other.recall) continue;
    for (const sentence of [other.lead, ...(other.text || [])]) {
      const found = findSalientNumber(sentence);
      if (found && found.type === number.type && found.raw !== number.raw) {
        otherNumbers.push(found);
      }
    }
  }
  const uniqueOthers = [...new Map(otherNumbers.map((item) => [`${item.type}:${item.raw}`, item])).values()];

  if (uniqueOthers.length && pageIndex > 0) {
    const distractor = uniqueOthers[pageIndex % uniqueOthers.length];
    const options = rotate([number.raw, distractor.raw], pageIndex + 1);
    return {
      kind: 'guess',
      number,
      maskedLead: `${page.lead.slice(0, number.index)}?${page.lead.slice(number.index + number.raw.length)}`,
      options,
      correctIndex: options.indexOf(number.raw),
    };
  }
  return { kind: 'stat', number };
}

export function suggestRelatedLessons(lesson, lessons = [], limit = 3) {
  if (!lesson || !Array.isArray(lessons)) return [];
  const baseTopics = new Set(lesson.topics || []);
  const baseWords = extractWords(`${lesson.title} ${(lesson.topics || []).join(' ')}`);
  const scored = [];
  for (const candidate of lessons) {
    if (!candidate || candidate.id === lesson.id) continue;
    const topicOverlap = (candidate.topics || []).filter((topic) => baseTopics.has(topic)).length;
    const candidateWords = extractWords(`${candidate.title} ${(candidate.topics || []).join(' ')}`);
    let wordOverlap = 0;
    for (const word of baseWords) {
      if (candidateWords.has(word)) wordOverlap += 1;
    }
    const differentSource = candidate.provenance?.sourceId && lesson.provenance?.sourceId
      && candidate.provenance.sourceId !== lesson.provenance.sourceId ? 0.3 : 0;
    const score = topicOverlap * 4 + wordOverlap * 1.5 + differentSource;
    if (score > 0) scored.push({ lesson: candidate, score });
  }
  scored.sort((a, b) => b.score - a.score || a.lesson.title.localeCompare(b.lesson.title));
  return scored.slice(0, limit).map((item) => item.lesson);
}

function extractWords(text) {
  return new Set(String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 3 && !RELATED_STOPWORDS.has(word)));
}

function rotate(values, offset) {
  if (!values.length) return values;
  const shift = Math.abs(Number(offset) || 0) % values.length;
  return [...values.slice(shift), ...values.slice(0, shift)];
}
