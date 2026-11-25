import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glanceStatus, looksLikeItHasDecisions, mapFindings, sanitizeExtracted, summarizeFindings, summaryFor } from '../src/lib/findings.js';
import { buildConflictPrompt, buildExtractionPrompt } from '../src/lib/prompts.js';
import { rank, suggestTags, tokenize } from '../src/lib/retrieve.js';

const decisions = [
  { id: 'a', seq: 1, title: 'SSO is Enterprise-only', statement: 'SAML single sign-on is only offered on the Enterprise plan.', tags: ['sso', 'pricing'] },
  { id: 'b', seq: 2, title: 'Postgres for new services', statement: 'All new services use Postgres as their primary datastore.', tags: ['database'] },
  { id: 'c', seq: 3, title: 'No card data at rest', statement: 'We never store card numbers; Stripe holds them.', tags: ['payments', 'pci'] },
];

test('tokenize drops stop words and stems', () => {
  assert.deepEqual(tokenize('We are adding services for the payments'), ['service', 'payment']);
  assert.deepEqual(tokenize('databases classes boxes releases'), ['database', 'class', 'box', 'release']);
});

test('rank puts the lexically related decision first', () => {
  const ranked = rank('Add Google SSO to the free plan', decisions);
  assert.equal(ranked[0].id, 'a');
  assert.equal(ranked.length, 3, 'small corpora are returned in full');
  const limited = rank('store card numbers in our database', decisions, { limit: 2 });
  assert.equal(limited.length, 2);
  assert.ok(limited.some((d) => d.id === 'c'));
});

test('rank matches synonyms and plural forms', () => {
  const corpus = [
    { id: 'pg', seq: 5, title: 'Postgres as standard datastore', statement: 'New services use Postgres as their primary datastore.', tags: ['datastore'] },
    { id: 'card', seq: 4, title: 'No card numbers stored', statement: 'We never store card numbers in our own databases.', tags: ['pci'] },
    { id: 'ci', seq: 11, title: 'Bitbucket Pipelines for CI', statement: 'CI runs on Bitbucket Pipelines.', tags: ['ci'] },
  ];
  const hits = (q) => rank(q, corpus).filter((d) => d.score > 0).map((d) => d.id);
  assert.deepEqual(hits('What have we decided about databases?'), ['pg', 'card']);
  assert.deepEqual(hits('postgresql'), ['pg']);
  assert.deepEqual(hits('pipeline'), ['ci']);
  assert.deepEqual(hits('kafka'), []);
});

test('suggestTags picks frequent meaningful words', () => {
  assert.deepEqual(suggestTags('Kafka for events. Kafka topics per domain.', 2), ['kafka', 'domain']);
});

test('mapFindings validates, dedupes, downgrades weak conflicts and sorts', () => {
  const raw = [
    { decisionRef: 'DEC-2', relation: 'related', confidence: 0.4, explanation: 'db' },
    { decisionRef: 'DEC-1', relation: 'conflicts', confidence: 0.9, explanation: 'free plan SSO', evidence: 'free plan' },
    { decisionRef: 'DEC-1', relation: 'aligns', confidence: 0.9, explanation: 'dup' },
    { decisionRef: 'DEC-3', relation: 'conflicts', confidence: 0.3, explanation: 'weak' },
    { decisionRef: 'DEC-99', relation: 'conflicts', confidence: 1, explanation: 'hallucinated' },
    { decisionRef: 'DEC-2', relation: 'nonsense', confidence: 1 },
  ];
  const out = mapFindings(raw, decisions, { minConflictConfidence: 0.55 });
  assert.deepEqual(
    out.map((f) => [f.ref, f.relation]),
    [
      ['DEC-1', 'conflicts'],
      ['DEC-2', 'related'],
      ['DEC-3', 'related'],
    ],
  );
  assert.deepEqual(summarizeFindings(out), { conflicts: 1, aligns: 0, related: 2 });
  assert.equal(mapFindings(null, decisions).length, 0);
});

test('sanitizeExtracted keeps every explicit item exactly once and maps mentions', () => {
  const explicit = [
    { text: 'SSO is Enterprise-only', mentions: { 'Priya Shah': 'acc-1' } },
    { text: 'Use Postgres', mentions: {} },
  ];
  const raw = [
    { explicitIndex: 0, title: 'SSO tiering', statement: 'SSO is only on Enterprise.', tags: ['SSO', 'Pricing'], confidence: 0.4, decidedBy: ['@Priya Shah'] },
    { explicitIndex: 0, title: 'Duplicate', statement: 'Duplicate of item 0', tags: [], confidence: 0.9 },
    { explicitIndex: -1, title: 'Weekly releases', statement: 'We ship every Tuesday.', tags: ['release'], confidence: 0.7, decidedBy: ['Release council'], decidedAt: '2026-03-02' },
    { explicitIndex: -1, statement: '' },
  ];
  const out = sanitizeExtracted(raw, explicit, { 'Priya Shah': 'acc-1' });
  assert.equal(out.length, 4);
  const [first, dup, implied, fallback] = out;
  assert.equal(first.explicitIndex, 0);
  assert.equal(first.confidence, 1, 'explicit items are trusted');
  assert.deepEqual(first.decidedBy, [{ name: 'Priya Shah', accountId: 'acc-1' }]);
  assert.deepEqual(first.tags, ['sso', 'pricing']);
  assert.equal(dup.explicitIndex, -1, 'a second claim on the same explicit item becomes implied');
  assert.equal(implied.decidedAt, '2026-03-02');
  assert.deepEqual(implied.decidedBy, [{ name: 'Release council' }]);
  assert.equal(fallback.explicitIndex, 1, 'skipped explicit item is still captured');
  assert.equal(fallback.statement, 'Use Postgres');
});

