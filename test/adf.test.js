import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adfToText, collectMentions, extractDecisionItems, toAdf } from '../src/lib/adf.js';

const page = {
  version: 1,
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Auth architecture review' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Attendees: ' },
        { type: 'mention', attrs: { id: 'acc-1', text: '@Priya Shah' } },
      ],
    },
    {
      type: 'decisionList',
      attrs: { localId: 'dl' },
      content: [
        {
          type: 'decisionItem',
          attrs: { localId: 'd1', state: 'DECIDED' },
          content: [
            { type: 'text', text: 'SAML SSO is Enterprise-only, approved by ' },
            { type: 'mention', attrs: { id: 'acc-1', text: '@Priya Shah' } },
          ],
        },
        { type: 'decisionItem', attrs: { localId: 'd2', state: 'UNDECIDED' }, content: [{ type: 'text', text: 'Maybe SCIM later' }] },
      ],
    },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Okta first' }] }] },
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Azure AD second' }] },
            {
              type: 'bulletList',
              content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'nested' }] }] }],
            },
          ],
        },
      ],
    },
    {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Option' }] }] },
            { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verdict' }] }] },
          ],
        },
      ],
    },
  ],
};

test('adfToText flattens structure and tags decisions', () => {
  const text = adfToText(page);
  assert.match(text, /^# Auth architecture review/);
  assert.match(text, /Attendees: @Priya Shah/);
  assert.match(text, /\[DECISION\] SAML SSO is Enterprise-only, approved by @Priya Shah/);
  assert.match(text, /\[UNDECIDED\] Maybe SCIM later/);
  assert.match(text, /- Okta first/);
  assert.match(text, /  - nested/);
  assert.match(text, /\| Option \| Verdict \|/);
});

test('adfToText accepts a JSON string and tolerates junk', () => {
  assert.equal(adfToText(JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] })), 'hi');
  assert.equal(adfToText(null), '');
  assert.equal(adfToText('not json'), '');
});

test('extractDecisionItems returns only decided items with their mentions', () => {
  const items = extractDecisionItems(page);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'SAML SSO is Enterprise-only, approved by @Priya Shah');
  assert.deepEqual(items[0].mentions, { 'Priya Shah': 'acc-1' });
  assert.equal(extractDecisionItems(page, { decidedOnly: false }).length, 2);
});

test('collectMentions maps names to account ids', () => {
  assert.deepEqual(collectMentions(page), { 'Priya Shah': 'acc-1' });
});

test('toAdf builds paragraphs, marks and panels', () => {
  const doc = toAdf([[{ text: 'Bold', strong: true }, ' plain'], { type: 'panel', panelType: 'warning', paragraphs: [[{ text: 'link', href: 'https://x' }]] }]);
  assert.equal(doc.type, 'doc');
  assert.deepEqual(doc.content[0].content[0].marks, [{ type: 'strong' }]);
  assert.equal(doc.content[1].type, 'panel');
  assert.deepEqual(doc.content[1].content[0].content[0].marks, [{ type: 'link', attrs: { href: 'https://x' } }]);
});
