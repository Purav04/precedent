// Conflict detection: work item (or free text) x active decisions.
import { toAdf } from '../lib/adf.js';
import {
  activeDecisions,
  corpusVersion,
  ensureSchema,
  getCheck,
  getDecisionsByIds,
  getVerdicts,
  putCheck,
  removeLinksForTarget,
  setNotified,
  upsertLink,
} from '../lib/db.js';
import { mapFindings, summarizeFindings } from '../lib/findings.js';
import { addComment, getIssue, issueSubjectText } from '../lib/jira.js';
import { callTool } from '../lib/llm.js';
import { buildConflictPrompt, REPORT_FINDINGS_TOOL } from '../lib/prompts.js';
import { enqueue } from '../lib/jobs.js';
import { rank } from '../lib/retrieve.js';
import { getJob, getSettings, setJob } from '../lib/settings.js';
import { now, sha, truncate } from '../lib/util.js';

const CANDIDATE_LIMIT = 40;

/** Core judge. Returns findings referencing decision ids. */
export async function judge({ subjectLabel, subjectText, decisions, settings, candidateLimit = CANDIDATE_LIMIT }) {
  if (!decisions.length) {
    return { findings: [], counts: summarizeFindings([]), checkedCount: 0, consideredCount: 0, summary: '', model: null, checkedAt: now() };
  }
  const candidates = rank(subjectText, decisions, { limit: candidateLimit });
  const { data, model } = await callTool({
    tier: 'smart',
    tool: REPORT_FINDINGS_TOOL,
    maxTokens: 3000,
    ...buildConflictPrompt({ subjectLabel, subjectText, decisions: candidates }),
  });
  const findings = mapFindings(data?.findings, candidates, { minConflictConfidence: settings.minConflictConfidence });
  return {
    findings,
    counts: summarizeFindings(findings),
    checkedCount: decisions.length,
    consideredCount: candidates.length,
    summary: truncate(String(data?.summary ?? ''), 400),
    model,
    checkedAt: now(),
  };
}

const subjectKeyFor = (issueId) => `jira:${issueId}`;

/**
 * Check a Jira work item, using the cache when neither the work item nor the
 * set of active decisions has changed.
 */
export async function checkWorkItem(issueIdOrKey, { mode = 'app', force = false } = {}) {
  await ensureSchema();
  const issue = await getIssue(issueIdOrKey, mode);
  const subjectKey = subjectKeyFor(issue.id);
  const subjectText = issueSubjectText(issue);
  const contentHash = sha(subjectText);
  const [version, cached, settings] = await Promise.all([corpusVersion(), getCheck(subjectKey), getSettings()]);

  if (!force && cached?.result && cached.contentHash === contentHash && cached.corpusVersion === version) {
    return { issue, subjectKey, result: cached.result, cached: true, notified: cached.notified ?? [] };
  }

  const decisions = await activeDecisions();
  const result = await judge({ subjectLabel: `${issue.key} (${issue.type})`, subjectText, decisions, settings });
  await putCheck({ subjectKey, subjectLabel: `${issue.key}: ${truncate(issue.summary, 200)}`, contentHash, corpusVersion: version, result });

  // Keep decision -> work item links in sync for the Decision Log detail view.
  await removeLinksForTarget('jira-issue', issue.id);
  for (const f of result.findings) {
    await upsertLink({
      decisionId: f.decisionId,
      targetType: 'jira-issue',
      targetId: issue.id,
      targetKey: issue.key,
      targetUrl: issue.url,
      relation: f.relation,
    });
  }
  return { issue, subjectKey, result, cached: false, notified: cached?.notified ?? [] };
}

/** Free-text check for Rovo and MCP ("does this plan conflict with anything?"). */
export async function checkText(text, { label = 'Proposed work' } = {}) {
  await ensureSchema();
  const [decisions, settings] = await Promise.all([activeDecisions(), getSettings()]);
  const result = await judge({ subjectLabel: label, subjectText: String(text ?? ''), decisions, settings, candidateLimit: 30 });
  return hydrate(result, {});
}

/** Attach decision details and per-subject verdicts to stored findings. */
export async function hydrate(result, verdicts = {}) {
  const findings = result?.findings ?? [];
  const decisions = await getDecisionsByIds([...new Set(findings.map((f) => f.decisionId))]);
  const byId = new Map(decisions.map((d) => [d.id, d]));
  return {
    ...result,
    findings: findings
      .filter((f) => byId.has(f.decisionId))
      // A decision superseded since the check no longer applies.
      .filter((f) => byId.get(f.decisionId).status === 'active')
      .map((f) => ({ ...f, decision: byId.get(f.decisionId), verdict: verdicts[f.decisionId] ?? null })),
  };
}

