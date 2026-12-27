import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { evaluateLessonAppropriateness } from '../../content-policy.js';
import { readCatalogLessons, writeCatalog } from '../catalog/store.js';
import { mergeLessons } from '../catalog/merge.js';
import { fetchText } from './http.js';

export async function ingestStatsNz({
  configPath = 'content/stats-nz-series.json',
  outputDir = 'catalog',
  cacheDir = '.cache/stats-nz',
  apiKey = process.env.STATS_NZ_API_KEY,
  shardSize = 20,
  fetchOptions = {},
  write = true,
  catalogRepository = null,
} = {}) {
  const series = JSON.parse(await readFile(configPath, 'utf8'));
  const existing = catalogRepository
    ? await catalogRepository.readLessons()
    : write ? await readCatalogLessons({ outputDir }) : [];
  const published = [];
  const skipped = [];
  const retrievedAt = new Date().toISOString();

  for (const config of series) {
    try {
      validateStatsConfig(config);
      const table = await fetchStatsNzTable(config, { apiKey, cacheDir, ...fetchOptions });
      const lesson = buildStatsNzLesson(config, table, retrievedAt);
      const policy = evaluateLessonAppropriateness(lesson);
      if (!policy.appropriate) {
        skipped.push({ title: config.title || config.id, reason: `Filtered by content policy: ${policy.reason}` });
        continue;
      }
      const current = existing.find((item) => item.id === lesson.id);
      if (current && current.contentVersion === lesson.contentVersion) {
        skipped.push({ title: config.title || config.id, reason: 'Unchanged since last run' });
        continue;
      }
      published.push(lesson);
    } catch (error) {
      skipped.push({ title: config.title || config.id, reason: error.message });
    }
  }

  const merged = mergeLessons(existing, published);
  const index = published.length && (catalogRepository || write)
    ? catalogRepository
      ? await catalogRepository.publish({ lessons: merged, shardSize, generatedAt: retrievedAt })
      : await writeCatalog({ outputDir, lessons: merged, shardSize, generatedAt: retrievedAt })
    : null;
  return { published, skipped, index, mergedCount: merged.length };
}

export async function fetchStatsNzTable(config, { apiKey, cacheDir, ...options } = {}) {
  if (!apiKey) throw new Error('STATS_NZ_API_KEY is required for the Aotearoa Data Explorer API');
  const csv = await fetchText(config.dataUrl, {
    cacheDir,
    ...options,
    headers: { ...(options.headers || {}), 'Ocp-Apim-Subscription-Key': apiKey },
  });
  if (/^\s*</.test(csv)) throw new Error(`Expected CSV from Stats NZ for ${config.id}; received another response format`);
  const table = parseCsv(csv);
  return { ...table, contentHash: `sha256:${createHash('sha256').update(csv).digest('hex')}` };
}

export function parseCsv(text) {
  const records = [];
  let record = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      record.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      record.push(field);
      field = '';
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
    } else {
      field += character;
    }
  }
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  if (quoted) throw new Error('Unclosed quoted field in CSV response');
  if (records.length < 2) throw new Error('Stats NZ returned no data rows');

  const columns = uniqueColumns(records[0].map((column) => column.trim()));
  const rows = records.slice(1).map((values) => Object.fromEntries(
    columns.map((column, index) => [column, (values[index] || '').trim()]),
  ));
  return { columns, rows };
}

export function buildStatsNzLesson(config, table, retrievedAt = new Date().toISOString()) {
  const selectedRows = table.rows.slice(0, 12);
  const truncated = table.rows.length > selectedRows.length;
  const rows = selectedRows.map((row) => table.columns.map((column) => row[column]));
  const bullets = selectedRows.slice(0, 6).map((row) => table.columns
    .map((column) => row[column])
    .filter(Boolean)
    .join(' · '));
  const title = config.title;
  const description = config.description || `Selected rows from the Stats NZ table ${title}.`;
  const changes = 'This work is based on/includes Stats NZ’s data which are licensed by Stats NZ for reuse under the Creative Commons Attribution 4.0 International licence. Rows are selected and formatted automatically; not independently reviewed.';

  return {
    schemaVersion: 1,
    id: `statsnz-${slugify(config.id)}`,
    contentVersion: table.contentHash,
    title,
    topics: [config.topic || 'New Zealand'],
    format: 'interactive',
    licenseLane: 'main',
    lessonLicense: 'CC-BY-4.0',
    durationMinutes: 2,
    quality: 0.96,
    source: {
      label: `Stats NZ — ${config.tableTitle || title}`,
      url: config.sourcePageUrl || config.dataUrl,
      license: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      changes,
    },
    provenance: {
      sourceId: 'stats-nz',
      sourceItemId: config.dataflowId || config.id,
      sourceRevision: table.contentHash,
      retrievedAt,
      reviewStatus: 'auto-published',
      autoAdapted: true,
      queryUrl: config.dataUrl,
      contentHash: table.contentHash,
      returnedRowCount: table.rows.length,
      selectedRowCount: selectedRows.length,
      transformations: [
        'Retrieved a filtered csvfilewithlabels response from the Aotearoa Data Explorer API',
        'Preserved source column labels and row values',
        truncated ? 'Selected the first 12 returned rows for presentation' : 'Presented all returned rows',
        'Added a deterministic data-pattern recall prompt',
      ],
    },
    pages: [
      {
        kicker: 'Official NZ data',
        title,
        text: [description],
        dataTable: {
          caption: `${title} · Stats NZ`,
          columns: table.columns,
          rows,
          truncated,
        },
      },
      {
        kicker: 'Selected rows',
        title: 'Read each value in its original context',
        text: ['Each bullet reproduces one returned row. Source column order is preserved.'],
        bullets,
      },
      {
        kicker: 'Recall',
        title: 'What can you learn from the table?',
        recall: {
          prompt: 'Without looking back, describe one comparison or pattern from the selected data. Check whether it is supported by the rows rather than guessing a cause.',
          answerLabel: 'Compare with the first returned row',
          revealText: bullets[0],
        },
      },
    ],
  };
}

function validateStatsConfig(config) {
  for (const field of ['id', 'title', 'dataUrl']) {
    if (typeof config[field] !== 'string' || !config[field]) throw new Error(`Stats NZ series is missing ${field}`);
  }
  if (!/^https:\/\//.test(config.dataUrl)) throw new Error(`Stats NZ dataUrl must use HTTPS for ${config.id}`);
  if (!config.dataUrl.includes('format=csvfilewithlabels')) throw new Error(`Stats NZ dataUrl must request csvfilewithlabels for ${config.id}`);
}

function uniqueColumns(columns) {
  const seen = new Map();
  return columns.map((column, index) => {
    const base = column || `Column ${index + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} ${count}`;
  });
}

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
