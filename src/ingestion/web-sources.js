import { createHash } from 'node:crypto';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { buildConciseCard, MAX_IDEA_CARDS } from './cards.js';
import { extractHtmlTitle, extractLinks, extractReadableContent, sliceHtml } from './html.js';
import { fetchText } from './http.js';
import { buildRecallItems } from './prompts.js';
import { splitSourceSentences } from './text.js';

export const WEB_PRESENTATION_VERSION = 1;
const ACCENTS = ['coral', 'blue', 'green', 'violet', 'gold', 'sand'];
const MAX_QUEUE_LENGTH = 120;
const MAX_SEEN_LENGTH = 500;

export const WEB_SOURCES = [
  {
    id: 'nasa-space-place',
    name: 'NASA Space Place',
    sourceLabel: 'NASA Space Place',
    topic: 'Space and Earth science',
    license: 'Public domain (NASA)',
    licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
    termsUrl: 'https://www.nasa.gov/nasa-brand-center/',
    lessonLicense: 'PD-USGov',
    quality: 0.95,
    maxPerRun: 3,
    changes: 'Automatically reduced to short source-sentence cards with section headings and deterministic self-checks; wording is unchanged and sentences may be excerpted from longer sections. Not an official NASA publication; NASA does not endorse this adaptation. Not independently reviewed.',
    seeds: [
      'https://spaceplace.nasa.gov/blue-sky/en/',
      'https://spaceplace.nasa.gov/black-holes/en/',
      'https://spaceplace.nasa.gov/what-is-gravity/en/',
      'https://spaceplace.nasa.gov/water/en/',
      'https://spaceplace.nasa.gov/atmosphere/en/',
      'https://spaceplace.nasa.gov/seasons/en/',
      'https://spaceplace.nasa.gov/eclipses/en/',
      'https://spaceplace.nasa.gov/galaxy/en/',
      'https://spaceplace.nasa.gov/gps/en/',
      'https://spaceplace.nasa.gov/laser/en/',
      'https://spaceplace.nasa.gov/spaceweather/en/',
      'https://spaceplace.nasa.gov/sun-heat/en/',
    ],
    discoveryIndexes: [
      'https://spaceplace.nasa.gov/menu/space/',
      'https://spaceplace.nasa.gov/menu/earth/',
      'https://spaceplace.nasa.gov/menu/sun/',
      'https://spaceplace.nasa.gov/menu/solar-system/',
      'https://spaceplace.nasa.gov/menu/people-and-technology/',
    ],
    discovery: {
      allowedHosts: ['spaceplace.nasa.gov'],
      allowedPaths: [/^\/[a-z0-9-]+\/en\/?$/],
      excludedPaths: [/^\/(?:glossary|menu)\//],
    },
    extract: {
      start: /<div\s+id\s*=\s*["']main["'][^>]*>/i,
      end: /<h3[^>]*>\s*Related Resources for Educators|<div[^>]*class=["'][^"']*footerArticleUpdated/i,
      skipClassPatterns: [/caption/i],
      ignorePatterns: [/Click above to watch/i, /^Video:/i, /^Explore some more/i, /^If you liked this/i],
    },
  },
  {
    id: 'usgs-water-science-school',
    name: 'USGS Water Science School',
    sourceLabel: 'USGS Water Science School',
    topic: 'Earth science',
    license: 'Public domain (USGS)',
    licenseUrl: 'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits',
    termsUrl: 'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits',
    lessonLicense: 'PD-USGov',
    quality: 0.95,
    maxPerRun: 3,
    changes: 'Automatically reduced to short source-sentence cards with section headings and deterministic self-checks; wording is unchanged and sentences may be excerpted from longer sections. Not an official USGS publication; USGS does not endorse this adaptation. Not independently reviewed.',
    seeds: [
      'https://www.usgs.gov/water-science-school/water-cycle',
      'https://www.usgs.gov/water-science-school/science/water-qa-why-water-universal-solvent',
      'https://www.usgs.gov/water-science-school/properties-water',
      'https://www.usgs.gov/water-science-school/water-quality',
      'https://www.usgs.gov/water-science-school/surface-water',
      'https://www.usgs.gov/water-science-school/groundwater',
      'https://www.usgs.gov/water-science-school/water-use',
    ],
    discoveryIndexes: ['https://www.usgs.gov/water-science-school'],
    discovery: {
      allowedHosts: ['www.usgs.gov', 'usgs.gov'],
      allowedPaths: [/^\/water-science-school\/(?:science\/)?[a-z0-9-]+$/],
      excludedPaths: [
        /\/water-cycle-diagrams$/,
        /\/connect$/,
        /\/educator-resources$/,
        /\/faq$/,
        /\/usgs-water-data$/,
        /newsletter/,
        /\/learn-about-water$/,
      ],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [/^By\s+Water Science School/i, /Water Science School HOME/i, /^\s*•/, /^Activities, diagrams, quizzes/i],
    },
  },
  {
    id: 'noaa-ocean-service',
    name: 'NOAA Ocean Service',
    sourceLabel: 'NOAA Ocean Service',
    topic: 'Ocean and environment',
    license: 'Public domain (NOAA)',
    licenseUrl: 'https://www.noaa.gov/office-education/outreach-communication/faq',
    termsUrl: 'https://www.noaa.gov/office-education/outreach-communication/faq',
    lessonLicense: 'PD-USGov',
    quality: 0.94,
    maxPerRun: 3,
    changes: 'Automatically reduced to short source-sentence cards with section headings and deterministic self-checks; wording is unchanged and sentences may be excerpted from longer sections. Not an official NOAA publication; NOAA does not endorse this adaptation. Not independently reviewed.',
    seeds: [
      'https://oceanservice.noaa.gov/facts/eutrophication.html',
      'https://oceanservice.noaa.gov/facts/deadzone.html',
      'https://oceanservice.noaa.gov/facts/acidification.html',
      'https://oceanservice.noaa.gov/facts/estuary.html',
      'https://oceanservice.noaa.gov/facts/phyto.html',
      'https://oceanservice.noaa.gov/facts/bivalve.html',
      'https://oceanservice.noaa.gov/facts/aquaculture.html',
    ],
    discoveryIndexes: ['https://oceanservice.noaa.gov/facts/'],
    discovery: {
      allowedHosts: ['oceanservice.noaa.gov'],
      allowedPaths: [/^\/facts\/[a-z0-9-]+\.html$/],
      excludedPaths: [/^\/facts\/oceanfacts-/],
    },
    extract: {
      start: /<h1\b/i,
      end: /<h3[^>]*>\s*(?:Video\s+)?Transcript|<!--\s*SIDE BAR\s*-->|<div[^>]*class=["'][^"']*col-md-3/i,
      skipClassPatterns: [/\bcard\b/i, /figure-caption/i],
      ignorePatterns: [/appears that your browser/i, /^Video:/i],
    },
  },
];

export async function ingestWebSources({
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  stateStore,
  sources = WEB_SOURCES,
  now = () => new Date(),
} = {}) {
  if (!stateStore) throw new Error('stateStore is required for web source ingestion');
  const stored = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  let lessons = [...stored];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();

  for (const source of sources) {
    const result = await ingestSource({
      source,
      lessons,
      published,
      skipped,
      stateStore,
      cacheDir,
      fetchOptions,
      retrievedAt,
    });
    lessons = result.lessons;
  }

  let index = null;
  if (published.length && (catalogRepository || write)) {
    index = catalogRepository
      ? await catalogRepository.publish({ lessons, shardSize, generatedAt: retrievedAt })
      : await writeCatalog({ outputDir, lessons, shardSize, generatedAt: retrievedAt });
  }
  return { published, skipped, index, mergedCount: lessons.length };
}

async function ingestSource({
  source,
  lessons,
  published,
  skipped,
  stateStore,
  cacheDir,
  fetchOptions,
  retrievedAt,
}) {
  const queueKey = `${source.stateKey || `web:v${WEB_PRESENTATION_VERSION}:${source.id}`}:queue`;
  const seenKey = `${source.stateKey || `web:v${WEB_PRESENTATION_VERSION}:${source.id}`}:seen`;
  const seen = new Set(await stateStore.get(seenKey, []));
  let queue = await stateStore.get(queueKey, null);
  const options = { cacheDir, ...fetchOptions };

  if (!Array.isArray(queue)) {
    queue = [...source.seeds];
    for (const indexUrl of source.discoveryIndexes || []) {
      try {
        const html = await fetchText(indexUrl, options);
        for (const link of extractLinks(html, indexUrl)) {
          if (isAllowedUrl(source, link.url)) queue.push(link.url);
        }
      } catch {
        // Discovery indexes are optional; curated seeds remain available.
      }
    }
  }
  queue = uniqueUrls(queue).filter((url) => !seen.has(url));
  const attempts = Math.max(1, source.maxPerRun || 2);
  let processed = 0;
  const nextLessons = [...lessons];

  while (processed < attempts && queue.length) {
    const url = queue.shift();
    processed += 1;
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const html = await fetchText(url, options);
      const lesson = buildWebLesson(source, url, html, retrievedAt);
      const current = nextLessons.find((item) => item.id === lesson.id);
      if (current && current.contentVersion === lesson.contentVersion) {
        skipped.push({ title: lesson.title, source: source.name, reason: 'Unchanged since last run' });
      } else {
        replaceLesson(nextLessons, lesson);
        published.push(lesson);
      }
      for (const link of extractLinks(html, url)) {
        if (isAllowedUrl(source, link.url) && !seen.has(link.url) && !queue.includes(link.url)) {
          queue.push(link.url);
        }
      }
    } catch (error) {
      skipped.push({ title: url, source: source.name, reason: error.message });
    }
  }

  await stateStore.set(queueKey, uniqueUrls(queue).slice(0, MAX_QUEUE_LENGTH));
  await stateStore.set(seenKey, [...seen].slice(-MAX_SEEN_LENGTH));
  return { lessons: nextLessons };
}

export function buildWebLesson(source, url, html, retrievedAt = new Date().toISOString()) {
  const region = sliceHtml(html, source.extract.start, source.extract.end);
  if (!region) throw new Error(`Could not find the readable content region for ${url}`);
  const title = extractHtmlTitle(region) || extractHtmlTitle(html);
  if (!title) throw new Error(`Could not find a title for ${url}`);
  const blocks = extractReadableContent(region, {
    ignorePatterns: source.extract.ignorePatterns,
    skipClassPatterns: source.extract.skipClassPatterns,
  });
  if (blocks.filter((block) => block.type === 'paragraph').length < 2) {
    throw new Error(`Not enough readable paragraphs for ${url}`);
  }
  const pages = buildCardsFromBlocks(blocks, title);
  const recallItems = buildRecallItems(pages, { lessonTitle: title });
  pages.push({
    kicker: 'Recall',
    title: 'Check yourself',
    recall: {
      prompt: 'Without looking back, try these checks from the source.',
      answerLabel: 'Reveal answers',
      items: recallItems,
      revealText: pages[0].lead,
    },
  });

  const contentHash = `sha256:${createHash('sha256').update(html).digest('hex')}`;
  const id = `${source.id}-${slugifyUrl(url)}`;
  const accentIndex = Number.parseInt(contentHash.slice(-4), 16) % ACCENTS.length;
  return {
    schemaVersion: 1,
    id,
    contentVersion: `${contentHash}-v${WEB_PRESENTATION_VERSION}`,
    title,
    topics: [source.topic],
    format: 'cards',
    licenseLane: 'main',
    lessonLicense: source.lessonLicense,
    accent: ACCENTS[accentIndex],
    durationMinutes: estimateDuration(pages),
    quality: source.quality,
    source: {
      label: `${source.sourceLabel} — ${title}`,
      url,
      license: source.license,
      licenseUrl: source.licenseUrl,
      changes: source.changes,
    },
    provenance: {
      sourceId: source.id,
      sourceItemId: url,
      sourceRevision: contentHash,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: WEB_PRESENTATION_VERSION,
      sourceUrl: url,
      contentHash,
      transformations: [
        'Retrieved the allowlisted public page and isolated its article content region',
        'Removed navigation, captions, and duplicate sentences without rephrasing source text',
        'Selected up to four short idea cards from source paragraphs and headings',
        'Kept one lead sentence and at most one short supporting sentence per card',
        'Added deterministic fill-in-the-gap and source-matching self-checks',
      ],
    },
    pages,
  };
}

export function buildCardsFromBlocks(blocks, pageTitle) {
  const deduped = dedupeBlocks(blocks);
  let sections = [];
  let current = { title: '', paragraphs: [] };

  for (const block of deduped) {
    if (block.type === 'heading') {
      if (block.level === 1) continue;
      if (isSentenceLikeHeading(block.text)) {
        current.paragraphs.push(block.text);
      } else {
        if (current.paragraphs.length) sections.push(current);
        current = { title: block.text, paragraphs: [] };
      }
    } else if (block.type === 'paragraph') {
      current.paragraphs.push(block.text);
    }
  }
  if (current.paragraphs.length) sections.push(current);

  const usable = sections.filter((section) => section.paragraphs.join(' ').length >= 70);
  const titledSections = usable.filter((section) => section.title);
  let chosen;

  if (usable.length >= 2 && titledSections.length >= 1) {
    chosen = usable.slice(0, MAX_IDEA_CARDS);
  } else {
    const paragraphs = deduped
      .filter((block) => block.type === 'paragraph' && block.text.length >= 60)
      .map((block) => block.text)
      .slice(0, MAX_IDEA_CARDS);
    chosen = paragraphs.length >= 2
      ? paragraphs.map((paragraph) => ({ title: '', paragraphs: [paragraph] }))
      : usable;
  }

  const pages = [];
  for (const section of chosen) {
    const card = buildConciseCard(section, pageTitle, pages.length);
    if (!card) continue;
    pages.push(card);
    if (pages.length >= MAX_IDEA_CARDS) break;
  }
  if (!pages.length) throw new Error(`Could not build idea cards for ${pageTitle}`);

  pages.forEach((card, index) => {
    card.kicker = index === 0 ? 'Overview' : `Idea ${index + 1} of ${pages.length}`;
    if (!card.title) delete card.title;
  });
  return pages;
}

function dedupeBlocks(blocks) {
  const seenSentences = new Set();
  const result = [];
  for (const block of blocks) {
    if (block.type !== 'paragraph') {
      result.push(block);
      continue;
    }
    const sentences = splitSourceSentences([block.text]);
    const fresh = sentences.filter((sentence) => {
      const key = sentence.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!key || seenSentences.has(key)) return false;
      seenSentences.add(key);
      return true;
    });
    if (!fresh.length) continue;
    result.push({ ...block, text: fresh.join(' ') });
  }
  return result;
}

function isSentenceLikeHeading(text) {
  if (text.length > 70) return true;
  const sentenceEnds = text.match(/[.!?](?:\s|$)/g) || [];
  return sentenceEnds.length >= 2;
}

export function isAllowedUrl(source, rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!source.discovery.allowedHosts.includes(url.hostname)) return false;
    if (!source.discovery.allowedPaths.some((pattern) => pattern.test(url.pathname))) return false;
    if ((source.discovery.excludedPaths || []).some((pattern) => pattern.test(url.pathname))) return false;
    return true;
  } catch {
    return false;
  }
}

function uniqueUrls(urls) {
  const result = [];
  const seen = new Set();
  for (const raw of urls) {
    try {
      const url = new URL(raw);
      url.hash = '';
      const normalized = url.toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(normalized);
    } catch {
      // Skip malformed URLs.
    }
  }
  return result;
}

function slugifyUrl(rawUrl) {
  const url = new URL(rawUrl);
  const path = url.pathname
    .replace(/^\/water-science-school\//, '')
    .replace(/^\/facts\//, '')
    .replace(/\/en\/?$/, '')
    .replace(/\.html$/, '');
  return path.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
}

function estimateDuration(pages) {
  const words = pages
    .flatMap((page) => [page.lead, ...(page.text || []), ...(page.recall ? [] : [])].filter(Boolean))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .length;
  return Math.max(1, Math.ceil(words / 180));
}

function replaceLesson(lessons, lesson) {
  const index = lessons.findIndex((item) => item.id === lesson.id);
  if (index >= 0) lessons[index] = lesson;
  else lessons.push(lesson);
}
