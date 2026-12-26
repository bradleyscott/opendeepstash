export const MAX_RECALL_ITEMS = 2;
const SENTENCE_STARTERS = new Set([
  'The', 'A', 'An', 'In', 'On', 'At', 'By', 'For', 'From', 'After', 'Before', 'During',
  'When', 'While', 'Although', 'However', 'But', 'And', 'As', 'If', 'It', 'Its', 'He',
  'She', 'They', 'Their', 'His', 'Her', 'This', 'That', 'These', 'Those', 'There', 'Then',
]);
const PHRASE_CONNECTORS = new Set(['of', 'the', 'and', 'de', 'del', 'la', 'le', 'van', 'von', 'der', 'for', 'in', 'on', 'at', 'to', 'da', 'di']);
const CLOZE_STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'almost', 'along', 'already', 'also', 'although',
  'among', 'another', 'around', 'because', 'became', 'become', 'becomes', 'before', 'being', 'below',
  'between', 'both', 'cannot', 'could', 'during', 'each', 'either', 'every', 'first', 'from', 'further',
  'have', 'having', 'here', 'into', 'itself', 'just', 'least', 'less', 'little', 'many', 'might',
  'more', 'most', 'much', 'must', 'never', 'often', 'only', 'other', 'others', 'over', 'perhaps',
  'rather', 'really', 'same', 'should', 'since', 'some', 'still', 'such', 'than', 'that', 'their',
  'theirs', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'though', 'through', 'under',
  'until', 'upon', 'very', 'were', 'what', 'when', 'where', 'whether', 'which', 'while', 'with',
  'within', 'without', 'would', 'your',
]);

export function buildRecallItems(ideaCards, { limit = MAX_RECALL_ITEMS, lessonTitle = '' } = {}) {
  const items = [];
  const seenAnswers = new Set();
  const cards = ideaCards.filter((card) => card?.lead);

  for (let index = 0; index < cards.length && items.length < 1; index += 1) {
    const item = buildClozeItem(cards[index].lead, { lessonTitle: index === 0 ? lessonTitle : '' });
    if (!item) continue;
    const key = item.answer.toLowerCase();
    if (seenAnswers.has(key)) continue;
    seenAnswers.add(key);
    items.push({ type: 'cloze', ...item });
  }

  if (items.length < limit) {
    const choice = buildHeadingChoice(cards, lessonTitle) || buildSentenceChoice(cards);
    if (choice) items.push(choice);
  }

  if (items.length < limit) {
    for (let index = 1; index < cards.length && items.length < limit; index += 1) {
      const item = buildClozeItem(cards[index].lead);
      if (!item) continue;
      const key = item.answer.toLowerCase();
      if (seenAnswers.has(key)) continue;
      seenAnswers.add(key);
      items.push({ type: 'cloze', ...item });
    }
  }
  return items.slice(0, limit);
}

function buildHeadingChoice(ideaCards, lessonTitle) {
  const titled = ideaCards
    .map((card, index) => ({ card, index, title: typeof card.title === 'string' ? card.title.trim() : '' }))
    .filter((entry) => entry.title && entry.title !== lessonTitle);
  if (!titled.length) return null;
  const target = titled.find((entry) => entry.card.lead.length <= 220) || titled[0];
  const distractors = [...new Set(ideaCards
    .map((card, index) => (typeof card.title === 'string' && card.title.trim()) || (index === 0 ? lessonTitle : ''))
    .filter((title) => title && title !== target.title))];
  if (!distractors.length) return null;
  const options = rotateOptions([target.title, ...distractors.slice(0, 2)], target.index + 1);
  return {
    type: 'choice',
    kind: 'heading',
    prompt: 'Which heading matches this idea?',
    context: target.card.lead,
    options,
    correct: options.indexOf(target.title),
    answer: target.title,
  };
}

function buildSentenceChoice(ideaCards) {
  const candidates = ideaCards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => {
      const support = card?.text?.[0];
      return typeof support === 'string' && support.length >= 25 && support.length <= 170;
    });
  if (!candidates.length) return null;
  const target = candidates.find(({ card }) => card.lead.length <= 220) || candidates[0];
  const correct = target.card.text[0];
  const distractors = [];
  ideaCards.forEach((card, index) => {
    if (index === target.index) return;
    for (const sentence of [card.lead, ...(card.text || [])]) {
      if (typeof sentence === 'string' && sentence !== correct && sentence.length >= 25 && sentence.length <= 170) {
        distractors.push(sentence);
      }
    }
  });
  const distinctDistractors = [...new Set(distractors)];
  if (!distinctDistractors.length) return null;
  const options = rotateOptions([correct, distinctDistractors[0]], target.index + 1);
  return {
    type: 'choice',
    kind: 'sentence',
    prompt: 'Which sentence continues this idea in the source?',
    context: target.card.lead,
    options,
    correct: options.indexOf(correct),
    answer: correct,
  };
}

