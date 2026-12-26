import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { FileIngestionStateStore } from '../state/file-store.js';
import { fetchJson } from './http.js';

const API_URL = 'https://en.wikipedia.org/w/api.php';
export const PRESENTATION_VERSION = 5;
export const DEFAULT_WIKIPEDIA_DISCOVERY = [
  { category: 'Category:FA-Class physics articles', namespace: 1, topic: 'Physics' },
  { category: 'Category:FA-Class Biology articles', namespace: 1, topic: 'Biology' },
  { category: 'Category:FA-Class psychology articles', namespace: 1, topic: 'Psychology' },
  { category: 'Category:FA-Class Astronomy articles', namespace: 1, topic: 'Astronomy' },
  { category: 'Category:FA-Class Economics articles', namespace: 1, topic: 'Economics' },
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
const STATE_PREFIX = `wikipedia:v${PRESENTATION_VERSION}`;
const ACCENTS = ['coral', 'blue', 'green', 'violet', 'gold', 'sand'];
const CARD_MAX_LEAD = 320;
const CARD_MAX_SUPPORT = 190;
const CARD_MAX_TOTAL = 520;
const MAX_IDEA_CARDS = 4;
const MAX_RECALL_ITEMS = 2;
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

  const stored = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const existing = stored.filter((lesson) => lesson.provenance?.sourceId !== 'wikipedia'
    || lesson.provenance.presentationVersion === PRESENTATION_VERSION);
  const publishedIds = new Set(await stateStore.get(`${STATE_PREFIX}:published-ids`, []));
  const publishedTitles = new Set(await stateStore.get(`${STATE_PREFIX}:published-titles`, []));
  const rejectedIds = new Set(await stateStore.get(`${STATE_PREFIX}:rejected-ids`, []));
  const rejectedTitles = new Set(await stateStore.get(`${STATE_PREFIX}:rejected-titles`, []));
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
  const categoriesPerRun = Math.min(discovery.length, Math.max(1, source.discoveryPerRun || 5));
  const rotationKey = `${STATE_PREFIX}:discovery-rotation`;
  const rotationOffset = Math.abs(Number(await stateStore.get(rotationKey, 0))) || 0;
  const start = rotationOffset % discovery.length;
  const orderedDiscovery = [...discovery.slice(start), ...discovery.slice(0, start)];
  const perCategoryLimit = Math.max(1, Math.ceil(maxCandidates / categoriesPerRun));
  const skipped = [];
  let attemptedCategories = 0;
  for (const category of orderedDiscovery) {
    if (candidates.length >= maxCandidates || attemptedCategories >= categoriesPerRun) break;
    attemptedCategories += 1;
    try {
      const found = await discoverWikipediaCandidates({
        category: category.category,
        namespace: category.namespace || 0,
        topic: category.topic || 'General knowledge',
        sort: category.sort || 'timestamp',
        direction: category.direction || 'desc',
        stateStore,
        limit: Math.min(perCategoryLimit, maxCandidates - candidates.length),
        fetchOptions: { cacheDir, ...fetchOptions },
      });
      for (const candidate of found) addCandidate(candidate.title, candidate.topic);
    } catch (error) {
      skipped.push({ title: `discovery:${category.category}`, reason: error.message });
    }
  }
  await stateStore.set(rotationKey, (start + categoriesPerRun) % discovery.length);

  const pending = [];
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
      pending.push({ page, candidate, quality });
    } catch (error) {
      skipped.push({ title: candidate.title, reason: error.message });
    }
  }

  const published = [];
  const retrievedAt = new Date().toISOString();
  const imageSets = await fetchWikipediaImageSets(pending.map((entry) => entry.page), { cacheDir, ...fetchOptions });
  for (const { page, candidate, quality } of pending) {
    try {
      const lesson = buildWikipediaLesson(
        page,
        { topic: candidate.topic },
        quality,
        retrievedAt,
        imageSets.get(String(page.pageid)) || null,
      );
      published.push(lesson);
      publishedIds.add(String(page.pageid));
      publishedTitles.add(page.title);
    } catch (error) {
      skipped.push({ title: page.title, reason: error.message });
    }
  }

  await stateStore.set(`${STATE_PREFIX}:rejected-ids`, [...rejectedIds]);
  await stateStore.set(`${STATE_PREFIX}:rejected-titles`, [...rejectedTitles]);

  const merged = mergeLessons(existing, published);
  let index = null;
  if (published.length && (catalogRepository || write)) {
    index = catalogRepository
      ? await catalogRepository.publish({ lessons: merged, shardSize, generatedAt: retrievedAt })
      : await writeCatalog({ outputDir, lessons: merged, shardSize, generatedAt: retrievedAt });
    await stateStore.set(`${STATE_PREFIX}:published-ids`, [...publishedIds]);
    await stateStore.set(`${STATE_PREFIX}:published-titles`, [...publishedTitles]);
  }
  return { published, skipped, index, mergedCount: merged.length };
}

