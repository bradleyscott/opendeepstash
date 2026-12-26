import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { FileIngestionStateStore } from '../state/file-store.js';
import { fetchJson } from './http.js';

const API_URL = 'https://en.wikipedia.org/w/api.php';
export const DEFAULT_WIKIPEDIA_DISCOVERY = [
  { category: 'Category:Featured articles', topic: 'General knowledge', sort: 'timestamp', direction: 'desc' },
];
const QUALITY_CATEGORIES = new Map([
  ['Category:Featured articles', { label: 'Featured article', score: 0.98 }],
  ['Category:Good articles', { label: 'Good article', score: 0.93 }],
]);
const EXCLUDED_SECTIONS = new Set([
  'references', 'external links', 'see also', 'further reading', 'notes', 'footnotes',
  'bibliography', 'sources', 'works cited', 'external video', 'gallery',
]);
const SEVERE_MAINTENANCE = [
  /articles with unsourced statements/i,
  /articles needing additional references/i,
  /articles with failed verification/i,
  /articles with multiple maintenance issues/i,
  /articles needing rewrite/i,
  /articles with disputed statements/i,
  /articles needing cleanup/i,
  /articles with self-published sources/i,
  /wikipedia articles needing factual verification/i,
  /wikipedia articles needing clarification/i,
];

export async function ingestWikipedia({
  manifestPath = 'content/initial-sources.json',
  outputDir = 'catalog',
  cacheDir = '.cache/wikipedia',
  shardSize = 20,
  fetchOptions = {},
  write = true,
  stateStore = new FileIngestionStateStore(),
  catalogRepository = null,
  maxCandidates = 20,
} = {}) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const source = manifest.sources.find((item) => item.id === 'wikipedia');
  if (!source) throw new Error('Wikipedia source is missing from the manifest');

  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const publishedIds = new Set(await stateStore.get('wikipedia:published-ids', []));
  const publishedTitles = new Set(await stateStore.get('wikipedia:published-titles', []));
  const rejectedIds = new Set(await stateStore.get('wikipedia:rejected-ids', []));
  const rejectedTitles = new Set(await stateStore.get('wikipedia:rejected-titles', []));
  for (const lesson of existing) {
    if (lesson.provenance?.sourceId === 'wikipedia') {
      publishedIds.add(lesson.provenance.sourceItemId);
      publishedTitles.add(lesson.title);
    }
  }

  const seeds = source.seeds || [];
  const candidates = [];
  const seenTitles = new Set();
  const addCandidate = (title, topic) => {
    if (!title || seenTitles.has(title) || publishedTitles.has(title) || rejectedTitles.has(title)) return;
    seenTitles.add(title);
    candidates.push({ title, topic });
  };
  for (const seed of seeds) addCandidate(seed.title, seed.topic || 'General knowledge');

  const discovery = source.discovery?.length ? source.discovery : DEFAULT_WIKIPEDIA_DISCOVERY;
  const skipped = [];
  for (const category of discovery) {
    if (candidates.length >= maxCandidates) break;
    try {
      const found = await discoverWikipediaCandidates({
        category: category.category,
        topic: category.topic || 'General knowledge',
        sort: category.sort || 'timestamp',
        direction: category.direction || 'desc',
        stateStore,
        limit: maxCandidates,
        fetchOptions: { cacheDir, ...fetchOptions },
      });
      for (const candidate of found) addCandidate(candidate.title, candidate.topic);
    } catch (error) {
      skipped.push({ title: `discovery:${category.category}`, reason: error.message });
    }
  }

  const published = [];
  const retrievedAt = new Date().toISOString();
  for (const candidate of candidates.slice(0, maxCandidates)) {
    try {
      const page = await fetchWikipediaPage(candidate.title, { cacheDir, ...fetchOptions });
      const pageId = String(page.pageid);
      if (publishedIds.has(pageId)) {
        publishedTitles.add(page.title);
        continue;
      }
      const quality = evaluateWikipediaQuality(page);
      if (quality.skipReason) {
        rejectedIds.add(pageId);
        rejectedTitles.add(page.title);
        skipped.push({ title: page.title, reason: quality.skipReason });
        continue;
      }
      published.push(buildWikipediaLesson(page, { topic: candidate.topic }, quality, retrievedAt));
      publishedIds.add(pageId);
      publishedTitles.add(page.title);
    } catch (error) {
      skipped.push({ title: candidate.title, reason: error.message });
    }
  }

  await stateStore.set('wikipedia:rejected-ids', [...rejectedIds]);
  await stateStore.set('wikipedia:rejected-titles', [...rejectedTitles]);

  const merged = mergeLessons(existing, published);
  let index = null;
  if (published.length && (catalogRepository || write)) {
    index = catalogRepository
      ? await catalogRepository.publish({ lessons: merged, shardSize, generatedAt: retrievedAt })
      : await writeCatalog({ outputDir, lessons: merged, shardSize, generatedAt: retrievedAt });
    await stateStore.set('wikipedia:published-ids', [...publishedIds]);
    await stateStore.set('wikipedia:published-titles', [...publishedTitles]);
  }
  return { published, skipped, index, mergedCount: merged.length };
}

