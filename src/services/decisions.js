// Decision lifecycle: look up, confirm, dismiss, supersede, and describe.
import {
  activeDecisions,
  countByStatus,
  ensureSchema,
  getDecisionById,
  getDecisionBySeq,
  linksForDecision,
  listDecisions,
  recentChecks,
  updateDecision,
} from '../lib/db.js';
import { workItemUrl } from '../lib/jira.js';
import { rank } from '../lib/retrieve.js';
import * as twg from '../lib/twg.js';
import { decisionRef, isoDate, normalizeTags, parseRef, splitList, truncate } from '../lib/util.js';
import { logDecision } from './capture.js';

/** Resolve "DEC-12", "12", or a uuid. */
export async function findDecision(refOrId) {
  await ensureSchema();
  const seq = parseRef(refOrId);
  if (seq) return getDecisionBySeq(seq);
  if (/^[0-9a-f-]{36}$/i.test(String(refOrId ?? ''))) return getDecisionById(String(refOrId));
  return null;
}

export async function requireDecision(refOrId) {
  const d = await findDecision(refOrId);
  if (!d) throw new Error(`No decision found for "${refOrId}". Use a reference like DEC-12.`);
  return d;
}

export async function lineage(decision) {
  const chain = [];
  let cursor = decision;
  const seen = new Set([decision.id]);
  // Walk back to the original decision.
  while (cursor?.supersedesId && !seen.has(cursor.supersedesId) && chain.length < 20) {
    cursor = await getDecisionById(cursor.supersedesId);
    if (!cursor) break;
    seen.add(cursor.id);
    chain.unshift(cursor);
  }
  chain.push(decision);
  cursor = decision;
  // And forward to the current one.
  while (cursor?.supersededById && !seen.has(cursor.supersededById) && chain.length < 40) {
    cursor = await getDecisionById(cursor.supersededById);
    if (!cursor) break;
    seen.add(cursor.id);
    chain.push(cursor);
  }
  return chain.map((d) => ({ id: d.id, ref: decisionRef(d.seq), title: d.title, status: d.status, decidedAt: d.decidedAt }));
}

export async function decisionDetail(refOrId, { cloudId = null, issueId = null, withPeople = true } = {}) {
  const decision = await requireDecision(refOrId);
  const [chain, links, people] = await Promise.all([
    lineage(decision),
    linksForDecision(decision.id),
    withPeople ? twg.whoToAsk(decision, { cloudId, issueId }) : Promise.resolve(null),
  ]);
  // Older links were stored with the API gateway host; point them at the site.
  const siteLinks = await Promise.all(
    links.map(async (l) => (l.type === 'jira-issue' ? { ...l, url: await workItemUrl(l.key, l.url) } : l)),
  );
  return { decision: { ...decision, ref: decisionRef(decision.seq) }, lineage: chain, links: siteLinks, whoToAsk: people };
}

const SEARCH_POOL = 500;

/**
 * Keyword search. With a query, decisions are ranked with BM25 (stemmed, with
 * a few synonyms, so "databases" finds a "datastore" decision); a plain
 * substring match is the fallback for things like partial product names.
 */
export async function search({ query = '', status = 'active', limit = 10, offset = 0 } = {}) {
  await ensureSchema();
  const parsed = splitList(String(status ?? 'active').toLowerCase()).filter((s) =>
    ['active', 'pending', 'superseded', 'reversed', 'dismissed'].includes(s),
  );
  const statuses = String(status).toLowerCase() === 'all' ? [] : parsed.length ? parsed : ['active'];
  const q = String(query ?? '').trim();
  if (!q) return listDecisions({ statuses, limit, offset });

  const { decisions: pool } = await listDecisions({ statuses, limit: SEARCH_POOL });
  const hits = rank(q, pool, { limit: SEARCH_POOL }).filter((d) => d.score > 0);
  if (hits.length) {
    const page = hits.slice(offset, offset + limit).map(({ score, ...d }) => d);
    return { decisions: page, total: hits.length };
  }
  const first = await listDecisions({ statuses, query: q, limit, offset });
  if (first.decisions.length) return first;
  // Multi-word queries are ANDed; fall back to the most distinctive word.
  const longest = q.split(/\s+/).sort((a, b) => b.length - a.length)[0];
  return longest && longest !== q ? listDecisions({ statuses, query: longest, limit, offset }) : first;
}