export async function discoverWikipediaCandidates({ category, namespace = 0, topic = 'General knowledge', sort = 'timestamp', direction = 'desc', stateStore, limit = 20, fetchOptions = {} } = {}) {
  const cursorKey = `${STATE_PREFIX}:cursor:${slugify(category)}:${namespace}:${sort}:${direction}`;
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
    cmnamespace: String(namespace),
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
    .map((member) => ({ title: stripTalkNamespace(member.title, namespace), topic }));
}

function stripTalkNamespace(title, namespace) {
  if (Number(namespace) === 1) return title.replace(/^Talk:/i, '');
  return title;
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
    prop: 'extracts|info|revisions|categories|pageprops|pageimages',
    titles: title,
    redirects: '1',
    explaintext: '1',
    exsectionformat: 'wiki',
    cllimit: 'max',
    rvprop: 'ids|timestamp',
    inprop: 'url',
    piprop: 'name|thumbnail|original',
    pithumbsize: '960',
  }).toString();
  const data = await fetchJson(url, options);
  const page = data.query?.pages?.[0];
  if (!page || page.missing !== undefined || !page.extract) throw new Error(`No usable Wikipedia extract for ${title}`);
  return page;
}

export async function fetchWikipediaImageSets(pages, options = {}) {
  const sets = new Map();
  const pageEntries = pages.filter(Boolean);
  if (!pageEntries.length) return sets;

  const pageSelections = await mapWithConcurrency(pageEntries, 3, async (page) => {
    const selectedSections = selectImageSections(page.extract);
    let items = [];
    try {
      items = await fetchPageMediaItems(page.title, options);
    } catch {
      items = [];
    }
    const chosen = new Map();
    for (const item of items) {
      if (!item || item.type !== 'image' || typeof item.title !== 'string' || !/^File:/i.test(item.title)) continue;
      if (item.showInGallery === false && !item.leadImage) continue;
      const sectionId = Number.parseInt(item.section_id, 10);
      if (!Number.isInteger(sectionId) || !selectedSections.has(sectionId)) continue;
      const current = chosen.get(sectionId);
      if (!current || (sectionId === 0 && item.leadImage && !current.leadImage)) {
        chosen.set(sectionId, item);
      }
    }
    if (!chosen.has(0) && page.pageimage) {
      chosen.set(0, { title: `File:${page.pageimage}`, caption: null, leadImage: true });
    }
    return { page, chosen };
  });

  const uniqueTitles = new Map();
  for (const { chosen } of pageSelections) {
    for (const item of chosen.values()) {
      uniqueTitles.set(normalizeFileKey(item.title), item.title);
    }
  }
  const assets = await fetchImageAssets([...uniqueTitles.values()], options);

  for (const { page, chosen } of pageSelections) {
    const set = new Map();
    for (const [sectionId, item] of chosen) {
      const asset = assets.get(normalizeFileKey(item.title));
      if (!asset) continue;
      const caption = itemCaption(item);
      set.set(sectionId, {
        ...asset,
        alt: caption || asset.alt || `Illustration for ${page.title}`,
      });
    }
    if (set.size) sets.set(String(page.pageid), set);
  }
  return sets;
}

function selectImageSections(extract) {
  const sections = parseWikipediaSections(extract)
    .filter((section) => !EXCLUDED_SECTIONS.has(section.title.toLowerCase()));
  return new Set(selectSections(sections).map((section) => section.index));
}