export async function discoverWikipediaCandidates({ category, topic = 'General knowledge', sort = 'timestamp', direction = 'desc', stateStore, limit = 20, fetchOptions = {} } = {}) {
  const cursorKey = `wikipedia:cursor:${slugify(category)}:${sort}:${direction}`;
  const cursor = await stateStore.get(cursorKey, {});
  if (cursor.done) return [];

  const url = new URL(API_URL);
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    list: 'categorymembers',
    cmtitle: category,
    cmtype: 'page',
    cmnamespace: '0',
    cmlimit: String(Math.min(Math.max(1, limit), 50)),
    cmprop: 'ids|title',
    cmsort: sort,
    cmdir: direction,
  });
  if (cursor.cmcontinue) params.set('cmcontinue', cursor.cmcontinue);
  url.search = params.toString();
  const data = await fetchJson(url, fetchOptions);
  const next = data.continue?.cmcontinue || null;
  await stateStore.set(cursorKey, next ? { cmcontinue: next } : { done: true });

  return (data.query?.categorymembers || [])
    .filter((member) => member.title)
    .map((member) => ({ title: member.title, topic }));
}

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function fetchWikipediaPage(title, options = {}) {
  const url = new URL(API_URL);
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'extracts|info|revisions|categories|pageprops',
    titles: title,
    redirects: '1',
    explaintext: '1',
    exsectionformat: 'wiki',
    cllimit: 'max',
    rvprop: 'ids|timestamp',
    inprop: 'url',
  }).toString();
  const data = await fetchJson(url, options);
  const page = data.query?.pages?.[0];
  if (!page || page.missing !== undefined || !page.extract) throw new Error(`No usable Wikipedia extract for ${title}`);
  return page;
}

export function evaluateWikipediaQuality(page) {
  const categories = (page.categories || []).map((category) => category.title);
  if (page.pageprops?.disambiguation !== undefined) return { skipReason: 'Disambiguation page' };
  if (categories.some((category) => /\bstubs?\b/i.test(category))) return { skipReason: 'Stub article' };

  const maintenance = categories.filter((category) => SEVERE_MAINTENANCE.some((pattern) => pattern.test(category)));
  if (maintenance.length) return { skipReason: `Maintenance tags: ${maintenance.join(', ')}` };

  for (const [category, quality] of QUALITY_CATEGORIES) {
    if (categories.includes(category)) return quality;
  }
  return { skipReason: 'Not a Featured or Good article' };
}

