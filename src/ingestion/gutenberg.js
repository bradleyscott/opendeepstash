import { createHash } from 'node:crypto';
import { evaluateLessonAppropriateness } from '../../content-policy.js';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { fetchText } from './http.js';
import { buildRecallItems } from './prompts.js';
import { buildCardsFromBlocks } from './web-sources.js';

export const GUTENBERG_PRESENTATION_VERSION = 1;
const ACCENTS = ['coral', 'blue', 'green', 'violet', 'gold', 'sand'];
const AUTHOR_NAMES = {
  HAMILTON: 'Alexander Hamilton',
  JAY: 'John Jay',
  MADISON: 'James Madison',
  PUBLIUS: 'Publius',
};

export const GUTENBERG_BOOKS = [
  {
    id: '1404',
    title: 'The Federalist Papers',
    authors: ['Alexander Hamilton', 'John Jay', 'James Madison'],
    ebookUrl: 'https://www.gutenberg.org/ebooks/1404',
    textUrl: 'https://www.gutenberg.org/files/1404/1404-0.txt',
    topic: 'History and civics',
    essaysPerRun: 1,
  },
];

export async function ingestGutenberg({
  stateStore,
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  books = GUTENBERG_BOOKS,
  now = () => new Date(),
} = {}) {
  if (!stateStore) throw new Error('stateStore is required for Project Gutenberg ingestion');
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();

  for (const book of books) {
    try {
      const raw = await fetchText(book.textUrl, { cacheDir, ...fetchOptions });
      const body = extractGutenbergBody(raw, book);
      const essays = parseFederalistEssays(body);
      if (!essays.length) throw new Error(`No Federalist essays found in Project Gutenberg eBook #${book.id}`);
      const cursorKey = `gutenberg:v${GUTENBERG_PRESENTATION_VERSION}:${book.id}:next-essay`;
      const cursor = Number(await stateStore.get(cursorKey, 0)) || 0;
      if (cursor >= essays.length) {
        skipped.push({ title: book.title, reason: 'All seeded essays processed' });
        continue;
      }
      const limit = Math.max(1, book.essaysPerRun || 1);
      const selected = essays.slice(cursor, cursor + limit);
      for (const essay of selected) {
        const lesson = buildGutenbergLesson(book, essay, retrievedAt);
        const policy = evaluateLessonAppropriateness(lesson);
        if (!policy.appropriate) {
          skipped.push({ title: lesson.title, reason: `Filtered by content policy: ${policy.reason}` });
          continue;
        }
        const current = existing.find((item) => item.id === lesson.id);
        if (current && current.contentVersion === lesson.contentVersion) {
          skipped.push({ title: lesson.title, reason: 'Unchanged since last run' });
        } else {
          replaceLesson(existing, lesson);
          published.push(lesson);
        }
      }
      await stateStore.set(cursorKey, cursor + selected.length);
    } catch (error) {
      skipped.push({ title: book.title, reason: error.message });
    }
  }

  const merged = mergeLessons(existing, published);
  let index = null;
  if (published.length && (catalogRepository || write)) {
    index = catalogRepository
      ? await catalogRepository.publish({ lessons: merged, shardSize, generatedAt: retrievedAt })
      : await writeCatalog({ outputDir, lessons: merged, shardSize, generatedAt: retrievedAt });
  }
  return { published, skipped, index, mergedCount: merged.length };
}

export function extractGutenbergBody(raw, book) {
  const startPattern = new RegExp(`\\*\\*\\* START OF THE PROJECT GUTENBERG EBOOK ${book.id} \\*\\*\\*`, 'i');
  const endPattern = new RegExp(`\\*\\*\\* END OF THE PROJECT GUTENBERG EBOOK ${book.id} \\*\\*\\*`, 'i');
  const start = startPattern.exec(raw);
  if (!start) throw new Error(`Missing Project Gutenberg start marker for eBook #${book.id}`);
  const rest = raw.slice(start.index + start[0].length);
  const end = endPattern.exec(rest);
  if (!end) throw new Error(`Missing Project Gutenberg end marker for eBook #${book.id}`);
  return rest.slice(0, end.index).replaceAll('\r\n', '\n');
}

