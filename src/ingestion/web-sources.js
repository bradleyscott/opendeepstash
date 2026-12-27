import { createHash } from 'node:crypto';
import { evaluateLessonAppropriateness } from '../../content-policy.js';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { buildConciseCard, MAX_IDEA_CARDS } from './cards.js';
import { extractHtmlTitle, extractLinks, extractReadableContent, sliceHtml } from './html.js';
import { fetchText } from './http.js';
import { buildRecallItems } from './prompts.js';
import { splitSourceSentences, stripHtml } from './text.js';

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
    audience: 'children',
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
    audience: 'young-students',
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
  {
    id: 'nasa-svs',
    name: 'NASA Scientific Visualization Studio',
    sourceLabel: 'NASA Scientific Visualization Studio',
    topic: 'Earth science',
    license: 'Public domain (NASA)',
    licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
    termsUrl: 'https://science.nasa.gov/svs/svs-faq/',
    lessonLicense: 'PD-USGov',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'Automatically reduced from the NASA SVS visualization page text to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. No video, audio, or music is included. Not an official NASA publication; NASA does not endorse this adaptation. Not independently reviewed.',
    seeds: ['https://science.nasa.gov/svs/earths-energy-budget-animations-global-view-and-budget-breakout/'],
    discoveryIndexes: ['https://science.nasa.gov/svs/earths-energy-budget-animations-global-view-and-budget-breakout/'],
    discovery: {
      allowedHosts: ['science.nasa.gov'],
      allowedPaths: [/^\/svs\/[a-z0-9-]+\/?$/],
      excludedPaths: [],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [
        /^You may also like/i,
        /^Stay up-to-date/i,
        /^EIC:/i,
        /^Quick Summary:/i,
        /^This page was originally published/i,
        /^For More Information$/i,
        /^Contents$/i,
        /^Credits$/i,
        /^Missions$/i,
        /^Datasets$/i,
        /^Discover More Topics/i,
        /^Visualizations by:/i,
        /^Scientific Visualization Studio$/i,
        /^Adapted from/i,
        /^The Earth Science Technology Office/i,
        /^NASA’s Roman Space Telescope/i,
        /^Type:/i,
      ],
    },
  },
  {
    id: 'doc-nz',
    name: 'Department of Conservation Te Papa Atawhai',
    sourceLabel: 'Department of Conservation Te Papa Atawhai',
    topic: 'New Zealand conservation',
    license: 'CC BY 4.0 (DOC text unless otherwise indicated)',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://www.doc.govt.nz/footer-links/copyright',
    lessonLicense: 'CC-BY-4.0',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. Text only; DOC images and third-party material are excluded. Credit Department of Conservation Te Papa Atawhai; DOC does not endorse this adaptation. Not independently reviewed.',
    seeds: ['https://www.doc.govt.nz/nature/native-animals/birds/birds-a-z/kiwi/'],
    discoveryIndexes: ['https://www.doc.govt.nz/nature/native-animals/birds/birds-a-z/kiwi/'],
    discovery: {
      allowedHosts: ['www.doc.govt.nz'],
      allowedPaths: [/^\/nature\/native-animals\/birds\/birds-a-z\/[a-z0-9-]+\/?$/],
      excludedPaths: [/\/facts\/?$/, /\/images\/?$/],
    },
    extractor: 'doc-nz',
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [],
      ignorePatterns: [],
    },
  },
  {
    id: 'niwa',
    name: 'NIWA / Earth Sciences New Zealand',
    sourceLabel: 'NIWA / Earth Sciences New Zealand',
    topic: 'Earth sciences',
    license: 'CC BY 4.0 (NIWA site text unless otherwise indicated)',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://niwa.co.nz/about-niwa/terms',
    lessonLicense: 'CC-BY-4.0',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. Text only; photo galleries, charts, posters, logos, and separately indicated material are excluded. Credit NIWA / Earth Sciences New Zealand; NIWA does not endorse this adaptation. Not independently reviewed.',
    seeds: ['https://niwa.co.nz/atmosphere/carbon-dioxide'],
    discoveryIndexes: ['https://niwa.co.nz/atmosphere/carbon-dioxide'],
    discovery: {
      allowedHosts: ['niwa.co.nz'],
      allowedPaths: [/^\/atmosphere\/[a-z0-9-]+$/],
      excludedPaths: [/gallery/, /photo/i, /chart/i, /poster/i],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [/^In this section/i, /^Find out more/i],
    },
  },
  {
    id: 'linz',
    name: 'Toitū Te Whenua Land Information New Zealand',
    sourceLabel: 'Toitū Te Whenua Land Information New Zealand',
    topic: 'New Zealand place names',
    license: 'CC BY 4.0 (LINZ website content unless otherwise specified)',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://www.linz.govt.nz/copyright',
    lessonLicense: 'CC-BY-4.0',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'This work is based on/includes Toitū Te Whenua Land Information New Zealand data which are licensed by Toitū Te Whenua Land Information New Zealand for re-use under the Creative Commons Attribution 4.0 International licence. Automatically reduced to short source-sentence cards; wording is unchanged and sentences may be excerpted. Text only; images, maps, logos, and emblems are excluded. Not independently reviewed.',
    seeds: ['https://www.linz.govt.nz/our-work/new-zealand-geographic-board/place-name-stories/whanganui-and-h'],
    discoveryIndexes: ['https://www.linz.govt.nz/our-work/new-zealand-geographic-board/place-name-stories'],
    discovery: {
      allowedHosts: ['www.linz.govt.nz'],
      allowedPaths: [/^\/our-work\/new-zealand-geographic-board\/place-name-stories\/[a-z0-9-]+$/],
      excludedPaths: [/\/recent-place-name-decisions$/, /\/approving-unofficial-place-names$/],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [/^In this section/i, /^Contact /i],
    },
  },
  {
    id: 'geonet',
    name: 'GeoNet',
    sourceLabel: 'GeoNet',
    topic: 'New Zealand geohazards',
    license: 'CC BY 3.0 New Zealand',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/nz/',
    termsUrl: 'https://www.geonet.org.nz/policy',
    lessonLicense: 'CC-BY-3.0-NZ',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. Text only; no live feeds, images, maps, or safety advice. Credit GeoNet and its partners; GeoNet does not endorse this adaptation. Not independently reviewed.',
    seeds: ['https://www.geonet.org.nz/about'],
    discoveryIndexes: [],
    discovery: {
      allowedHosts: ['www.geonet.org.nz'],
      allowedPaths: [/^\/about\/?$/],
      excludedPaths: [],
    },
    extract: {
      start: /<body\b/i,
      end: /<\/body>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [/^You may also like/i, /^Share this/i],
    },
  },
  {
    id: 'mfe-environmental-reporting',
    name: 'Ministry for the Environment — environmental reporting',
    sourceLabel: 'Ministry for the Environment & Stats NZ',
    topic: 'New Zealand oceans and climate',
    license: 'CC BY 4.0 unless otherwise stated',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://environment.govt.nz/about-this-site/copyright',
    lessonLicense: 'CC-BY-4.0',
    quality: 0.94,
    maxPerRun: 1,
    changes: 'Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. Text only; photographs, logos, and third-party material are excluded. Credit the Ministry for the Environment (now MCERT) and Stats NZ, and named data providers as required by the report. Not independently reviewed.',
    seeds: ['https://environment.govt.nz/publications/our-marine-environment-2025/'],
    discoveryIndexes: [],
    discovery: {
      allowedHosts: ['environment.govt.nz'],
      allowedPaths: [/^\/publications\/our-marine-environment-2025\/?$/],
      excludedPaths: [],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [],
    },
  },
  {
    id: 'education-counts',
    name: 'Education Counts / Ministry of Education',
    sourceLabel: 'Education Counts / Ministry of Education',
    topic: 'Education data',
    license: 'CC BY 4.0 for Ministry-owned content',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    termsUrl: 'https://www.educationcounts.govt.nz/site-info/privacy',
    lessonLicense: 'CC-BY-4.0',
    quality: 0.92,
    maxPerRun: 1,
    changes: 'Automatically reduced to short source-sentence cards with deterministic self-checks; wording is unchanged and sentences may be excerpted. Text only; third-party copyright, photographs, logos, and specifically marked material are excluded. Credit the Ministry of Education; not independently reviewed.',
    seeds: ['https://www.educationcounts.govt.nz/statistics/schooling/student-numbers'],
    discoveryIndexes: [],
    discovery: {
      allowedHosts: ['www.educationcounts.govt.nz'],
      allowedPaths: [/^\/statistics\/schooling\/[a-z0-9-]+$/],
      excludedPaths: [],
    },
    extract: {
      start: /<main\b/i,
      end: /<\/main>/i,
      skipClassPatterns: [/caption/i, /\bcard\b/i],
      ignorePatterns: [/^Updated:/i],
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
      const policy = evaluateLessonAppropriateness(lesson);
      const current = nextLessons.find((item) => item.id === lesson.id);
      if (!policy.appropriate) {
        skipped.push({ title: lesson.title, source: source.name, reason: `Filtered by content policy: ${policy.reason}` });
      } else if (current && current.contentVersion === lesson.contentVersion) {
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
  let title;
  let blocks;
  if (source.extractor === 'doc-nz') {
    ({ title, blocks } = extractDocNz(html));
  } else {
    const region = sliceHtml(html, source.extract.start, source.extract.end);
    if (!region) throw new Error(`Could not find the readable content region for ${url}`);
    title = extractHtmlTitle(region) || extractHtmlTitle(html);
    if (!title) throw new Error(`Could not find a title for ${url}`);
    blocks = extractReadableContent(region, {
      ignorePatterns: source.extract.ignorePatterns,
      skipClassPatterns: source.extract.skipClassPatterns,
    });
  }
  if (!title) throw new Error(`Could not find a title for ${url}`);
  if (blocks.filter((block) => block.type === 'paragraph').length < 1) {
    throw new Error(`Not enough readable paragraphs for ${url}`);
  }
  const pages = buildCardsFromBlocks(blocks, title);
  const recallItems = buildRecallItems(pages, { lessonTitle: title });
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
    licenseLane: source.lane || 'main',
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
      audience: source.audience || 'general',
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

function extractDocNz(html) {
  const metaTitle = /<meta[^>]+name=["']Title["'][^>]+content=["']([^"']+)["']/i.exec(html)
    || /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']Title["']/i.exec(html);
  const pageTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = stripHtml(metaTitle?.[1] || pageTitle?.[1]?.split(':')[0] || '');
  const blocks = [{ type: 'heading', level: 1, text: title }];
  const intro = /<doc-introduction-text[^>]*>([\s\S]*?)<\/doc-introduction-text>/i.exec(html);
  if (intro) {
    const text = stripHtml(intro[1]);
    if (text) blocks.push({ type: 'paragraph', text });
  }
  for (const match of html.matchAll(/<doc-resizable-product-card\b([^>]*)>([\s\S]*?)<\/doc-resizable-product-card>/gi)) {
    const titleMatch = /title=["']([^"']+)["']/i.exec(match[1]);
    const descriptionMatch = /<template\s+#description[^>]*>([\s\S]*?)<\/template>/i.exec(match[2]);
    const cardTitle = stripHtml(titleMatch?.[1] || '');
    const description = stripHtml(descriptionMatch?.[1] || '');
    if (!cardTitle || description.length < 40) continue;
    blocks.push({ type: 'heading', level: 2, text: cardTitle });
    blocks.push({ type: 'paragraph', text: description });
  }
  return { title, blocks };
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
    const candidates = deduped
      .filter((block) => block.type === 'paragraph' && block.text.length >= 60)
      .map((block) => block.text);
    const multiSentence = candidates.filter((paragraph) => splitSourceSentences([paragraph]).length >= 2);
    const paragraphs = (multiSentence.length ? multiSentence : candidates).slice(0, MAX_IDEA_CARDS);
    if (paragraphs.length >= 2) {
      chosen = paragraphs.map((paragraph) => ({ title: '', paragraphs: [paragraph] }));
    } else if (paragraphs.length === 1) {
      const sentences = splitSourceSentences([paragraphs[0]]).filter((sentence) => sentence.length >= 24);
      const chunks = [];
      for (let index = 0; index < sentences.length && chunks.length < MAX_IDEA_CARDS; index += 2) {
        chunks.push({ title: '', paragraphs: [sentences.slice(index, index + 2).join(' ')] });
      }
      chosen = chunks;
    } else {
      chosen = usable;
    }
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
