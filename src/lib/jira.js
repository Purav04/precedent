// Jira REST helpers. `mode: 'user'` respects the viewer's permissions;
// triggers and queue consumers run as the app.
import { asApp, asUser, route } from '@forge/api';
import { adfToText } from './adf.js';
import { siteFromSelf } from './util.js';

const as = (mode) => (mode === 'user' ? asUser() : asApp());

async function ensureOk(res, what) {
  if (res.ok) return res;
  const body = await res.text().catch(() => '');
  const err = new Error(`${what} failed: ${res.status} ${body.slice(0, 300)}`);
  err.status = res.status;
  throw err;
}

const GATEWAY_HOST = 'api.atlassian.com';
let cachedSite = null;

/**
 * The site's browser URL (https://<site>.atlassian.net). Forge calls go
 * through the API gateway, so `self` links point at api.atlassian.com and
 * can't be used to build links for people.
 */
export async function siteUrl() {
  if (cachedSite) return cachedSite;
  try {
    const res = await asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const base = String((await res.json())?.baseUrl ?? '').replace(/\/+$/, '');
      if (base && !base.includes(GATEWAY_HOST)) cachedSite = base;
    }
  } catch (err) {
    console.warn('[precedent] serverInfo failed', err?.message);
  }
  return cachedSite ?? '';
}

/** Rewrites a stored gateway link (https://api.atlassian.com/browse/KEY) to the site. */
export async function workItemUrl(key, storedUrl = '') {
  if (storedUrl && !storedUrl.includes(GATEWAY_HOST)) return storedUrl;
  const site = await siteUrl();
  return site && key ? `${site}/browse/${key}` : storedUrl || '';
}

export async function getIssue(idOrKey, mode = 'app') {
  const res = await as(mode).requestJira(
    route`/rest/api/3/issue/${idOrKey}?fields=summary,description,labels,components,issuetype,status,project,reporter,assignee`,
    { headers: { Accept: 'application/json' } },
  );
  await ensureOk(res, `Read work item ${idOrKey}`);
  const issue = await res.json();
  const f = issue.fields ?? {};
  const selfSite = siteFromSelf(issue.self);
  const site = selfSite && !selfSite.includes(GATEWAY_HOST) ? selfSite : await siteUrl();
  return {
    id: String(issue.id),
    key: issue.key,
    summary: f.summary ?? '',
    descriptionText: adfToText(f.description),
    labels: f.labels ?? [],
    components: (f.components ?? []).map((c) => c.name),
    type: f.issuetype?.name ?? 'Work item',
    status: f.status?.name ?? '',
    projectKey: f.project?.key ?? '',
    projectName: f.project?.name ?? '',
    reporterId: f.reporter?.accountId ?? null,
    assigneeId: f.assignee?.accountId ?? null,
    url: site ? `${site}/browse/${issue.key}` : '',
    site,
  };
}

export function issueSubjectText(issue) {
  return [
    `${issue.type}: ${issue.summary}`,
    issue.descriptionText,
    issue.labels.length ? `Labels: ${issue.labels.join(', ')}` : '',
    issue.components.length ? `Components: ${issue.components.join(', ')}` : '',
    issue.projectName ? `Project: ${issue.projectName}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function getComment(issueIdOrKey, commentId, mode = 'app') {
  const res = await as(mode).requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment/${commentId}`, {
    headers: { Accept: 'application/json' },
  });
  await ensureOk(res, `Read comment ${commentId}`);
  const comment = await res.json();
  return {
    id: String(comment.id),
    authorId: comment.author?.accountId ?? null,
    authorName: comment.author?.displayName ?? null,
    body: comment.body,
    text: adfToText(comment.body),
    created: comment.created,
  };
}

export async function addComment(issueIdOrKey, adfBody, mode = 'app') {
  const res = await as(mode).requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: adfBody }),
  });
  await ensureOk(res, `Comment on ${issueIdOrKey}`);
  return res.json();
}

export async function getUser(accountId, mode = 'app') {
  const res = await as(mode).requestJira(route`/rest/api/3/user?accountId=${accountId}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const u = await res.json();
  return { accountId: u.accountId, name: u.displayName };
}

/** Display names for account ids, as a Map. Unknown ids are left out. */
export async function displayNames(accountIds, mode = 'user') {
  const ids = [...new Set(accountIds.filter(Boolean))].slice(0, 50);
  const names = new Map();
  if (!ids.length) return names;
  const params = new URLSearchParams(ids.map((id) => ['accountId', id]));
  params.set('maxResults', String(ids.length));
  for (const m of mode === 'user' ? ['user', 'app'] : [mode]) {
    try {
      const res = await as(m).requestJira(route`/rest/api/3/user/bulk?${params}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      for (const u of (await res.json())?.values ?? []) {
        if (u?.accountId && u.displayName) names.set(u.accountId, u.displayName);
      }
      return names;
    } catch (err) {
      console.warn('[precedent] user lookup failed', err?.message);
    }
  }
  return names;
}

/** Projects the current user can create work items in. */
export async function creatableProjects() {
  const res = await asUser().requestJira(route`/rest/api/3/project/search?action=create&maxResults=50&orderBy=name`, {
    headers: { Accept: 'application/json' },
  });
  await ensureOk(res, 'List projects');
  const body = await res.json();
  return (body.values ?? []).map((p) => ({ id: String(p.id), key: p.key, name: p.name, type: p.projectTypeKey ?? '' }));
}

export async function issueTypesFor(projectKey) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`, {
    headers: { Accept: 'application/json' },
  });
  await ensureOk(res, `Read work types for ${projectKey}`);
  const body = await res.json();
  return (body.issueTypes ?? body.values ?? []).map((t) => ({ id: String(t.id), name: t.name, subtask: Boolean(t.subtask) }));
}

/**
 * Creates work items as the current user. Returns the created items and the
 * per-item errors Jira reported (by index into `items`).
 */
export async function createIssues(items) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/bulk`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ issueUpdates: items.map((fields) => ({ fields })) }),
  });
  if (!res.ok && res.status !== 201 && res.status !== 400) await ensureOk(res, 'Create work items');
  const body = await res.json().catch(() => ({}));
  const errors = (body.errors ?? []).map((e) => ({
    index: e.failedElementNumber,
    message: Object.values(e.elementErrors?.errors ?? {}).concat(e.elementErrors?.errorMessages ?? []).join('; ') || 'Unknown error',
  }));
  const site = await siteUrl();
  const created = (body.issues ?? []).map((i) => ({ id: String(i.id), key: i.key, url: site ? `${site}/browse/${i.key}` : '' }));
  return { created, errors };
}

/** Deletes a work item as the current user. Returns true when it's gone. */
export async function deleteIssue(issueIdOrKey) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueIdOrKey}`, { method: 'DELETE' });
  return res.ok || res.status === 404;
}