export function parseFederalistEssays(body) {
  const matches = [...body.matchAll(/^FEDERALIST No\. (\d+)\s*$/gm)];
  const essays = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const start = match.index;
    const end = matches[index + 1]?.index ?? body.length;
    const chunk = body.slice(start, end).trim();
    const lines = chunk.split('\n').map((line) => line.trim());
    const dateIndex = lines.findIndex((line) => /^(?:For the|From )/.test(line));
    const authorIndex = lines.findIndex((line, lineIndex) => lineIndex > (dateIndex >= 0 ? dateIndex : 0) && /^[A-Z]+$/.test(line) && AUTHOR_NAMES[line]);
    const greetingIndex = lines.findIndex((line) => /^To the People/i.test(line));
    if (dateIndex < 0 || authorIndex < 0 || greetingIndex < 0) continue;
    const subtitle = lines.slice(1, dateIndex).filter(Boolean).join(' ');
    const date = lines[dateIndex].replace(/^(?:For the|From)\s+/i, '');
    const author = AUTHOR_NAMES[lines[authorIndex]];
    let bodyLines = lines.slice(greetingIndex + 1);
    const endSign = bodyLines.findIndex((line) => line === 'PUBLIUS');
    if (endSign >= 0) bodyLines = bodyLines.slice(0, endSign);
    const paragraphs = bodyLines.join('\n')
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((paragraph) => paragraph.length >= 60);
    if (paragraphs.length < 2) continue;
    essays.push({
      number: Number(match[1]),
      subtitle,
      date,
      author,
      paragraphs,
      text: paragraphs.join('\n'),
    });
  }
  return essays.sort((a, b) => a.number - b.number);
}

export function buildGutenbergLesson(book, essay, retrievedAt = new Date().toISOString()) {
  const lessonTitle = `Federalist No. ${essay.number}${essay.subtitle ? `: ${essay.subtitle}` : ''}`;
  const blocks = essay.paragraphs.map((paragraph) => ({ type: 'paragraph', text: paragraph }));
  const pages = buildCardsFromBlocks(blocks, lessonTitle);
  const recallItems = buildRecallItems(pages, { lessonTitle });
  pages.push({
    kicker: 'Recall',
    title: 'Check yourself',
    recall: {
      prompt: 'Try these checks without looking back.',
      answerLabel: 'Reveal answers',
      items: recallItems,
      revealText: pages[0].lead,
    },
  });
  const contentHash = `sha256:${createHash('sha256').update(essay.text).digest('hex')}`;
  const words = pages
    .flatMap((page) => [page.lead, ...(page.text || [])].filter(Boolean))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return {
    schemaVersion: 1,
    id: `gutenberg-${book.id}-${essay.number}`,
    contentVersion: `${contentHash}-v${GUTENBERG_PRESENTATION_VERSION}`,
    title: lessonTitle,
    topics: [book.topic || 'History and civics'],
    format: 'cards',
    licenseLane: 'main',
    lessonLicense: 'PD-US',
    accent: ACCENTS[(essay.number + Number(book.id)) % ACCENTS.length],
    durationMinutes: Math.max(1, Math.ceil(words / 180)),
    quality: 0.95,
    source: {
      label: `${essay.author} — The Federalist Papers (Project Gutenberg eBook #${book.id})`,
      url: book.ebookUrl,
      license: 'Public domain in the United States',
      licenseUrl: 'https://www.gutenberg.org/policy/permission.html',
      changes: 'Project Gutenberg header and footer were removed for this adaptation; Project Gutenberg trademarks are not used. Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted from longer paragraphs. Not independently reviewed.',
    },
    provenance: {
      sourceId: 'project-gutenberg',
      sourceItemId: `${book.id}:federalist-${essay.number}`,
      sourceRevision: contentHash,
      sourceUrl: book.ebookUrl,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: GUTENBERG_PRESENTATION_VERSION,
      queryUrl: book.textUrl,
      contentHash,
      essayNumber: essay.number,
      essayAuthor: essay.author,
      essayDate: essay.date,
      transformations: [
        `Retrieved plain text of Project Gutenberg eBook #${book.id}`,
        'Removed the Project Gutenberg header, footer, and trademark boilerplate',
        'Selected the next seeded Federalist essay from the maintained cursor',
        'Reduced paragraphs to concise extractive cards without changing wording',
        'Added deterministic fill-in-the-gap and source-matching self-checks',
      ],
    },
    pages,
  };
}

function replaceLesson(lessons, lesson) {
  const index = lessons.findIndex((item) => item.id === lesson.id);
  if (index >= 0) lessons[index] = lesson;
  else lessons.push(lesson);
}