export function buildWikipediaLesson(page, seed, quality, retrievedAt = new Date().toISOString()) {
  const revision = page.revisions?.[0];
  if (!revision?.revid) throw new Error(`Missing revision ID for ${page.title}`);

  const sections = parseWikipediaSections(page.extract).filter((section) => !EXCLUDED_SECTIONS.has(section.title.toLowerCase()));
  const selected = selectSections(sections);
  if (!selected.length) throw new Error(`No substantive sections for ${page.title}`);

  const pages = [];
  for (const section of selected) {
    const text = chunkParagraphs(section.paragraphs, 1200)[0];
    if (!text?.length) continue;
    pages.push({
      kicker: section.title === 'Overview' ? 'Source introduction' : section.title,
      title: section.title === 'Overview' ? page.title : section.title,
      text,
      sourceSection: section.title,
      excerpted: text.join('\n\n').length < section.paragraphs.join('\n\n').length,
    });
    if (pages.length >= 5) break;
  }
  if (!pages.length) throw new Error(`Could not paginate ${page.title}`);

  const recallText = firstSubstantiveParagraph(selected);
  pages.push({
    kicker: 'Recall',
    title: 'Explain it in your own words',
    recall: {
      prompt: 'Without looking back, explain the main ideas from this lesson in your own words.',
      answerLabel: 'Compare with the unchanged source excerpt',
      revealText: recallText,
    },
  });

  const revisionUrl = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(page.title)}&oldid=${revision.revid}`;
  const changes = 'Automatically segmented from the plaintext introduction and selected sections; wording is unchanged. Recall uses an unchanged source excerpt. Not independently reviewed.';

  return {
    schemaVersion: 1,
    id: `wikipedia-${page.pageid}`,
    contentVersion: String(revision.revid),
    title: page.title,
    topics: [seed.topic || 'General knowledge'],
    format: 'cards',
    licenseLane: 'main',
    lessonLicense: 'CC-BY-SA-4.0',
    durationMinutes: estimateDuration(pages),
    quality: quality.score,
    source: {
      label: `Wikipedia contributors — ${page.title}`,
      url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title)}`,
      revisionUrl,
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
      changes,
    },
    provenance: {
      sourceId: 'wikipedia',
      sourceItemId: String(page.pageid),
      sourceRevision: String(revision.revid),
      sourceRevisionTimestamp: revision.timestamp,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      qualityClass: quality.label,
      contentHash: `sha256:${createHash('sha256').update(page.extract).digest('hex')}`,
      transformations: [
        'Retrieved plaintext with wiki section headings from the MediaWiki API',
        'Selected the introduction and first substantive sections',
        'Segmented at paragraph boundaries without changing wording',
        'Added a deterministic self-recall prompt using unchanged source text',
      ],
    },
    pages,
  };
}

export function parseWikipediaSections(extract) {
  const sections = [];
  let current = { title: 'Overview', level: 0, lines: [] };

  for (const line of extract.replaceAll('\r\n', '\n').split('\n')) {
    const heading = line.match(/^(={2,6})\s*(.+?)\s*\1\s*$/);
    if (heading) {
      current = pushSection(sections, current);
      current = { title: heading[2].trim(), level: heading[1].length, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  pushSection(sections, current);
  return sections;
}

export function chunkParagraphs(paragraphs, maxCharacters = 1200) {
  const chunks = [];
  let current = [];
  let length = 0;

  for (const original of paragraphs) {
    for (const paragraph of splitLongParagraph(original.trim(), maxCharacters)) {
      if (!paragraph) continue;
      if (current.length && length + paragraph.length + 2 > maxCharacters) {
        chunks.push(current);
        current = [];
        length = 0;
      }
      current.push(paragraph);
      length += paragraph.length + 2;
    }
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function selectSections(sections) {
  const selected = [];
  for (const section of sections) {
    if (section.paragraphs.join('').length < 120) continue;
    selected.push(section);
    if (selected.length >= 5) break;
  }
  return selected;
}

function firstSubstantiveParagraph(sections) {
  for (const section of sections) {
    const paragraph = section.paragraphs.find((item) => item.trim().length >= 80);
    if (paragraph) return paragraph.trim();
  }
  return sections[0].paragraphs[0].trim();
}

function splitLongParagraph(paragraph, maxCharacters) {
  if (paragraph.length <= maxCharacters) return [paragraph];
  const parts = [];
  let remaining = paragraph;
  while (remaining.length > maxCharacters) {
    const sentenceBoundary = Math.max(
      remaining.lastIndexOf('. ', maxCharacters),
      remaining.lastIndexOf('? ', maxCharacters),
      remaining.lastIndexOf('! ', maxCharacters),
    );
    let splitAt = sentenceBoundary > maxCharacters * 0.6
      ? sentenceBoundary + 1
      : remaining.lastIndexOf(' ', maxCharacters);
    if (splitAt < maxCharacters * 0.6) splitAt = maxCharacters;
    parts.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) parts.push(remaining);
  return parts;
}

function pushSection(sections, current) {
  const paragraphs = current.lines.join('\n').split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean);
  if (current.title === 'Overview' || paragraphs.length) sections.push({ ...current, paragraphs });
  return current;
}

function estimateDuration(pages) {
  const words = pages.flatMap((page) => page.text || []).join(' ').split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 180));
}
