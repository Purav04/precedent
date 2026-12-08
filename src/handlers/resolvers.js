// UI Kit resolvers for the issue panel, Decision Log and Confluence byline.
import ResolverModule from '@forge/resolver';
import { listSpaces, pageIdFrom } from '../lib/confluence.js';
import { ensureSchema, getDecisionsByIds, setVerdict } from '../lib/db.js';
import { enqueue } from '../lib/jobs.js';
import { getJob, getSettings, saveSettings, setJob } from '../lib/settings.js';
import * as twg from '../lib/twg.js';
import { decisionRef } from '../lib/util.js';
import { logDecision, pageDecisions } from '../services/capture.js';
import { panelState } from '../services/conflicts.js';
import * as decisions from '../services/decisions.js';
import { loadSample, removeSample, sampleOptions, sampleStatus } from '../services/sample.js';

// With "type": "module" the bundler hands back module.exports for a CJS default import.
const Resolver = typeof ResolverModule === 'function' ? ResolverModule : ResolverModule.default;
const resolver = new Resolver();

const withRef = (d) => (d ? { ...d, ref: decisionRef(d.seq) } : d);

function define(name, fn) {
  resolver.define(name, async (req) => {
    try {
      return { ok: true, data: await fn(req.payload ?? {}, req.context ?? {}) };
    } catch (err) {
      console.error(`[precedent] resolver ${name} failed`, err?.message);
      return { ok: false, error: err?.message ?? 'Something went wrong' };
    }
  });
}

const issueIdFrom = (context) => context.extension?.issue?.id ?? null;
const contentIdFrom = (context) => context.extension?.content?.id ?? null;

// --- Jira issue panel -------------------------------------------------------

define('issue.state', async ({ force }, context) => panelState(issueIdFrom(context), { force: Boolean(force) }));

define('issue.verdict', async ({ decisionId, verdict }, context) => {
  await ensureSchema();
  const allowed = ['acknowledged', 'not-relevant', null];
  if (!allowed.includes(verdict ?? null)) throw new Error('Unknown verdict');
  await setVerdict(`jira:${issueIdFrom(context)}`, decisionId, verdict ?? null, context.accountId);
  return { decisionId, verdict: verdict ?? null };
});

define('issue.proposeChange', async ({ decisionId, title, statement, rationale }, context) => {
  const issue = context.extension?.issue ?? {};
  const out = await decisions.supersede(
    decisionId,
    {
      title,
      statement,
      rationale,
      propose: true,
      sourceUrl: context.siteUrl && issue.key ? `${context.siteUrl}/browse/${issue.key}` : null,
      sourceTitle: issue.key ? `Change proposed from ${issue.key}` : 'Change proposed from Jira',
    },
    context.accountId,
  );
  return { proposal: withRef(out.next), previous: withRef(out.previous) };
});

define('decision.whoToAsk', async ({ decisionId }, context) => {
  const decision = await decisions.requireDecision(decisionId);
  return twg.whoToAsk(decision, { cloudId: context.cloudId, issueId: issueIdFrom(context) });
});

// --- Decision Log -----------------------------------------------------------

define('log.list', async ({ query, status, offset }) => {
  const { decisions: list, total } = await decisions.search({ query, status: status || 'active', limit: 20, offset });
  // Change proposals say which decision they would replace.
  const previousIds = [...new Set(list.map((d) => d.supersedesId).filter(Boolean))];
  const previous = new Map((previousIds.length ? await getDecisionsByIds(previousIds) : []).map((d) => [d.id, d]));
  const replaces = (d) => {
    const p = previous.get(d.supersedesId);
    return p ? { ref: decisionRef(p.seq), title: p.title, statement: p.statement } : null;
  };
  return { decisions: list.map((d) => ({ ...withRef(d), replaces: replaces(d) })), total };
});

define('log.detail', async ({ id }, context) => decisions.decisionDetail(id, { cloudId: context.cloudId }));

define('log.confirm', async ({ id, edits }, context) => withRef(await decisions.confirm(id, edits, context.accountId)));

define('log.dismiss', async ({ id }) => withRef(await decisions.dismiss(id)));

define('log.edit', async ({ id, edits }) => withRef(await decisions.edit(id, edits)));

define('log.supersede', async ({ id, title, statement, rationale }, context) => {
  const out = await decisions.supersede(id, { title, statement, rationale }, context.accountId);
  return { previous: withRef(out.previous), next: withRef(out.next) };
});

define('log.create', async (input, context) => withRef(await logDecision(input, { accountId: context.accountId, sourceTitle: 'Logged in Precedent' })));

define('log.stats', async () => decisions.stats());

define('settings.get', async () => {
  const [settings, spaces] = await Promise.all([getSettings(), listSpaces('user').catch(() => [])]);
  return { settings, spaces };
});

define('settings.save', async (patch) => saveSettings(patch));

define('scan.request', async ({ page }, context) => {
  const pageId = pageIdFrom(page);
  if (!pageId) throw new Error('Paste a Confluence page URL or id.');
  await setJob(`page:${pageId}`, { status: 'running' });
  await enqueue({ type: 'scan-page', pageId, accountId: context?.accountId ?? null });
  return { pageId };
});

define('scan.status', async ({ pageId }) => {
  await ensureSchema();
  const [job, list] = await Promise.all([getJob(`page:${pageId}`), pageDecisions(pageId)]);
  return { job, decisions: list.map(withRef) };
});

define('sample.options', async () => sampleOptions());

define('sample.load', async ({ projectKey, spaceId }, context) =>
  loadSample({ projectKey: projectKey ? String(projectKey) : null, spaceId: spaceId ? String(spaceId) : null }, { accountId: context.accountId ?? null }),
);

define('sample.status', async () => sampleStatus());

define('sample.remove', async () => removeSample());

// --- Confluence byline --------------------------------------------------------

define('page.state', async (_payload, context) => {
  await ensureSchema();
  const pageId = contentIdFrom(context);
  const [job, list] = await Promise.all([getJob(`page:${pageId}`), pageDecisions(pageId)]);
  return { pageId, job, decisions: list.map(withRef) };
});

define('page.scan', async (_payload, context) => {
  const pageId = contentIdFrom(context);
  await setJob(`page:${pageId}`, { status: 'running' });
  await enqueue({ type: 'scan-page', pageId: String(pageId), accountId: context?.accountId ?? null });
  return { pageId };
});

export const handler = resolver.getDefinitions();