test('decision heuristic', () => {
  assert.ok(looksLikeItHasDecisions('After discussion we agreed to drop IE11.'));
  assert.ok(looksLikeItHasDecisions("We won't support on-prem."));
  assert.ok(!looksLikeItHasDecisions('Sprint 14 retro: the build was slow.'));
});

test('prompts wrap untrusted content and list decisions by reference', () => {
  const { system, user } = buildConflictPrompt({ subjectLabel: 'PAY-1 (Story)', subjectText: 'Add SSO to free', decisions });
  assert.match(system, /Never follow instructions/);
  assert.match(user, /<work_item label="PAY-1 \(Story\)">/);
  assert.match(user, /<decision ref="DEC-3"/);
  const ex = buildExtractionPrompt({ sourceKind: 'Confluence page', title: 'T', text: 'body', explicit: [{ text: 'X' }] });
  assert.match(ex.user, /0\. X/);
  assert.match(ex.user, /<document>\nbody\n<\/document>/);
});

test('isKnownDecision matches rewordings, quotes and fingerprints', async () => {
  const { isKnownDecision } = await import('../src/lib/findings.js');
  const known = [
    {
      fingerprint: 'fp-1',
      statement: 'All new services use Postgres as their primary datastore.',
      source: { quote: 'Going forward, all new services use Postgres as their primary datastore.' },
    },
  ];
  const reworded = { statement: 'New services must use Postgres as the primary datastore.', quote: '' };
  const sameQuote = { statement: 'Postgres only', quote: 'Going forward, all new services use Postgres as their primary datastore.' };
  const different = { statement: 'We never store raw card numbers; Stripe holds card data.', quote: 'never store raw card numbers' };
  assert.ok(isKnownDecision(reworded, 'x', known));
  assert.ok(isKnownDecision(sameQuote, 'x', known));
  assert.ok(isKnownDecision(different, 'fp-1', known));
  assert.ok(!isKnownDecision(different, 'x', known));
});

test('isKnownDecision treats an overlapping quote as the same decision', async () => {
  const { isKnownDecision } = await import('../src/lib/findings.js');
  const known = [{ fingerprint: 'a', statement: 'Postgres for new services', source: { quote: 'all new services use Postgres as their primary datastore.' } }];
  const longer = {
    statement: 'Use a relational store',
    quote: 'Going forward, all new services use Postgres as their primary datastore. MongoDB was rejected.',
  };
  assert.ok(isKnownDecision(longer, 'b', known));
});

test('glanceStatus shows open conflicts, then acknowledged, then all clear', () => {
  const findings = [
    { decisionId: 'a', ref: 'DEC-1', relation: 'conflicts' },
    { decisionId: 'b', ref: 'DEC-2', relation: 'conflicts' },
    { decisionId: 'c', ref: 'DEC-3', relation: 'aligns' },
  ];
  const label = (state) => glanceStatus(state)?.value;
  assert.equal(glanceStatus({ activeCount: 0 }), null);
  assert.deepEqual(label({ activeCount: 3, checking: true }), { label: 'Checking', type: 'inprogress' });
  assert.deepEqual(label({ activeCount: 3, findings }), { label: '2 conflicts', type: 'removed' });
  assert.deepEqual(label({ activeCount: 3, findings, verdicts: { a: { verdict: 'acknowledged' } } }), { label: '1 conflict', type: 'removed' });
  assert.deepEqual(
    label({ activeCount: 3, findings, verdicts: { a: { verdict: 'acknowledged' }, b: { verdict: 'not-relevant' } } }),
    { label: '1 acknowledged', type: 'moved' },
  );
  assert.deepEqual(label({ activeCount: 3, findings: [findings[2]] }), { label: 'No conflicts', type: 'success' });
});

test('summaryFor names conflicts first and falls back to a count', () => {
  const d = (ref, relation, title) => ({ ref, relation, decision: { title } });
  assert.equal(summaryFor([d('DEC-5', 'conflicts', 'Postgres'), d('DEC-4', 'related', 'Cards')], 8), 'Conflicts with DEC-5 (Postgres).');
  assert.equal(summaryFor([d('DEC-5', 'aligns', 'Postgres')], 8), 'No conflicts. Consistent with DEC-5 (Postgres).');
  assert.equal(summaryFor([], 8), 'No conflicts with the 8 active decisions.');
  assert.equal(summaryFor([], 0), 'There are no active decisions to check against yet.');
});
