import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractJson, fingerprint, isoDate, normalizeTags, parseRef, safeJson, splitList, truncate } from '../src/lib/util.js';

test('parseRef accepts common decision reference forms', () => {
  assert.equal(parseRef('DEC-12'), 12);
  assert.equal(parseRef('dec 7'), 7);
  assert.equal(parseRef('#3'), 3);
  assert.equal(parseRef('42'), 42);
  assert.equal(parseRef(5), 5);
  assert.equal(parseRef('PAY-12'), null);
  assert.equal(parseRef(''), null);
  assert.equal(parseRef(null), null);
  assert.equal(parseRef(0), null);
});

test('fingerprint ignores case, punctuation and spacing', () => {
  assert.equal(fingerprint('We will use Postgres.'), fingerprint('  we WILL use   postgres '));
  assert.notEqual(fingerprint('We will use Postgres'), fingerprint('We will not use Postgres'));
});

test('extractJson finds JSON in fenced or chatty model output', () => {
  assert.deepEqual(extractJson('Sure! ```json\n{"a":1}\n``` done'), { a: 1 });
  assert.deepEqual(extractJson('prefix {"findings":[{"x":"}"}]} suffix'), { findings: [{ x: '}' }] });
  assert.deepEqual(extractJson('[1,2,3]'), [1, 2, 3]);
  assert.equal(extractJson('no json here'), null);
  assert.equal(extractJson(''), null);
});

test('list and tag helpers', () => {
  assert.deepEqual(splitList('a, b; c\n a'), ['a', 'b', 'c']);
  assert.deepEqual(splitList(['x', ' x ', 'y']), ['x', 'y']);
  assert.deepEqual(normalizeTags('Auth, Single Sign-On; x'), ['auth', 'single-sign-on']);
});

test('misc', () => {
  assert.equal(truncate('abcdef', 4), 'abc…');
  assert.equal(truncate('abc', 4), 'abc');
  assert.equal(isoDate('2026-08-03'), '2026-08-03');
  assert.equal(isoDate('2026-08-03T10:00:00Z'), '2026-08-03');
  assert.equal(isoDate('nope'), '');
  assert.deepEqual(safeJson('[1]', []), [1]);
  assert.deepEqual(safeJson('{bad', []), []);
  assert.deepEqual(safeJson(null, {}), {});
});
