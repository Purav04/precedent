// Capture: turn Confluence pages, Jira comments and chat into decisions.
import { adfToText, collectMentions, extractDecisionItems } from '../lib/adf.js';
import { getPage } from '../lib/confluence.js';
import { decisionsBySource, ensureSchema, insertDecision } from '../lib/db.js';
import { isKnownDecision, looksLikeItHasDecisions, sanitizeExtracted } from '../lib/findings.js';
import { getComment, getIssue } from '../lib/jira.js';
import { callTool } from '../lib/llm.js';
import { buildExtractionPrompt, RECORD_DECISIONS_TOOL } from '../lib/prompts.js';
import { suggestTags } from '../lib/retrieve.js';
import { getScannedVersion, getSettings, setScannedVersion } from '../lib/settings.js';
import { fingerprint, isoDate, normalizeTags, splitList, truncate } from '../lib/util.js';

async function extract({ sourceKind, title, text, explicit, mentions }) {
  if (!explicit.length && (!text.trim() || !looksLikeItHasDecisions(text))) return [];
  try {
    const { data } = await callTool({
      tier: 'smart',
      tool: RECORD_DECISIONS_TOOL,
      maxTokens: 6000,
      ...buildExtractionPrompt({ sourceKind, title, text, explicit }),
    });
    return sanitizeExtracted(data?.decisions, explicit, mentions);
  } catch (err) {
    // Without the model we still keep the decisions people wrote explicitly.
    console.error('[precedent] extraction failed, keeping explicit items only', err?.message);
    return sanitizeExtracted([], explicit, mentions);
  }
}

async function store(candidates, { source, origin, autoConfirmExplicit, createdBy, fallbackDecidedAt }) {
  const created = [];
  let skipped = 0;
  // Includes dismissed decisions, so a rescan never resurfaces them.
  const known = await decisionsBySource(source.type, source.id);
  for (const c of candidates) {
    const isExplicit = c.explicitIndex >= 0;
    const fp = fingerprint(isExplicit ? c.explicitText : c.statement);
    if (isKnownDecision(c, fp, known)) {
      skipped += 1;
      continue;
    }
    const record = await insertDecision({
      title: c.title,
      statement: c.statement,
      rationale: c.rationale,
      alternatives: c.alternatives,
      tags: c.tags.length ? c.tags : suggestTags(`${c.title} ${c.statement}`),
      status: isExplicit && autoConfirmExplicit ? 'active' : 'pending',
      origin: isExplicit ? origin.explicit : origin.implied,
      confidence: c.confidence,
      decidedBy: c.decidedBy,
      decidedAt: c.decidedAt || fallbackDecidedAt || '',
      source: { ...source, quote: c.quote },
      fingerprint: fp,
      createdBy,
    });
    if (record) {
      created.push(record);
      known.push(record);
    }
  }
  return { created, skipped };
}

/** Scan one Confluence page. Safe to call repeatedly: dedupes by fingerprint. */
export async function scanPage(
  pageId,
  { mode = 'app', accountId = null, respectWatchList = false, actAs = [], skipUnchanged = false } = {},
) {
  await ensureSchema();
  const page = await getPage(pageId, mode, { actAs: [accountId, ...actAs] });
  if (page.status && page.status !== 'current') return { page: summarizePage(page), created: [], skipped: 0, reason: 'not-current' };
  if (skipUnchanged && page.version != null && (await getScannedVersion(page.id)) === page.version) {
    return { page: summarizePage(page), created: [], skipped: 0, reason: 'unchanged' };
  }

  const settings = await getSettings();
  if (respectWatchList && settings.watchedSpaceIds.length && !settings.watchedSpaceIds.includes(String(page.spaceId))) {
    return { page: summarizePage(page), created: [], skipped: 0, reason: 'space-not-watched' };
  }

  const text = adfToText(page.adf);
  const explicit = extractDecisionItems(page.adf);
  const mentions = collectMentions(page.adf);

  const candidates = await extract({ sourceKind: 'Confluence page', title: page.title, text, explicit, mentions });
  const result = await store(candidates, {
    source: { type: 'confluence-page', id: page.id, url: page.url, title: page.title },
    origin: { explicit: 'confluence-decision', implied: 'ai-extracted' },
    autoConfirmExplicit: settings.autoConfirmNative,
    createdBy: accountId ?? page.versionAuthorId ?? page.authorId,
    fallbackDecidedAt: isoDate(page.createdAt),
  });
  if (page.version != null) await setScannedVersion(page.id, page.version);
  return { page: summarizePage(page), explicitCount: explicit.length, ...result };
}

const summarizePage = (page) => ({ id: page.id, title: page.title, url: page.url, spaceId: page.spaceId });

/** Capture "we decided…" from a Jira comment into the review inbox. */
export async function captureComment(issueId, commentId) {
  await ensureSchema();
  const [issue, comment] = await Promise.all([getIssue(issueId, 'app'), getComment(issueId, commentId, 'app')]);
  const explicit = extractDecisionItems(comment.body);
  if (!explicit.length && !looksLikeItHasDecisions(comment.text)) return { created: [], skipped: 0, reason: 'no-signal' };
  const mentions = collectMentions(comment.body);
  if (comment.authorName && comment.authorId) mentions[comment.authorName] = comment.authorId;

  const candidates = await extract({
    sourceKind: `Jira comment on ${issue.key} "${truncate(issue.summary, 120)}"`,
    title: `${issue.key} comment`,
    text: comment.text,
    explicit,
    mentions,
  });
  const settings = await getSettings();
  return store(candidates, {
    source: {
      type: 'jira-comment',
      id: `${issue.id}:${comment.id}`,
      url: issue.url ? `${issue.url}?focusedCommentId=${comment.id}` : '',
      title: `${issue.key}: ${truncate(issue.summary, 200)}`,
    },
    origin: { explicit: 'jira-decision', implied: 'ai-extracted' },
    autoConfirmExplicit: settings.autoConfirmNative,
    createdBy: comment.authorId,
    fallbackDecidedAt: isoDate(comment.created),
  });
}

/** A decision logged directly by a person (Rovo chat, MCP, or the UI). */
export async function logDecision(input, { accountId = null, sourceUrl = null, sourceTitle = null } = {}) {
  await ensureSchema();
  const title = truncate(String(input.title ?? '').trim(), 120);
  const statement = truncate(String(input.statement ?? '').trim(), 1000);
  if (!title || !statement) throw new Error('A decision needs a title and a statement.');
  const tags = normalizeTags(input.tags);
  return insertDecision({
    title,
    statement,
    rationale: truncate(String(input.rationale ?? '').trim(), 2000),
    alternatives: splitList(input.alternatives).slice(0, 8),
    tags: tags.length ? tags : suggestTags(`${title} ${statement} ${input.rationale ?? ''}`),
    status: input.status === 'pending' ? 'pending' : 'active',
    origin: 'manual',
    confidence: 1,
    decidedBy: accountId ? [{ accountId }] : [],
    decidedAt: isoDate(input.decidedAt) || isoDate(Date.now()),
    source: {
      type: input.sourceUrl || sourceUrl ? 'link' : 'chat',
      id: null,
      url: input.sourceUrl || sourceUrl || null,
      title: sourceTitle ?? (input.sourceUrl ? 'Linked source' : 'Logged in Rovo'),
      quote: statement,
    },
    fingerprint: fingerprint(statement),
    supersedesId: input.supersedesId ?? null,
    createdBy: accountId,
  });
}

export const pageDecisions = (pageId) => decisionsBySource('confluence-page', pageId);