function rotateOptions(options, offset) {
  const shift = options.length ? offset % options.length : 0;
  return [...options.slice(shift), ...options.slice(0, shift)];
}

export function buildClozeItem(sentence, { lessonTitle = '' } = {}) {
  if (typeof sentence !== 'string' || sentence.trim().length < 24) return null;
  const text = sentence.trim();

  const titleMatch = candidateLessonTitle(text, lessonTitle);
  if (titleMatch) return makeCloze(text, titleMatch.start, titleMatch.end);

  const year = /\b(?:1\d{3}|20\d{2})\b/.exec(text);
  if (year && year[0].length <= 6) return makeCloze(text, year.index, year.index + year[0].length);

  const measurement = /\b\d+(?:\.\d+)?\s?(?:%|km|kg|mg|ml|cm|mm|m|mi|ft|in|years?|days?|hours?|seconds?)\b/.exec(text);
  if (measurement && measurement[0].length <= 18) {
    return makeCloze(text, measurement.index, measurement.index + measurement[0].length);
  }

  const phrase = longestCapitalizedPhrase(text);
  if (phrase) return makeCloze(text, phrase.start, phrase.end);

  const word = longestContentWord(text);
  if (word) return makeCloze(text, word.start, word.end);
  return null;
}

function candidateLessonTitle(sentence, lessonTitle) {
  if (!lessonTitle || lessonTitle.length < 3 || lessonTitle.length > 48) return null;
  const escaped = lessonTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
  const match = pattern.exec(sentence);
  if (!match) return null;
  if (sentence.trim().length <= match[0].length + 8) return null;
  return { start: match.index, end: match.index + match[0].length };
}

function makeCloze(sentence, start, end) {
  const answer = sentence.slice(start, end).trim();
  if (!answer || answer.length < 2) return null;
  const prompt = `${sentence.slice(0, start)}_____${sentence.slice(end)}`.replace(/\s+/g, ' ').trim();
  return { prompt, answer };
}

function longestCapitalizedPhrase(sentence) {
  const tokens = [];
  const tokenPattern = /[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu;
  for (const match of sentence.matchAll(tokenPattern)) {
    tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }
  let best = null;
  for (let index = 1; index < tokens.length; index += 1) {
    if (!isProperToken(tokens[index].text)) continue;
    const parts = [tokens[index]];
    let cursor = index;
    while (cursor + 1 < tokens.length) {
      const gap = sentence.slice(tokens[cursor].end, tokens[cursor + 1].start);
      if (!/^\s+$/.test(gap)) break;
      const next = tokens[cursor + 1];
      if (isProperToken(next.text)) {
        parts.push(next);
        cursor += 1;
        continue;
      }
      const after = tokens[cursor + 2];
      if (PHRASE_CONNECTORS.has(next.text.toLowerCase()) && after && isProperToken(after.text)) {
        parts.push(next, after);
        cursor += 2;
        continue;
      }
      break;
    }
    while (parts.length && !isProperToken(parts[parts.length - 1].text)) parts.pop();
    if (!parts.length) continue;
    const phrase = sentence.slice(parts[0].start, parts[parts.length - 1].end).trim();
    const words = parts.filter((part) => !PHRASE_CONNECTORS.has(part.text.toLowerCase())).length;
    if (phrase.length < 3 || phrase.length > 48 || words > 5) {
      index = cursor;
      continue;
    }
    if (!best || words > best.words || (words === best.words && phrase.length > best.phrase.length)) {
      best = { start: parts[0].start, end: parts[parts.length - 1].end, phrase, words };
    }
    index = cursor;
  }
  if (best && best.words === 1 && best.phrase.length < 4) return null;
  return best;
}

function isProperToken(token) {
  if (!/^[A-Z][A-Za-z0-9'’.-]*$/.test(token)) return false;
  if (SENTENCE_STARTERS.has(token)) return false;
  return true;
}

function longestContentWord(sentence) {
  let best = null;
  const tokenPattern = /[\p{L}][\p{L}'’-]*/gu;
  let index = 0;
  for (const match of sentence.matchAll(tokenPattern)) {
    const word = match[0];
    if (index > 0 && word.length >= 5 && !CLOZE_STOPWORDS.has(word.toLowerCase())) {
      if (!best || word.length > best.text.length) {
        best = { text: word, start: match.index, end: match.index + word.length };
      }
    }
    index += 1;
  }
  return best;
}
