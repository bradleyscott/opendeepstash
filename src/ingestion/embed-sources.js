import { createHash } from 'node:crypto';
import { evaluateLessonAppropriateness } from '../../content-policy.js';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { fetchJson, fetchText } from './http.js';
import { buildCardsFromBlocks } from './web-sources.js';
import { stripHtml, truncateText } from './text.js';

export const EMBED_PRESENTATION_VERSION = 1;
const ACCENTS = ['coral', 'blue', 'green', 'violet', 'gold', 'sand'];

export const PHET_SIMS = [
  {
    slug: 'wave-interference',
    title: 'Wave Interference',
    topic: 'Physics',
    pageUrl: 'https://phet.colorado.edu/en/simulations/wave-interference',
    embedUrl: 'https://phet.colorado.edu/sims/html/wave-interference/latest/wave-interference_all.html?locale=en',
  },
];

export const YOUTUBE_CHANNELS = [
  { handle: '@NASA', topic: 'Space and Earth science' },
  { handle: '@TEDEd', topic: 'General knowledge' },
  { handle: '@3blue1brown', topic: 'Mathematics' },
  { handle: '@crashcourse', topic: 'General knowledge' },
  { handle: '@Kurzgesagt', topic: 'Science' },
  { handle: '@veritasium', topic: 'Science' },
  { handle: '@khanacademy', topic: 'General knowledge' },
  { handle: '@RNZ', topic: 'New Zealand' },
];

export const TEPAPA_QUERIES = ['kiwi', 'moa', 'treaty of waitangi'];

export async function ingestEmbedSources({ ...options } = {}) {
  const results = {
    published: [],
    skipped: [],
    index: null,
    mergedCount: 0,
  };
  for (const adapter of [ingestPhet, ingestYouTube, ingestTePapa]) {
    const result = await adapter(options);
    results.published.push(...result.published);
    results.skipped.push(...result.skipped);
    if (result.index) results.index = result.index;
    results.mergedCount = result.mergedCount;
  }
  return results;
}

