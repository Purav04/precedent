// Atlassian Document Format helpers (pure).
// Confluence pages and Jira descriptions/comments arrive as ADF JSON.

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'listItem',
  'taskItem',
  'decisionItem',
  'codeBlock',
  'panel',
  'rule',
  'tableRow',
  'expand',
  'nestedExpand',
  'layoutColumn',
  'mediaSingle',
]);

const INLINE_TYPES = new Set(['text', 'mention', 'inlineCard', 'emoji', 'date', 'status', 'hardBreak']);

export function parseAdf(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function inlineText(node) {
  if (!node) return '';
  switch (node.type) {
    case 'text':
      return node.text ?? '';
    case 'hardBreak':
      return '\n';
    case 'mention':
      return node.attrs?.text ? (node.attrs.text.startsWith('@') ? node.attrs.text : `@${node.attrs.text}`) : '@someone';
    case 'emoji':
      return node.attrs?.text ?? node.attrs?.shortName ?? '';
    case 'date': {
      const ts = Number(node.attrs?.timestamp);
      return Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : '';
    }
    case 'status':
      return node.attrs?.text ? `[${node.attrs.text}]` : '';
    case 'inlineCard':
    case 'blockCard':
    case 'embedCard':
      return node.attrs?.url ?? '';
    default:
      return (node.content ?? []).map(inlineText).join('');
  }
}

/**
 * Flatten ADF to readable plain text. Decision and task items are tagged so
 * the model can tell an explicit decision from prose.
 */
export function adfToText(doc) {
  const root = parseAdf(doc);
  if (!root) return '';
  const lines = [];

  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object') return;
    const { type } = node;
    if (type === 'decisionItem') {
      const state = node.attrs?.state === 'DECIDED' ? 'DECISION' : 'UNDECIDED';
      lines.push(`[${state}] ${inlineText(node).trim()}`);
      return;
    }
    if (type === 'taskItem') {
      const done = node.attrs?.state === 'DONE' ? 'x' : ' ';
      lines.push(`[${done}] ${inlineText(node).trim()}`);
      return;
    }
    if (type === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
      lines.push(`${'#'.repeat(level)} ${inlineText(node).trim()}`);
      return;
    }
    if (type === 'tableRow') {
      const cells = (node.content ?? []).map((cell) => adfToText(cell).replace(/\n+/g, ' ').trim());
      lines.push(`| ${cells.join(' | ')} |`);
      return;
    }
    if (type === 'codeBlock') {
      lines.push('```', inlineText(node), '```');
      return;
    }
    if (type === 'paragraph') {
      const text = inlineText(node).trim();
      if (text) lines.push(depth > 0 ? `${'  '.repeat(depth - 1)}- ${text}` : text);
      return;
    }
    if (type === 'rule') {
      lines.push('---');
      return;
    }
    const childDepth = type === 'bulletList' || type === 'orderedList' ? depth + 1 : depth;
    for (const child of node.content ?? []) {
      // Stray inline nodes directly under a block container.
      if (!BLOCK_TYPES.has(child.type) && INLINE_TYPES.has(child.type)) {
        const text = inlineText(child).trim();
        if (text) lines.push(text);
        continue;
      }
      walk(child, childDepth);
    }
  };

  walk(root);
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Native Confluence/Jira decision items: `/decision` in the editor. */
export function extractDecisionItems(doc, { decidedOnly = true } = {}) {
  const root = parseAdf(doc);
  const items = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'decisionItem') {
      const state = node.attrs?.state ?? 'DECIDED';
      const text = inlineText(node).trim();
      if (text && (!decidedOnly || state === 'DECIDED')) {
        items.push({ text, state, localId: node.attrs?.localId ?? null, mentions: collectMentions(node) });
      }
      return;
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(root);
  return items;
}

/** Map of "@Display Name" → accountId for every mention in the document. */
export function collectMentions(doc) {
  const root = parseAdf(doc);
  const out = {};
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'mention' && node.attrs?.id) {
      const name = String(node.attrs.text ?? '').replace(/^@/, '').trim();
      if (name) out[name] = node.attrs.id;
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(root);
  return out;
}

/**
 * Tiny ADF builder for comments. Each block is a paragraph made of segments:
 * a string, or { text, strong, em, href }.
 */
export function toAdf(blocks) {
  const segment = (seg) => {
    if (typeof seg === 'string') return { type: 'text', text: seg };
    const marks = [];
    if (seg.strong) marks.push({ type: 'strong' });
    if (seg.em) marks.push({ type: 'em' });
    if (seg.href) marks.push({ type: 'link', attrs: { href: seg.href } });
    return marks.length ? { type: 'text', text: seg.text, marks } : { type: 'text', text: seg.text };
  };
  return {
    version: 1,
    type: 'doc',
    content: blocks
      .filter((b) => b && (Array.isArray(b) ? b.length : true))
      .map((block) => {
        if (block.type === 'panel') {
          return {
            type: 'panel',
            attrs: { panelType: block.panelType ?? 'warning' },
            content: block.paragraphs.map((p) => ({ type: 'paragraph', content: [].concat(p).filter(Boolean).map(segment) })),
          };
        }
        return { type: 'paragraph', content: [].concat(block).filter(Boolean).map(segment) };
      }),
  };
}
