// Confluence REST v2 helpers.
import { asApp, asUser, route } from '@forge/api';
import { parseAdf } from './adf.js';

const as = (mode) => (mode === 'user' ? asUser() : asApp());

const pageRoute = (pageId) => route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`;
const JSON_HEADERS = { headers: { Accept: 'application/json' } };

/**
 * Reads a page as the app. The app user may not have permission on every
 * space (Confluence then answers 404), so in async contexts we fall back to
 * reading as the people who touched the page (offline impersonation; the
 * read scopes declare allowImpersonation). Reads then respect their access.
 */
export async function getPage(pageId, mode = 'app', { actAs = [] } = {}) {
  let res = await as(mode).requestConfluence(pageRoute(pageId), JSON_HEADERS);
  const candidates = [...new Set(actAs.filter(Boolean))];
  if (!res.ok && mode === 'app' && (res.status === 404 || res.status === 403)) {
    for (const accountId of candidates) {
      try {
        const attempt = await asUser(accountId).requestConfluence(pageRoute(pageId), JSON_HEADERS);
        if (attempt.ok) {
          res = attempt;
          break;
        }
        console.warn(`[precedent] read page ${pageId} as user: ${attempt.status}`);
      } catch (err) {
        console.warn('[precedent] read page as user failed', pageId, err?.message);
      }
    }
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Read page ${pageId} failed: ${res.status} (tried ${candidates.length} user fallback(s)) ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  const page = await res.json();
  const base = page._links?.base ?? '';
  const webui = page._links?.webui ?? '';
  return {
    id: String(page.id),
    title: page.title ?? 'Untitled',
    spaceId: page.spaceId ? String(page.spaceId) : null,
    status: page.status,
    authorId: page.authorId ?? null,
    ownerId: page.ownerId ?? null,
    version: page.version?.number ?? null,
    versionAuthorId: page.version?.authorId ?? null,
    createdAt: page.createdAt ?? null,
    adf: parseAdf(page.body?.atlas_doc_format?.value),
    url: base && webui ? `${base}${webui}` : webui,
  };
}

export async function listSpaces(mode = 'user') {
  const res = await as(mode).requestConfluence(route`/wiki/api/v2/spaces?limit=100&status=current`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const body = await res.json();
  return (body.results ?? [])
    .filter((s) => s.type !== 'personal')
    .map((s) => ({ id: String(s.id), key: s.key, name: s.name }));
}

/**
 * Creates a page as the current user. Confluence titles are unique per space,
 * so a taken title gets a timestamp suffix.
 */
export async function createPage({ spaceId, title, adf }) {
  const attempt = (t) =>
    asUser().requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaceId: String(spaceId),
        status: 'current',
        title: t,
        body: { representation: 'atlas_doc_format', value: JSON.stringify(adf) },
      }),
    });
  let res = await attempt(title);
  if (!res.ok && (res.status === 400 || res.status === 409)) {
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    res = await attempt(`${title} ${stamp}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Create page failed: ${res.status} ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  const page = await res.json();
  const base = page._links?.base ?? '';
  return { id: String(page.id), title: page.title, url: base && page._links?.webui ? `${base}${page._links.webui}` : '' };
}

/** Accepts a page id or any Confluence page URL and returns the id. */
export function pageIdFrom(input) {
  const s = String(input ?? '').trim();
  if (/^\d+$/.test(s)) return s;
  const match = s.match(/\/pages\/(\d+)/) ?? s.match(/[?&]pageId=(\d+)/);
  return match ? match[1] : null;
}