export async function ingestPhet({
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  sims = PHET_SIMS,
  now = () => new Date(),
} = {}) {
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();

  for (const sim of sims) {
    try {
      const html = await fetchText(sim.pageUrl, { cacheDir, ...fetchOptions });
      const lesson = buildPhetLesson(sim, html, retrievedAt);
      const policy = evaluateLessonAppropriateness(lesson);
      if (!policy.appropriate) {
        skipped.push({ title: lesson.title, source: 'PhET', reason: `Filtered by content policy: ${policy.reason}` });
        continue;
      }
      const current = existing.find((item) => item.id === lesson.id);
      if (current && current.contentVersion === lesson.contentVersion) {
        skipped.push({ title: lesson.title, source: 'PhET', reason: 'Unchanged since last run' });
      } else {
        published.push(lesson);
      }
    } catch (error) {
      skipped.push({ title: sim.slug, source: 'PhET', reason: error.message });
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

export function buildPhetLesson(sim, html, retrievedAt = new Date().toISOString()) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const descriptionMatch = /<meta\b[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["'][^>]*>/i.exec(html)
    || /<meta\b[^>]*content=["']([\s\S]*?)["'][^>]*name=["']description["'][^>]*>/i.exec(html);
  const title = stripHtml(titleMatch?.[1]?.split('|')[0] || sim.title);
  const description = stripHtml(descriptionMatch?.[1] || '');
  if (!title || description.length < 40) throw new Error(`Could not extract PhET simulation metadata for ${sim.slug}`);
  const contentHash = `sha256:${createHash('sha256').update(html).digest('hex')}`;
  const page = {
    kicker: 'Interactive simulation',
    title,
    lead: truncateText(description, 300),
    text: [],
    embed: {
      provider: 'PhET Interactive Simulations',
      url: sim.embedUrl,
      title,
      aspectRatio: '4 / 3',
      allow: 'fullscreen',
      externalUrl: sim.pageUrl,
    },
  };
  return {
    schemaVersion: 1,
    id: `phet-${sim.slug}`,
    contentVersion: `${contentHash}-v${EMBED_PRESENTATION_VERSION}`,
    title,
    topics: [sim.topic || 'Physics'],
    format: 'interactive',
    licenseLane: 'embed',
    lessonLicense: 'CC-BY-NC-4.0',
    accent: ACCENTS[Number.parseInt(contentHash.slice(-4), 16) % ACCENTS.length],
    durationMinutes: 3,
    quality: 0.94,
    source: {
      label: `PhET Interactive Simulations — ${title}`,
      url: sim.pageUrl,
      license: 'CC BY-NC 4.0 (simulation content); GPL-2.0+ (code)',
      licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/',
      changes: 'Official PhET HTML5 simulation embedded unchanged through the provider iframe; no rehosting or modification. Noncommercial use only. Not independently reviewed.',
    },
    provenance: {
      sourceId: 'phet',
      sourceItemId: sim.slug,
      sourceRevision: contentHash,
      sourceUrl: sim.pageUrl,
      embedUrl: sim.embedUrl,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: EMBED_PRESENTATION_VERSION,
      transformations: [
        'Retrieved the allowlisted PhET simulation page for title and description',
        'Embedded the official simulation iframe without downloading, editing, or rehosting it',
      ],
    },
    pages: [page],
  };
}

export async function ingestYouTube({
  apiKey = process.env.YOUTUBE_API_KEY,
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  channels = YOUTUBE_CHANNELS,
  maxPerRun = 2,
  now = () => new Date(),
} = {}) {
  if (!apiKey) {
    return { published: [], skipped: [{ title: 'YouTube', source: 'Trusted YouTube', reason: 'Skipped: YOUTUBE_API_KEY is not set' }], index: null, mergedCount: 0 };
  }
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();
  const existingIds = new Set(existing.map((lesson) => lesson.id));

  for (const channel of channels) {
    if (published.length >= maxPerRun) break;
    try {
      const channelData = await fetchJson(youtubeUrl('channels', {
        part: 'contentDetails,snippet',
        forHandle: channel.handle,
        key: apiKey,
      }), { cacheDir, ...fetchOptions });
      const info = channelData.items?.[0];
      const uploads = info?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploads) throw new Error(`No uploads playlist for ${channel.handle}`);
      const playlist = await fetchJson(youtubeUrl('playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: uploads,
        maxResults: '5',
        key: apiKey,
      }), { cacheDir, ...fetchOptions });
      for (const item of playlist.items || []) {
        const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
        if (!videoId) continue;
        const id = `youtube-${videoId}`;
        if (existingIds.has(id)) continue;
        const snippet = item.snippet || {};
        const lesson = buildYouTubeLesson({
          channel: channel.handle,
          channelTitle: info.snippet?.title || channel.handle,
          videoId,
          title: snippet.title || 'Video',
          description: snippet.description || '',
          publishedAt: snippet.publishedAt || item.contentDetails?.videoPublishedAt,
          topic: channel.topic,
          retrievedAt,
        });
        const policy = evaluateLessonAppropriateness(lesson);
        if (!policy.appropriate) {
          skipped.push({ title: lesson.title, source: 'Trusted YouTube', reason: `Filtered by content policy: ${policy.reason}` });
          continue;
        }
        published.push(lesson);
        existingIds.add(id);
        break;
      }
    } catch (error) {
      skipped.push({ title: channel.handle, source: 'Trusted YouTube', reason: error.message });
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

function youtubeUrl(path, params) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  url.search = new URLSearchParams(params).toString();
  return url;
}

export function buildYouTubeLesson({ channel, channelTitle, videoId, title, description, publishedAt, topic, retrievedAt }) {
  const cleanTitle = stripHtml(title);
  const cleanDescription = stripHtml(description);
  const lead = truncateText(cleanDescription || `Official video from ${channelTitle}.`, 280);
  const page = {
    kicker: 'Official video',
    title: cleanTitle,
    lead,
    text: [],
    embed: {
      provider: 'YouTube',
      url: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`,
      title: cleanTitle,
      aspectRatio: '16 / 9',
      allow: 'accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share',
      externalUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    },
  };
  const contentHash = `sha256:${createHash('sha256').update(`${videoId}:${cleanTitle}:${cleanDescription}:${publishedAt || ''}`).digest('hex')}`;
  return {
    schemaVersion: 1,
    id: `youtube-${videoId}`,
    contentVersion: `${contentHash}-v${EMBED_PRESENTATION_VERSION}`,
    title: cleanTitle,
    topics: [topic || 'General knowledge'],
    format: 'video',
    licenseLane: 'embed',
    lessonLicense: 'YouTube-platform-terms',
    accent: ACCENTS[Number.parseInt(contentHash.slice(-4), 16) % ACCENTS.length],
    durationMinutes: 3,
    quality: 0.92,
    source: {
      label: `${channelTitle} — ${cleanTitle}`,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      license: 'Platform terms; official YouTube embed only',
      licenseUrl: 'https://developers.google.com/youtube/terms/developer-policies',
      changes: 'Metadata retrieved through the YouTube Data API from an allowlisted channel. The official embed is used without downloading, clipping, reuploading, transcribing, or caching video content. Not independently reviewed.',
    },
    provenance: {
      sourceId: 'trusted-youtube',
      sourceItemId: videoId,
      sourceRevision: contentHash,
      sourceUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: EMBED_PRESENTATION_VERSION,
      channel,
      channelTitle,
      publishedAt,
      transformations: [
        'Discovered video metadata through the YouTube Data API for an allowlisted channel',
        'Stored only the video ID and display metadata; no media download or transcript',
        'Embedded the official YouTube player URL',
      ],
    },
    pages: [page],
  };
}

export async function ingestTePapa({
  apiKey = process.env.TEPAPA_API_KEY,
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  queries = TEPAPA_QUERIES,
  maxPerRun = 1,
  now = () => new Date(),
} = {}) {
  if (!apiKey) {
    return { published: [], skipped: [{ title: 'Te Papa metadata', source: 'Te Papa Collections API', reason: 'Skipped: TEPAPA_API_KEY is not set' }], index: null, mergedCount: 0 };
  }
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();
  const existingIds = new Set(existing.map((lesson) => lesson.id));

  for (const query of queries) {
    if (published.length >= maxPerRun) break;
    try {
      const data = await fetchJson(`https://data.tepapa.govt.nz/collection/search?q=${encodeURIComponent(query)}&size=3`, {
        cacheDir,
        ...fetchOptions,
        headers: { ...(fetchOptions.headers || {}), 'x-api-key': apiKey, Accept: 'application/json' },
      });
      const records = extractTepapaRecords(data);
      for (const record of records) {
        const lesson = buildTepapaLesson(record, query, retrievedAt);
        if (!lesson || existingIds.has(lesson.id)) continue;
        const policy = evaluateLessonAppropriateness(lesson);
        if (!policy.appropriate) {
          skipped.push({ title: lesson.title, source: 'Te Papa Collections API', reason: `Filtered by content policy: ${policy.reason}` });
          continue;
        }
        published.push(lesson);
        existingIds.add(lesson.id);
        break;
      }
    } catch (error) {
      skipped.push({ title: query, source: 'Te Papa Collections API', reason: error.message });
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

function extractTepapaRecords(data) {
  if (Array.isArray(data)) return data;
  for (const key of ['results', 'hits', 'records', 'items', 'data']) {
    if (Array.isArray(data?.[key])) return data[key];
    if (Array.isArray(data?.[key]?.results)) return data[key].results;
  }
  return [];
}

export function buildTepapaLesson(record, query, retrievedAt) {
  const source = record?._source || record || {};
  const id = source.id || source.recordId || source.objectNumber || record.id;
  const title = stripHtml(source.title || source.name || '').trim();
  if (!id || !title) return null;
  const fields = [
    source.description,
    source.summary,
    source.production?.producer,
    source.maker,
    source.date,
    source.place,
  ].filter((value) => typeof value === 'string' && value.trim());
  const blocks = [{ type: 'heading', level: 1, text: title }, ...fields.map((text) => ({ type: 'paragraph', text: stripHtml(text) }))];
  if (blocks.filter((block) => block.type === 'paragraph' && block.text.length >= 40).length === 0) return null;
  const pages = buildCardsFromBlocks(blocks, title);
  const url = `https://collections.tepapa.govt.nz/object/${encodeURIComponent(String(id))}`;
  const contentHash = `sha256:${createHash('sha256').update(JSON.stringify({ id, title, fields })).digest('hex')}`;
  return {
    schemaVersion: 1,
    id: `tepapa-${String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    contentVersion: `${contentHash}-v${EMBED_PRESENTATION_VERSION}`,
    title,
    topics: ['Museum collections'],
    format: 'cards',
    licenseLane: 'embed',
    lessonLicense: 'CC-BY-4.0',
    accent: ACCENTS[Number.parseInt(contentHash.slice(-4), 16) % ACCENTS.length],
    durationMinutes: 1,
    quality: 0.9,
    source: {
      label: `Museum of New Zealand Te Papa Tongarewa — ${title}`,
      url,
      license: 'CC BY 4.0 (collection metadata); images excluded',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes: 'Collection metadata used for a link-only card; no collection images are reused. Metadata reduced to short source cards; not independently reviewed.',
    },
    provenance: {
      sourceId: 'tepapa-metadata',
      sourceItemId: String(id),
      sourceRevision: contentHash,
      sourceUrl: url,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: EMBED_PRESENTATION_VERSION,
      query,
      transformations: [
        'Retrieved allowlisted collection metadata through the Te Papa Collections API',
        'Used metadata only; excluded all images and media',
        'Reduced metadata text to concise source cards',
      ],
    },
    pages,
  };
}