async function fetchPageMediaItems(title, options) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(String(title).replaceAll(' ', '_'))}`;
  const data = await fetchJson(url, options);
  return Array.isArray(data?.items) ? data.items : [];
}

function itemCaption(item) {
  const value = item?.caption?.text ?? item?.caption?.html ?? '';
  return truncateText(stripHtml(value), 160);
}

async function fetchImageAssets(fileTitles, options = {}) {
  const assets = new Map();
  const unique = [...new Map(fileTitles.map((title) => [normalizeFileKey(title), title])).values()];
  for (let offset = 0; offset < unique.length; offset += 20) {
    const names = unique.slice(offset, offset + 20);
    const url = new URL(API_URL);
    url.search = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      prop: 'imageinfo',
      iiprop: 'url|extmetadata',
      iiurlwidth: '960',
      titles: names.map((name) => (String(name).startsWith('File:') ? name : `File:${name}`)).join('|'),
    }).toString();
    let data;
    try {
      data = await fetchJson(url, options);
    } catch {
      continue;
    }
    for (const imagePage of data.query?.pages || []) {
      const asset = buildImageAsset(imagePage);
      if (asset) assets.set(normalizeFileKey(imagePage.title), asset);
    }
  }
  return assets;
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()));
  return results;
}

export function buildImageAsset(imagePage) {
  const info = imagePage?.imageinfo?.[0];
  if (!info) return null;
  const metadata = info.extmetadata || {};
  const license = stripHtml(metadataValue(metadata.LicenseShortName));
  const usage = stripHtml(metadataValue(metadata.UsageTerms));
  const credit = stripHtml(metadataValue(metadata.Artist));
  const url = info.thumburl || info.url;
  const pageUrl = info.descriptionurl;
  if (!url || !pageUrl || !/^https:\/\//.test(url)) return null;
  if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(pageUrl)) return null;

  let licenseUrl = metadataValue(metadata.LicenseUrl).trim();
  if (!licenseUrl && /^(?:Public domain|PD(?:-|$)|No known copyright)/i.test(license)) {
    licenseUrl = pageUrl;
  }
  if (!license || !credit || !/^https:\/\//.test(licenseUrl)) return null;
  if (!isAllowedImageLicense(license, usage, licenseUrl)) return null;

  const description = stripHtml(metadataValue(metadata.ImageDescription)) || stripHtml(metadataValue(metadata.ObjectName));
  return {
    kind: 'image',
    url,
    pageUrl,
    alt: truncateText(description, 160),
    credit,
    license,
    licenseUrl,
    width: Number.isFinite(Number(info.thumbwidth)) ? Number(info.thumbwidth) : null,
    height: Number.isFinite(Number(info.thumbheight)) ? Number(info.thumbheight) : null,
    transformations: ['Displayed as a remote thumbnail without modification'],
    reviewStatus: 'auto-published',
  };
}

export function isAllowedImageLicense(license, usage = '', licenseUrl = '') {
  const combined = `${license} ${usage}`;
  if (/\b(?:NC|ND)\b|non-?commercial|no ?deriv/i.test(combined)) return false;
  if (/^CC0\b/i.test(license)) return true;
  if (/^CC[ -]BY(?:[ -]SA)?\b/i.test(license)) return true;
  if (/^(?:Creative Commons Attribution|CC[ -]BY)/i.test(usage)) return true;
  if (/^(?:Public domain|PD(?:-|$)|No known copyright)/i.test(license)) return /^https:\/\//.test(licenseUrl);
  return false;
}

function normalizeFileKey(value) {
  return String(value || '')
    .replace(/^File:/i, '')
    .replaceAll('_', ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function metadataValue(entry) {
  return typeof entry?.value === 'string' ? entry.value : '';
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(value, limit) {
  if (!value || value.length <= limit) return value || '';
  return `${value.slice(0, limit - 1).replace(/\s+\S*$/, '')}…`;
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

export function buildWikipediaLesson(page, seed, quality, retrievedAt = new Date().toISOString(), images = null) {
  const revision = page.revisions?.[0];
  if (!revision?.revid) throw new Error(`Missing revision ID for ${page.title}`);

  const sections = parseWikipediaSections(page.extract).filter((section) => !EXCLUDED_SECTIONS.has(section.title.toLowerCase()));
  const selected = selectSections(sections);
  if (!selected.length) throw new Error(`No substantive sections for ${page.title}`);

  const pages = [];
  for (const section of selected) {
    const card = buildConciseCard(section, page.title, pages.length);
    if (!card) continue;
    const image = images && typeof images.get === 'function' ? images.get(section.index) : null;
    if (image) card.image = { ...image, alt: image.alt || `Illustration for ${page.title}` };
    pages.push(card);
    if (pages.length >= MAX_IDEA_CARDS) break;
  }
  if (!pages.length) throw new Error(`Could not paginate ${page.title}`);
  pages.forEach((card, index) => {
    card.kicker = index === 0 ? 'Overview' : `Idea ${index + 1} of ${pages.length}`;
  });
  const attachedImages = pages.map((card) => card.image).filter(Boolean);

  const recallText = pages[0].lead || firstSubstantiveParagraph(selected);
  const recallItems = buildRecallItems(pages, { lessonTitle: page.title });
  pages.push({
    kicker: 'Recall',
    title: 'Fill in the gaps',
    recall: {
      prompt: 'Without looking back, recall the missing terms from these source sentences.',
      answerLabel: 'Reveal answers',
      items: recallItems,
      revealText: recallText,
    },
  });

  const revisionUrl = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(page.title)}&oldid=${revision.revid}`;
  const imageNote = attachedImages.length
    ? ` The ${attachedImages.length === 1 ? 'source image is' : `${attachedImages.length} source images are`} shown remotely from Wikimedia Commons with their own credits and licenses.`
    : '';
  const changes = `Automatically reduced to short source-sentence cards with section headings; wording is unchanged and sentences may be excerpted from longer sections. Recall removes key terms from unchanged source sentences.${imageNote} Not independently reviewed.`;

  return {
    schemaVersion: 1,
    id: `wikipedia-${page.pageid}`,
    contentVersion: `${revision.revid}-v${PRESENTATION_VERSION}`,
    title: page.title,
    topics: [seed.topic || 'General knowledge'],
    format: 'cards',
    licenseLane: 'main',
    lessonLicense: 'CC-BY-SA-4.0',
    accent: ACCENTS[Math.abs(Number(page.pageid)) % ACCENTS.length],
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
      presentationVersion: PRESENTATION_VERSION,
      qualityClass: quality.label,
      contentHash: `sha256:${createHash('sha256').update(page.extract).digest('hex')}`,
      ...(attachedImages.length ? { assets: attachedImages } : {}),
      transformations: [
        'Retrieved plaintext with wiki section headings from the MediaWiki API',
        'Selected up to four short ideas from the introduction and early substantive sections',
        'Kept one lead sentence and at most one short supporting sentence per card without changing wording',
        'Blanked key terms in up to two unchanged source sentences for deterministic self-recall',
        ...(attachedImages.length ? [`Attached ${attachedImages.length} section image${attachedImages.length === 1 ? '' : 's'} from Wikimedia Commons with creator, license, and source metadata`] : []),
      ],
    },
    pages,
  };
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