export async function confirm(id, edits = {}, accountId = null) {
  const decision = await requireDecision(id);
  const patch = editsToPatch(edits);
  patch.status = 'active';
  if (!decision.decidedBy?.length && accountId) patch.decidedBy = [{ accountId }];
  // A confirmed change proposal supersedes its predecessor.
  if (decision.supersedesId) {
    const previous = await getDecisionById(decision.supersedesId);
    if (previous && previous.status === 'active') {
      await updateDecision(previous.id, { status: 'superseded', supersededById: decision.id });
    }
  }
  return updateDecision(decision.id, patch);
}

export async function dismiss(id) {
  const decision = await requireDecision(id);
  return updateDecision(decision.id, { status: 'dismissed' });
}

export async function edit(id, edits) {
  const decision = await requireDecision(id);
  return updateDecision(decision.id, editsToPatch(edits));
}

/**
 * Replace a decision with a new one, keeping history. `propose: true` files the
 * replacement in the review inbox instead of applying it.
 */
export async function supersede(refOrId, { title, statement, rationale, propose = false, sourceUrl = null, sourceTitle = null }, accountId) {
  const previous = await requireDecision(refOrId);
  if (previous.status !== 'active') {
    throw new Error(`${decisionRef(previous.seq)} is ${previous.status}; only active decisions can be superseded.`);
  }
  const next = await logDecision(
    {
      title: title || `${previous.title} (revised)`,
      statement,
      rationale,
      tags: previous.tags,
      supersedesId: previous.id,
      sourceUrl,
      status: propose ? 'pending' : 'active',
    },
    { accountId, sourceTitle: sourceTitle ?? (propose ? 'Change proposed from Jira' : 'Superseded in Rovo') },
  );
  if (propose) return { previous, next, proposed: true };
  await updateDecision(previous.id, { status: 'superseded', supersededById: next.id });
  return { previous: await getDecisionById(previous.id), next, proposed: false };
}

function editsToPatch(edits = {}) {
  const patch = {};
  if (edits.title) patch.title = truncate(String(edits.title).trim(), 120);
  if (edits.statement) patch.statement = truncate(String(edits.statement).trim(), 1000);
  if (edits.rationale !== undefined) patch.rationale = truncate(String(edits.rationale ?? '').trim(), 2000);
  if (edits.alternatives !== undefined) patch.alternatives = splitList(edits.alternatives).slice(0, 8);
  if (edits.tags !== undefined) patch.tags = normalizeTags(edits.tags);
  if (edits.decidedAt !== undefined) patch.decidedAt = isoDate(edits.decidedAt);
  return patch;
}

/** Numbers for the Decision Log header and insights tab. */
export async function stats() {
  await ensureSchema();
  const [counts, checks, active] = await Promise.all([countByStatus(), recentChecks(300), activeDecisions(500)]);
  // Only conflicts with decisions that still apply count; dismissed or superseded ones are history.
  const activeById = new Map(active.map((d) => [d.id, d]));
  const conflictCounts = new Map();
  let workItemsWithConflicts = 0;
  for (const check of checks) {
    const conflicts = (check.result?.findings ?? []).filter((f) => f.relation === 'conflicts' && activeById.has(f.decisionId));
    if (conflicts.length) workItemsWithConflicts += 1;
    for (const f of conflicts) conflictCounts.set(f.decisionId, (conflictCounts.get(f.decisionId) ?? 0) + 1);
  }
  const top = [...conflictCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, count]) => {
      const d = activeById.get(id);
      return { id, ref: decisionRef(d.seq), title: d.title, count };
    });
  return { counts, checkedWorkItems: checks.length, workItemsWithConflicts, mostContradicted: top };
}
