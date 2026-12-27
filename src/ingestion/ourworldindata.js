import { createHash } from 'node:crypto';
import { evaluateLessonAppropriateness } from '../../content-policy.js';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { buildConciseCard } from './cards.js';
import { fetchJson, fetchText } from './http.js';
import { buildRecallItems } from './prompts.js';
import { parseCsv } from './stats-nz.js';
import { stripHtml } from './text.js';

export const OWID_PRESENTATION_VERSION = 1;
const ACCENTS = ['coral', 'blue', 'green', 'violet', 'gold', 'sand'];
const ALLOWED_LICENSES = /^(?:CC BY 4\.0|CC0|Public domain)/i;

export const OWID_CHARTS = [
  {
    slug: 'annual-co2-emissions-per-country',
    topic: 'Climate and data',
    entities: ['World', 'China', 'United States', 'India', 'New Zealand'],
  },
  {
    slug: 'co2-emissions-per-capita',
    topic: 'Climate and data',
    entities: ['World', 'China', 'United States', 'India', 'New Zealand'],
  },
];

export async function ingestOurWorldInData({
  outputDir = 'catalog',
  cacheDir = null,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
  charts = OWID_CHARTS,
  now = () => new Date(),
} = {}) {
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = now().toISOString();

  for (const config of charts) {
    try {
      const chart = await fetchOwidChart(config, { cacheDir, ...fetchOptions });
      const lesson = buildOwidLesson(config, chart, retrievedAt);
      const policy = evaluateLessonAppropriateness(lesson);
      if (!policy.appropriate) {
        skipped.push({ title: config.slug, reason: `Filtered by content policy: ${policy.reason}` });
        continue;
      }
      const current = existing.find((item) => item.id === lesson.id);
      if (current && current.contentVersion === lesson.contentVersion) {
        skipped.push({ title: config.slug, reason: 'Unchanged since last run' });
        continue;
      }
      published.push(lesson);
    } catch (error) {
      skipped.push({ title: config.slug, reason: error.message });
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

export async function fetchOwidChart(config, options = {}) {
  const base = 'https://ourworldindata.org/grapher';
  const metadata = await fetchJson(`${base}/${config.slug}.metadata.json`, options);
  const chart = metadata?.chart;
  const columnName = Object.keys(metadata?.columns || {})[0];
  const column = columnName ? metadata.columns[columnName] : null;
  if (!chart?.title || !column) {
    throw new Error(`OWID metadata is incomplete for ${config.slug}`);
  }
  const fullMetadataUrl = column.fullMetadata || `https://api.ourworldindata.org/v1/indicators/${column.owidVariableId}.metadata.json`;
  const fullMetadata = await fetchJson(fullMetadataUrl, options);
  if (fullMetadata.nonRedistributable === true) {
    throw new Error(`OWID indicator is marked non-redistributable for ${config.slug}`);
  }
  const origins = Array.isArray(fullMetadata.origins) ? fullMetadata.origins : [];
  if (!origins.length) throw new Error(`OWID indicator has no origin metadata for ${config.slug}`);
  for (const origin of origins) {
    const name = origin?.license?.name || '';
    if (!ALLOWED_LICENSES.test(name)) {
      throw new Error(`OWID underlying license is not allowed (${name || 'missing'}) for ${config.slug}`);
    }
  }

  const csv = await fetchText(`${base}/${config.slug}.csv`, options);
  const table = parseCsv(csv);
  const valueColumn = table.columns.find((name) => !['Entity', 'Code', 'Year'].includes(name));
  if (!valueColumn) throw new Error(`OWID CSV has no value column for ${config.slug}`);

  const byEntity = new Map();
  for (const row of table.rows) {
    if (!config.entities.includes(row.Entity)) continue;
    const year = Number(row.Year);
    const value = Number(row[valueColumn]);
    if (!Number.isFinite(year) || !Number.isFinite(value)) continue;
    const current = byEntity.get(row.Entity);
    if (!current || year > current.year) byEntity.set(row.Entity, { entity: row.Entity, year, value });
  }
  const rows = config.entities
    .map((entity) => byEntity.get(entity))
    .filter(Boolean);

  return {
    chart,
    column,
    fullMetadata,
    csv,
    valueColumn,
    rows,
    contentHash: `sha256:${createHash('sha256').update(`${JSON.stringify(metadata)}${csv}`).digest('hex')}`,
    sourceUrl: `${base}/${config.slug}`,
  };
}

export function buildOwidLesson(config, chartData, retrievedAt = new Date().toISOString()) {
  const { chart, column, fullMetadata, rows, valueColumn, contentHash, sourceUrl } = chartData;
  if (!rows.length) throw new Error(`OWID chart has no rows for configured entities: ${config.slug}`);
  const unit = column.unit || column.shortUnit || '';
  const description = stripMarkdown(column.descriptionShort || column.descriptionLong || '');
  const dataNote = stripMarkdown(column.descriptionKey || column.descriptionProcessing || '');
  const citationLong = column.citationLong || chart.citation || 'Our World in Data';
  const cards = [];

  const overviewLead = stripHtml(chart.subtitle || description || chart.title);
  const overview = {
    kicker: 'Overview',
    title: chart.title,
    lead: overviewLead,
    text: description && description !== overviewLead ? [description] : [],
  };
  cards.push(overview);

  if (dataNote) {
    const additional = buildConciseCard({ title: `${chart.title} — reading the data`, paragraphs: [dataNote] }, chart.title, cards.length);
    if (additional) {
      additional.title = 'Reading the data';
      cards.push(additional);
    }
  }
  cards.forEach((card, index) => {
    card.kicker = index === 0 ? 'Overview' : `Idea ${index + 1} of ${cards.length}`;
    if (!card.title) delete card.title;
  });

  const recallItems = buildRecallItems(cards, { lessonTitle: chart.title });
  const formattedRows = rows.map((row) => [row.entity, String(row.year), formatNumber(row.value)]);
  const dataTable = {
    caption: `${chart.title}${unit ? ` · ${unit}` : ''} · ${chart.citation || 'Our World in Data'}`,
    columns: ['Entity', 'Latest year', column.titleShort || valueColumn],
    rows: formattedRows,
    truncated: false,
  };
  const bulletLines = rows.map((row) => `${row.entity} (${row.year}): ${formatNumber(row.value)}${unit ? ` ${unit}` : ''}`);

  const pages = [
    ...cards,
    {
      kicker: 'Chart data',
      title: 'Latest reported values',
      text: [`Values are selected from the Our World in Data chart “${chart.title}”. ${citationLong}`],
      bullets: bulletLines,
      dataTable,
    },
    {
      kicker: 'Recall',
      title: 'Check yourself',
      recall: {
        prompt: 'Try these checks without looking back.',
        answerLabel: 'Reveal answers',
        items: recallItems,
        revealText: cards[0].lead,
      },
    },
  ];

  const originNames = [...new Set((fullMetadata.origins || []).map((origin) => origin.title || origin.producer).filter(Boolean))];
  const changes = `Based on data and metadata from Our World in Data (${chart.title}), with underlying data from ${originNames.join(', ') || 'the cited providers'}. Values were selected for configured entities and reformatted into a table; wording is unchanged and sentences may be excerpted. Automatically adapted; not independently reviewed.`;

  return {
    schemaVersion: 1,
    id: `owid-${config.slug}`,
    contentVersion: `${contentHash}-v${OWID_PRESENTATION_VERSION}`,
    title: chart.title,
    topics: [config.topic || 'Climate and data'],
    format: 'interactive',
    licenseLane: 'main',
    lessonLicense: 'CC-BY-4.0',
    accent: ACCENTS[Number.parseInt(contentHash.slice(-4), 16) % ACCENTS.length],
    durationMinutes: 2,
    quality: 0.96,
    source: {
      label: `Our World in Data — ${chart.title}`,
      url: chart.originalChartUrl || sourceUrl,
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes,
    },
    provenance: {
      sourceId: 'ourworldindata',
      sourceItemId: config.slug,
      sourceRevision: contentHash,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      presentationVersion: OWID_PRESENTATION_VERSION,
      sourceUrl: chart.originalChartUrl || sourceUrl,
      contentHash,
      originalCitation: citationLong,
      transformations: [
        'Retrieved the grapher CSV and metadata from Our World in Data',
        'Checked underlying origin licenses and non-redistributable flags before use',
        'Selected the latest available row for configured entities',
        'Formatted raw values into a deterministic data table without generating trends',
        'Added deterministic fill-in-the-gap and source-matching self-checks',
      ],
    },
    pages,
  };
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}

function stripMarkdown(value) {
  return stripHtml(String(value || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#]/g, ' '));
}
