import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStatsNzLesson, fetchStatsNzTable, parseCsv } from '../src/ingestion/stats-nz.js';

const csv = 'Area,Year,Value,Note\n"Northland, including islands",2018,123.4,"Contains, comma"\nAuckland,2018,234.5,"Quoted ""value"""\n';
const config = {
  id: 'forestry-test',
  title: 'Forestry in two regions',
  tableTitle: 'Forestry by Regional Council',
  description: 'Official test data.',
  topic: 'New Zealand environment',
  dataflowId: 'AGR_AGR_001',
  dataUrl: 'https://api.data.stats.govt.nz/rest/data/STATSNZ,AGR_AGR_001,1.0/all?format=csvfilewithlabels',
  sourcePageUrl: 'https://www.stats.govt.nz/tools/aotearoa-data-explorer/',
};

test('parses quoted CSV fields and escaped quotes', () => {
  const table = parseCsv(csv);
  assert.deepEqual(table.columns, ['Area', 'Year', 'Value', 'Note']);
  assert.equal(table.rows[0].Area, 'Northland, including islands');
  assert.equal(table.rows[1].Note, 'Quoted "value"');
});

test('requires a server-side Stats NZ subscription key', async () => {
  await assert.rejects(fetchStatsNzTable(config, {}), /STATS_NZ_API_KEY is required/);
});

test('builds a data lesson with Stats NZ attribution and no generated trend', () => {
  const lesson = buildStatsNzLesson(config, { ...parseCsv(csv), contentHash: 'sha256:test' }, '2026-12-26T00:00:00.000Z');
  assert.equal(lesson.id, 'statsnz-forestry-test');
  assert.equal(lesson.licenseLane, 'main');
  assert.equal(lesson.pages[0].dataTable.rows.length, 2);
  assert.equal(lesson.pages[0].dataTable.rows[0][0], 'Northland, including islands');
  assert.match(lesson.source.changes, /This work is based on\/includes Stats NZ’s data/);
  assert.equal(lesson.provenance.queryUrl, config.dataUrl);
  assert.equal(lesson.pages.at(-1).recall.revealText, 'Northland, including islands · 2018 · 123.4 · Contains, comma');
});

test('caps data tables at twelve rows', () => {
  const table = parseCsv(`Area,Year,Value\n${Array.from({ length: 20 }, (_, index) => `Area ${index},2018,${index}`).join('\n')}`);
  const lesson = buildStatsNzLesson(config, { ...table, contentHash: 'sha256:test' });
  assert.equal(lesson.pages[0].dataTable.rows.length, 12);
  assert.equal(lesson.pages[0].dataTable.truncated, true);
});