export function buildConciseCard(section, pageTitle, index) {
  const sentences = splitSourceSentences(section.paragraphs);
  if (!sentences.length) return null;

  const preferredLeadIndex = sentences.findIndex((sentence) => sentence.length >= 30 && sentence.length <= CARD_MAX_LEAD);
  const leadIndex = preferredLeadIndex >= 0 ? preferredLeadIndex : 0;
  let lead = sentences[leadIndex];
  let excerpted = false;
  if (lead.length > CARD_MAX_LEAD) {
    const cut = lead.slice(0, CARD_MAX_LEAD - 1);
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '), cut.lastIndexOf(' '));
    lead = `${cut.slice(0, boundary > CARD_MAX_LEAD * 0.5 ? boundary : cut.length).trim().replace(/[,;:.]$/, '')}…`;
    excerpted = true;
  }

  let support = null;
  for (let i = leadIndex + 1; i < sentences.length; i += 1) {
    const candidate = sentences[i];
    if (candidate.length >= 30
      && candidate.length <= CARD_MAX_SUPPORT
      && lead.length + candidate.length <= CARD_MAX_TOTAL) {
      support = candidate;
      break;
    }
  }

  return {
    title: index === 0 ? pageTitle : section.title,
    lead,
    text: support ? [support] : [],
    sourceSection: section.title,
    excerpted: excerpted || sentences.length > (support ? 2 : 1),
  };
}

export function buildRecallItems(ideaCards, { limit = MAX_RECALL_ITEMS, lessonTitle = '' } = {}) {
  const items = [];
  const seenAnswers = new Set();
  for (const card of ideaCards) {
    if (!card?.lead || items.length >= limit) continue;
    const item = buildClozeItem(card.lead, { lessonTitle: items.length === 0 ? lessonTitle : '' });
    if (!item) continue;
    const key = item.answer.toLowerCase();
    if (seenAnswers.has(key)) continue;
    seenAnswers.add(key);
    items.push(item);
  }
  return items;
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
  return sections.map((section, index) => ({ ...section, index }));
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
    if (selected.length >= MAX_IDEA_CARDS) break;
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
  const words = pages
    .flatMap((page) => [page.lead, ...(page.text || [])].filter(Boolean))
    .join(' ')
    .split(/\s+/)
    .length;
  return Math.max(1, Math.ceil(words / 180));
}
