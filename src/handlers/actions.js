// Rovo actions. The same functions back the Rovo agent, the reusable skill,
// and the Rovo MCP server, so they return compact, self-describing JSON.
import { pageIdFrom } from '../lib/confluence.js';
import { summaryFor } from '../lib/findings.js';
import { displayNames, getUser } from '../lib/jira.js';
import { decisionRef, parseRef, truncate } from '../lib/util.js';
import { logDecision as createDecision, scanPage as scanConfluencePage } from '../services/capture.js';
import { checkText, workItemFindings } from '../services/conflicts.js';
import { decisionDetail, requireDecision, search, supersede } from '../services/decisions.js';

/** Docs show both (payload, context) and payload.context; accept either. */
function readContext(payload, context) {
  const ctx = payload?.context ?? context ?? {};
  return {
    accountId: ctx.accountId ?? ctx.principal?.accountId ?? context?.principal?.accountId ?? null,
    cloudId: ctx.cloudId ?? null,
    issueKey: ctx.jira?.issueKey ?? null,
    issueId: ctx.jira?.issueId ?? null,
    contentId: ctx.confluence?.contentId ?? null,
    contentUrl: ctx.confluence?.url ?? null,
  };
}

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** Display names for everyone listed as a decider, so results never show raw account ids. */
async function namesFor(decisions) {
  const ids = decisions.flatMap((d) => (d?.decidedBy ?? []).filter((p) => p.accountId && !p.name).map((p) => p.accountId));
  return ids.length ? displayNames(ids, 'user') : new Map();
}

function brief(d, names = new Map()) {
  return {
    ref: decisionRef(d.seq),
    title: d.title,
    statement: d.statement,
    status: d.status,
    rationale: truncate(d.rationale, 400),
    decidedAt: d.decidedAt || null,
    decidedBy: (d.decidedBy ?? []).map((p) => p.name ?? names.get(p.accountId) ?? 'Unknown user').filter(Boolean),
    tags: d.tags,
    source: d.source?.url ? { title: d.source.title, url: d.source.url } : null,
  };
}

async function safely(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error('[precedent] action failed', err?.message);
    return { ok: false, error: truncate(err?.message ?? 'Something went wrong', 300) };
  }
}

export const searchDecisions = (payload, context) =>
  safely(async () => {
    const limit = Math.min(20, Math.max(1, Number(payload?.limit) || 8));
    const { decisions, total } = await search({ query: str(payload?.query), status: str(payload?.status) || 'active', limit });
    const names = await namesFor(decisions);
    return {
      ok: true,
      total,
      decisions: decisions.map((d) => brief(d, names)),
      note: decisions.length ? undefined : 'No matching decisions. Try a broader keyword or status "all".',
    };
  });

export const getDecision = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const detail = await decisionDetail(str(payload?.decision), { cloudId: ctx.cloudId, withPeople: false });
    const d = detail.decision;
    const names = await namesFor([d]);
    return {
      ok: true,
      decision: { ...brief(d, names), alternatives: d.alternatives, quote: d.source?.quote ?? null, origin: d.origin },
      history: detail.lineage,
      linkedWorkItems: detail.links.map((l) => ({ key: l.key, relation: l.relation, url: l.url })),
    };
  });

export const checkConflicts = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const issueKey = str(payload?.issueKey) || ctx.issueKey;
    const text = str(payload?.text);
    if (!issueKey && !text) {
      return { ok: false, error: 'Give a work item key (e.g. PAY-42) or describe the proposed change in "text".' };
    }
    const result = text && !str(payload?.issueKey) ? await checkText(text) : await workItemFindings(issueKey, { mode: 'user' });
    const names = await namesFor(result.findings.map((f) => f.decision));
    return {
      ok: true,
      workItem: result.issue ? { key: result.issue.key, summary: result.issue.summary, url: result.issue.url } : null,
      checkedAgainst: result.checkedCount,
      summary: result.summary || summaryFor(result.findings, result.checkedCount),
      counts: result.counts,
      findings: result.findings.map((f) => ({
        ref: f.ref,
        relation: f.relation,
        confidence: Math.round(f.confidence * 100) / 100,
        explanation: f.explanation,
        evidence: f.evidence || undefined,
        decision: brief(f.decision, names),
      })),
    };
  });

export const logDecision = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const decision = await createDecision(
      {
        title: str(payload?.title),
        statement: str(payload?.statement),
        rationale: str(payload?.rationale),
        alternatives: str(payload?.alternatives),
        tags: str(payload?.tags),
        decidedAt: str(payload?.decidedAt),
        sourceUrl: str(payload?.sourceUrl) || ctx.contentUrl || null,
      },
      { accountId: ctx.accountId },
    );
    return { ok: true, message: `Logged ${decisionRef(decision.seq)}.`, decision: brief(decision, await namesFor([decision])) };
  });

export const supersedeDecision = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const ref = str(payload?.decision);
    if (!parseRef(ref)) return { ok: false, error: 'Say which decision to supersede, e.g. DEC-12.' };
    const { previous, next } = await supersede(
      ref,
      { title: str(payload?.newTitle), statement: str(payload?.newStatement), rationale: str(payload?.reason) },
      ctx.accountId,
    );
    const names = await namesFor([previous, next]);
    return {
      ok: true,
      message: `${decisionRef(previous.seq)} is now superseded by ${decisionRef(next.seq)}.`,
      previous: brief(previous, names),
      current: brief(next, names),
    };
  });

export const whoToAsk = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const decision = await requireDecision(str(payload?.decision));
    const detail = await decisionDetail(decision.id, { cloudId: ctx.cloudId, issueId: ctx.issueId, withPeople: true });
    const people = await Promise.all(
      (detail.whoToAsk?.people ?? []).map(async (p) => ({
        name: p.name ?? (await getUser(p.accountId, 'user'))?.name ?? null,
        accountId: p.accountId,
        reason: p.reason,
      })),
    );
    return {
      ok: true,
      decision: { ref: decisionRef(decision.seq), title: decision.title },
      people,
      teams: detail.whoToAsk?.teams ?? [],
      goals: detail.whoToAsk?.goals ?? [],
      note: people.length ? undefined : 'Teamwork Graph had no people connected to this decision.',
    };
  });

export const scanPage = (payload, context) =>
  safely(async () => {
    const ctx = readContext(payload, context);
    const pageId = pageIdFrom(str(payload?.page)) ?? ctx.contentId;
    if (!pageId) return { ok: false, error: 'Give a Confluence page URL or id, or run this from a page.' };
    const result = await scanConfluencePage(pageId, { mode: 'user', accountId: ctx.accountId });
    const names = await namesFor(result.created);
    return {
      ok: true,
      page: result.page,
      captured: result.created.map((d) => brief(d, names)),
      alreadyKnown: result.skipped,
      message: result.created.length
        ? `Captured ${result.created.length} decision(s). Explicit decision items are active; implied ones wait in the review inbox.`
        : 'No new decisions found on this page.',
    };
  });
