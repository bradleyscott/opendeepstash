import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLesson } from '../catalog-schema.js';
import { buildOwidLesson, fetchOwidChart } from '../src/ingestion/ourworldindata.js';

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

function textResponse(text, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

const metadata = {
  chart: {
    title: 'Annual CO₂ emissions',
    subtitle: 'Carbon dioxide emissions from fossil fuels and industry.',
    citation: 'Global Carbon Budget (2026)',
    originalChartUrl: 'https://ourworldindata.org/grapher/annual-co2-emissions',
  },
  columns: {
    'Annual CO₂ emissions': {
      titleShort: 'Annual CO₂ emissions',
      descriptionShort: 'Annual total emissions measured in tonnes.',
      descriptionKey: '- This data is based on territorial emissions. - International aviation is not included.',
      unit: 'tonnes',
      citationLong: 'Global Carbon Budget (2026) with processing by Our World in Data.',
      fullMetadata: 'https://api.ourworldindata.org/v1/indicators/1.metadata.json',
    },
  },
};

test('builds a valid OWID data lesson with mixed recall checks', () => {
  const lesson = buildOwidLesson({ slug: 'test-chart', topic: 'Climate and data' }, {
    chart: metadata.chart,
    column: metadata.columns['Annual CO₂ emissions'],
    fullMetadata: { origins: [{ title: 'Global Carbon Budget' }] },
    rows: [
      { entity: 'World', year: 2025, value: 38995104000 },
      { entity: 'New Zealand', year: 2025, value: 31039542 },
    ],
    valueColumn: 'Annual CO₂ emissions',
    contentHash: 'sha256:abc123',
    sourceUrl: 'https://ourworldindata.org/grapher/test-chart',
  }, '2026-12-27T00:00:00.000Z');
  assert.equal(lesson.id, 'owid-test-chart');
  assert.equal(lesson.licenseLane, 'main');
  assert.equal(lesson.provenance.sourceId, 'ourworldindata');
  assert.equal(lesson.source.license, 'CC BY 4.0');
  assert.match(lesson.source.changes, /Our World in Data/);
  assert.ok(lesson.pages.some((page) => page.dataTable));
  const recall = lesson.pages.at(-1).recall.items;
  assert.ok(recall.some((item) => item.type === 'cloze'));
  assert.ok(recall.some((item) => item.type === 'choice'));
  assert.deepEqual(validateLesson(lesson), []);
});

test('rejects OWID indicators with a non-redistributable flag or incompatible license', async () => {
  const csv = 'Entity,Code,Year,Annual CO₂ emissions\nWorld,OWID_WRL,2025,100\nNew Zealand,NZL,2025,10\n';
  const fetchFor = (full) => async (input) => {
    const url = String(input);
    if (url.endsWith('.metadata.json') && url.includes('/grapher/')) return jsonResponse(metadata);
    if (url.includes('/v1/indicators/')) return jsonResponse(full);
    if (url.endsWith('.csv')) return textResponse(csv);
    return jsonResponse({}, 404);
  };
  await assert.rejects(fetchOwidChart({ slug: 'test', entities: ['World', 'New Zealand'] }, {
    cacheDir: null,
    fetchImpl: fetchFor({ nonRedistributable: true, origins: [] }),
    sleepImpl: async () => {},
  }), /non-redistributable/);
  await assert.rejects(fetchOwidChart({ slug: 'test', entities: ['World', 'New Zealand'] }, {
    cacheDir: null,
    fetchImpl: fetchFor({
      nonRedistributable: false,
      origins: [{ title: 'Source', license: { name: 'CC BY-NC 4.0' } }],
    }),
    sleepImpl: async () => {},
  }), /not allowed/);
});

test('selects the latest row for configured entities from an allowed OWID chart', async () => {
  const csv = [
    'Entity,Code,Year,Annual CO₂ emissions',
    'World,OWID_WRL,2023,90',
    'World,OWID_WRL,2025,100',
    'New Zealand,NZL,2024,9',
    'New Zealand,NZL,2025,10',
    'China,CHN,2025,200',
  ].join('\n');
  const data = await fetchOwidChart({ slug: 'test', entities: ['World', 'New Zealand'] }, {
    cacheDir: null,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('/grapher/') && url.endsWith('.metadata.json')) return jsonResponse(metadata);
      if (url.includes('/v1/indicators/')) {
        return jsonResponse({ nonRedistributable: false, origins: [{ title: 'Source', license: { name: 'CC BY 4.0' } }] });
      }
      if (url.endsWith('.csv')) return textResponse(csv);
      return jsonResponse({}, 404);
    },
    sleepImpl: async () => {},
  });
  assert.deepEqual(data.rows, [
    { entity: 'World', year: 2025, value: 100 },
    { entity: 'New Zealand', year: 2025, value: 10 },
  ]);
});
