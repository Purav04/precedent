import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adfToText, extractDecisionItems } from '../src/lib/adf.js';
import {
  descriptionAdf,
  pickIssueType,
  SAMPLE_DECISIONS,
  SAMPLE_WORK_ITEMS,
  samplePageAdf,
  sortProjectsForSample,
} from '../src/lib/sample-data.js';

let n = 0;
const ids = () => `id-${(n += 1)}`;

test('the sample page has four explicit decisions the parser picks up', () => {
  const doc = samplePageAdf(ids);
  const items = extractDecisionItems(doc);
  assert.equal(items.length, 4);
  assert.ok(items.some((i) => /Postgres/.test(i.text ?? i)));
  const text = adfToText(doc);
  assert.match(text, /weekly release train/);
  assert.match(text, /Kafka/);
  const localIds = JSON.stringify(doc).match(/"localId":"[^"]+"/g);
  assert.equal(new Set(localIds).size, localIds.length, 'localIds are unique');
});

test('sample work items and fallback decisions match the demo story', () => {
  assert.equal(SAMPLE_WORK_ITEMS.length, 6);
  assert.equal(SAMPLE_WORK_ITEMS.filter((w) => w.expect === 'conflicts').length, 3);
  assert.equal(SAMPLE_DECISIONS.filter((d) => d.status === 'pending').length, 1);
  assert.deepEqual(descriptionAdf('Hi').content[0].content[0], { type: 'text', text: 'Hi' });
});

test('pickIssueType prefers Task, then Story, never a subtask', () => {
  const t = (name, subtask = false) => ({ id: name, name, subtask });
  assert.equal(pickIssueType([t('Epic'), t('Story'), t('Task'), t('Subtask', true)]).name, 'Task');
  assert.equal(pickIssueType([t('Epic'), t('Story')]).name, 'Story');
  assert.equal(pickIssueType([t('Epic'), t('Bug')]).name, 'Bug');
  assert.equal(pickIssueType([t('Subtask', true)]), null);
});

test('software spaces are offered first for the sample work items', () => {
  const sorted = sortProjectsForSample([
    { key: 'CLSD', name: 'Commercial Legal Service Desk', type: 'service_desk' },
    { key: 'MC', name: 'Marketing Content', type: 'business' },
    { key: 'PLAT', name: 'Platform Development', type: 'software' },
    { key: 'CX', name: 'Core Experience', type: 'software' },
  ]);
  assert.deepEqual(sorted.map((p) => p.key), ['CX', 'PLAT', 'MC', 'CLSD']);
});
