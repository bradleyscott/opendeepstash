// Browser-safe content policy shared by the PWA and ingestion adapters.
// Default feed policy: general-audience material only. Lessons explicitly aimed
// at children or school students, and lessons with mature topics, are filtered.

const CHILD_AUDIENCE_SOURCES = new Set(['nasa-space-place']);
const STUDENT_AUDIENCE_SOURCES = new Set(['usgs-water-science-school']);

const CHILD_TITLE_PATTERN = /\b(?:for kids|for children|kids'|children's|coloring book|colouring book|coloring page|word search|activity book|craft activity|hidden objects|pinwheel|downloadable products)\b/i;
const STUDENT_TITLE_PATTERN = /\b(?:lesson plan|teacher guide|classroom activity|student worksheet|elementary school|middle school|high school)\b/i;

const MATURE_RULES = [
  {
    flag: 'sexual-content',
    pattern: /\b(?:homosexual\w*|gay|lesbian|bisexual|sodomy|sodom\w*|erotic\w*|pornograph\w*|prostitut\w*|incest|rape\w*|pedophil\w*|paedophil\w*|genital\w*|orgasm\w*|bdsm|nudity|nude|sexuality|sexual (?:acts?|intercourse|orientation|identity|behaviou?r|content|abuse|assault|harassment|violence|desire|explicit|fetish|relationship|activity|gratification)|sex (?:work|worker|trafficking|offen[cs]e|crime|education|drive|toy|shop))\b/i,
  },
  {
    flag: 'violence-or-self-harm',
    pattern: /\b(?:murder\w*|massacre\w*|beheading|decapitat\w*|torture\w*|genocide|ethnic cleansing|self-harm|suicide\w*)\b/i,
  },
  {
    flag: 'weapons-instructions',
    pattern: /\b(?:bomb[- ]making|bombmaking|how to (?:make|build) (?:a )?(?:bomb|explosive)|explosives? (?:manual|handbook|instructions?|recipes?)|improvised explosive|detonator instructions?)\b/i,
  },
];

export function evaluateLessonAppropriateness(lesson) {
  const sourceId = lesson?.provenance?.sourceId || '';
  const declaredAudience = lesson?.provenance?.audience;
  const title = String(lesson?.title || '');
  let audience = 'general';
  if (declaredAudience === 'children' || CHILD_AUDIENCE_SOURCES.has(sourceId)) audience = 'children';
  else if (declaredAudience === 'young-students' || STUDENT_AUDIENCE_SOURCES.has(sourceId)) audience = 'young-students';
  else if (CHILD_TITLE_PATTERN.test(title)) audience = 'children';
  else if (STUDENT_TITLE_PATTERN.test(title)) audience = 'young-students';

  const text = collectLessonText(lesson);
  const flags = MATURE_RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.flag);

  if (audience === 'children') {
    return { appropriate: false, audience, flags, reason: 'targeted at children' };
  }
  if (audience === 'young-students') {
    return { appropriate: false, audience, flags, reason: 'targeted at young students' };
  }
  if (flags.length) {
    return { appropriate: false, audience, flags, reason: `mature topic (${flags.join(', ')})` };
  }
  return { appropriate: true, audience, flags, reason: null };
}

export function isLessonAppropriate(lesson) {
  return evaluateLessonAppropriateness(lesson).appropriate;
}

function collectLessonText(lesson) {
  const parts = [lesson?.title, ...(Array.isArray(lesson?.topics) ? lesson.topics : [])];
  for (const page of lesson?.pages || []) {
    if (typeof page?.title === 'string') parts.push(page.title);
    if (typeof page?.lead === 'string') parts.push(page.lead);
    for (const value of page?.text || []) if (typeof value === 'string') parts.push(value);
    for (const value of page?.bullets || []) if (typeof value === 'string') parts.push(value);
    for (const row of page?.dataTable?.rows || []) {
      for (const value of row || []) if (typeof value === 'string') parts.push(value);
    }
    if (typeof page?.recall?.revealText === 'string') parts.push(page.recall.revealText);
    for (const item of page?.recall?.items || []) {
      if (typeof item?.prompt === 'string') parts.push(item.prompt);
      if (typeof item?.answer === 'string') parts.push(item.answer);
      for (const option of item?.options || []) if (typeof option === 'string') parts.push(option);
    }
  }
  return parts.filter((part) => typeof part === 'string' && part).join(' ');
}
