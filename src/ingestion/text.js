const SENTENCE_STARTERS = new Set([
  'The', 'A', 'An', 'In', 'On', 'At', 'By', 'For', 'From', 'After', 'Before', 'During',
  'When', 'While', 'Although', 'However', 'But', 'And', 'As', 'If', 'It', 'Its', 'He',
  'She', 'They', 'Their', 'His', 'Her', 'This', 'That', 'These', 'Those', 'There', 'Then',
]);
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'mt', 'ft', 'rev', 'hon', 'gen', 'col',
  'lt', 'sgt', 'capt', 'cmdr', 'adm', 'gov', 'sen', 'rep', 'pres', 'supt', 'viz', 'cf', 'al',
  'fig', 'figs', 'eq', 'eqs', 'no', 'nos', 'vol', 'vols', 'pp', 'p', 'ch', 'chap', 'sec', 'ed',
  'eds', 'trans', 'ca', 'approx', 'inc', 'ltd', 'co', 'corp', 'dept', 'univ', 'assn', 'bros',
  'vs', 'v', 'etc', 'e.g', 'i.e',
]);
const MONTH_ABBREVIATIONS = new Set([
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);
const NAMED_ENTITIES = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®',
  trade: '™', deg: '°', times: '×', divide: '÷', middot: '·', bull: '•', minus: '−',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä',
  szlig: 'ß', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³',
};

export function decodeEntities(value) {
  return String(value || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const hex = code[1].toLowerCase() === 'x';
      const point = Number.parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      if (Number.isFinite(point) && point > 0 && point <= 0x10ffff) return String.fromCodePoint(point);
      return match;
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named ?? match;
  });
}

export function normalizeText(value) {
  return decodeEntities(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function stripHtml(value) {
  return normalizeText(String(value || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' '));
}

export function truncateText(value, limit) {
  if (!value || value.length <= limit) return value || '';
  return `${value.slice(0, limit - 1).replace(/\s+\S*$/, '')}…`;
}

export function splitSourceSentences(paragraphs) {
  const text = paragraphs.join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return [];

  const sentences = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character !== '.' && character !== '!' && character !== '?') continue;
    let end = index + 1;
    while (end < text.length && /["'”’)\]]/.test(text[end])) end += 1;
    if (end >= text.length || !/\s/.test(text[end])) continue;
    if (character === '.') {
      if (text[index + 1] === '.') continue;
      if (text[index - 1] !== '.' && isAbbreviationAt(text, index)) continue;
    }
    let next = end;
    while (next < text.length && /\s/.test(text[next])) next += 1;
    if (next < text.length && /[a-z]/.test(text[next])) continue;
    const sentence = text.slice(start, end).trim();
    if (sentence) sentences.push(sentence);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences;
}

function isAbbreviationAt(text, periodIndex) {
  let tokenStart = periodIndex;
  while (tokenStart > 0 && /[A-Za-z.'’]/.test(text[tokenStart - 1])) tokenStart -= 1;
  const token = text.slice(tokenStart, periodIndex + 1);
  if (!/[A-Za-z]/.test(token)) return false;

  const raw = token.slice(0, -1).replace(/[’']/g, "'").toLowerCase();
  const nextWord = nextWordAfter(text, periodIndex + 1);

  if (/^[a-z]$/.test(raw)) return true;
  if (MONTH_ABBREVIATIONS.has(raw)) return /^\d/.test(nextWord);
  if (raw.includes('.')) {
    if (['e.g', 'i.e', 'vs', 'cf', 'viz', 'approx', 'ca'].includes(raw)) return true;
    return !SENTENCE_STARTERS.has(nextWord);
  }
  if (['etc', 'inc', 'ltd', 'co', 'corp', 'jr', 'sr'].includes(raw)) {
    return !SENTENCE_STARTERS.has(nextWord);
  }
  return ABBREVIATIONS.has(raw);
}

function nextWordAfter(text, index) {
  let cursor = index;
  while (cursor < text.length && /[\s"'”’)\]]/.test(text[cursor])) cursor += 1;
  const match = /^[A-Za-z0-9]+/.exec(text.slice(cursor));
  return match ? match[0] : '';
}