export async function workItemFindings(issueIdOrKey, opts) {
  const out = await checkWorkItem(issueIdOrKey, opts);
  const verdicts = await getVerdicts(out.subjectKey);
  return { issue: out.issue, subjectKey: out.subjectKey, cached: out.cached, ...(await hydrate(out.result, verdicts)) };
}

const JOB_STALE_MS = 3 * 60 * 1000;

/**
 * What the issue panel should show right now. Serves the cache when it is
 * fresh; otherwise queues a check and returns the previous result (if any)
 * with status "checking" so the panel can poll.
 */
export async function panelState(issueIdOrKey, { force = false } = {}) {
  await ensureSchema();
  const issue = await getIssue(issueIdOrKey, 'user');
  const subjectKey = subjectKeyFor(issue.id);
  const contentHash = sha(issueSubjectText(issue));
  const [version, cached, verdicts, job] = await Promise.all([
    corpusVersion(),
    getCheck(subjectKey),
    getVerdicts(subjectKey),
    getJob(subjectKey),
  ]);
  const brief = { id: issue.id, key: issue.key, summary: issue.summary, url: issue.url };
  const activeCount = Number(String(version).split(':')[0]) || 0;

  if (activeCount === 0) {
    return { status: 'ready', issue: brief, activeCount, result: { findings: [], counts: summarizeFindings([]), checkedCount: 0 } };
  }

  const result = cached?.result ? await hydrate(cached.result, verdicts) : null;
  const fresh = cached?.result && cached.contentHash === contentHash && cached.corpusVersion === version;
  const running = job?.status === 'running' && Date.now() - (job.at ?? 0) < JOB_STALE_MS;

  if (fresh && !force && !running) return { status: 'ready', issue: brief, activeCount, result };

  if (!running) {
    await setJob(subjectKey, { status: 'running' });
    await enqueue({ type: 'check-issue', issueId: issue.id, force: Boolean(force) });
  }
  return { status: 'checking', issue: brief, activeCount, result };
}

/**
 * Cheap state for the collapsed work item section (Jira dynamic properties).
 * Reads the cached check; when there is none yet, queues one so the next
 * view has a result.
 */
export async function glanceState(issueId) {
  await ensureSchema();
  const subjectKey = subjectKeyFor(issueId);
  const [version, cached, verdicts, job] = await Promise.all([
    corpusVersion(),
    getCheck(subjectKey),
    getVerdicts(subjectKey),
    getJob(subjectKey),
  ]);
  const activeCount = Number(String(version).split(':')[0]) || 0;
  if (!activeCount) return { activeCount, findings: null, verdicts };
  const running = job?.status === 'running' && Date.now() - (job.at ?? 0) < JOB_STALE_MS;
  if (!cached?.result) {
    if (!running) {
      await setJob(subjectKey, { status: 'running' });
      await enqueue({ type: 'check-issue', issueId: String(issueId), force: false });
    }
    return { activeCount, findings: null, verdicts, checking: true };
  }
  const { findings } = await hydrate(cached.result, verdicts);
  return { activeCount, findings, verdicts, checking: running };
}

/**
 * Trigger path: check, then comment once per newly found conflict when the
 * team has auto-comment switched on.
 */
export async function checkAndNotify(issueId, { force = false } = {}) {
  const out = await checkWorkItem(issueId, { mode: 'app', force });
  const settings = await getSettings();
  const conflicts = out.result.findings.filter((f) => f.relation === 'conflicts');
  const fresh = conflicts.filter((f) => !out.notified.includes(f.decisionId));
  if (!settings.autoComment || !fresh.length) return { ...out, commented: false };

  const decisions = await getDecisionsByIds(fresh.map((f) => f.decisionId));
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const blocks = [
    [{ text: 'Precedent: ', strong: true }, `this work item may conflict with ${fresh.length === 1 ? 'an earlier decision' : `${fresh.length} earlier decisions`}.`],
  ];
  for (const f of fresh) {
    const d = byId.get(f.decisionId);
    if (!d) continue;
    blocks.push({
      type: 'panel',
      panelType: 'warning',
      paragraphs: [
        [{ text: `${f.ref} · ${d.title}`, strong: true }, d.decidedAt ? ` (decided ${d.decidedAt})` : ''],
        [f.explanation],
        d.source?.url ? [{ text: `Source: ${d.source.title ?? 'original discussion'}`, href: d.source.url }] : null,
      ].filter(Boolean),
    });
  }
  blocks.push([{ text: 'Expand Precedent in this work item\'s right-hand column to acknowledge it, or propose changing the decision.', em: true }]);

  await addComment(out.issue.id, toAdf(blocks), 'app');
  await setNotified(out.subjectKey, [...new Set([...out.notified, ...fresh.map((f) => f.decisionId)])]);
  return { ...out, commented: true };
}
