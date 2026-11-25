// Product-event triggers, lifecycle events and the async queue consumer.
import { ensureSchema } from '../lib/db.js';
import { enqueue } from '../lib/jobs.js';
import { clearJob, releaseLock, setJob, tryLock } from '../lib/settings.js';
import { captureComment, scanPage } from '../services/capture.js';
import { checkAndNotify } from '../services/conflicts.js';

const RELEVANT_ISSUE_FIELDS = new Set(['summary', 'description', 'labels', 'components']);

export async function onConfluencePage(event) {
  const content = event?.content;
  if (!content?.id || (content.type && content.type !== 'page')) return;
  // People who can read the page, used if the app user lacks space access.
  const actAs = [
    event?.atlassianId,
    content.lastModifierAccountId,
    content.creatorAccountId,
    content.version?.by?.accountId,
  ];
  await enqueue({ type: 'scan-page', pageId: String(content.id), fromTrigger: true, actAs: actAs.filter(Boolean) });
}

export async function onJiraIssue(event) {
  const issueId = event?.issue?.id;
  if (!issueId) return;
  if (String(event?.eventType ?? '').includes('updated')) {
    const items = event?.changelog?.items ?? [];
    const relevant = items.some((i) => RELEVANT_ISSUE_FIELDS.has(String(i.fieldId ?? i.field ?? '').toLowerCase()));
    if (!relevant) return;
  }
  await setJob(`jira:${issueId}`, { status: 'running' });
  await enqueue({ type: 'check-issue', issueId: String(issueId) });
}

export async function onJiraComment(event) {
  const issueId = event?.issue?.id;
  const commentId = event?.comment?.id;
  if (!issueId || !commentId) return;
  await enqueue({ type: 'capture-comment', issueId: String(issueId), commentId: String(commentId) });
}

export async function onLifecycle() {
  await ensureSchema();
}

/** Queue consumer. Handles both `event.body` and legacy `payload` shapes. */
export async function consumeJob(event) {
  const body = event?.body ?? event?.payload ?? event ?? {};
  const started = Date.now();
  console.log(`[precedent] job ${body.type} start`, JSON.stringify({ ...body, actAs: body.actAs?.length ?? 0 }));
  try {
    await runJob(body);
    console.log(`[precedent] job ${body.type} done in ${Date.now() - started}ms`);
  } catch (err) {
    console.error(`[precedent] job ${body.type} failed after ${Date.now() - started}ms`, err?.message);
    throw err;
  }
}

const MAX_LOCK_RETRIES = 6;

/** Runs `fn` under a per-subject lock; if another job holds it, try again shortly. */
async function exclusively(subject, body, fn) {
  if (!(await tryLock(subject))) {
    const attempt = (body.attempt ?? 0) + 1;
    if (attempt <= MAX_LOCK_RETRIES) await enqueue({ ...body, attempt }, { delayInSeconds: 20 });
    else console.warn(`[precedent] gave up waiting for ${subject}`);
    return;
  }
  try {
    await fn();
  } finally {
    await releaseLock(subject);
  }
}

async function runJob(body) {
  switch (body.type) {
    case 'check-issue': {
      const subject = `jira:${body.issueId}`;
      return exclusively(subject, body, async () => {
        try {
          await checkAndNotify(body.issueId, { force: Boolean(body.force) });
        } finally {
          await clearJob(subject);
        }
      });
    }
    case 'scan-page': {
      const subject = `page:${body.pageId}`;
      return exclusively(subject, body, async () => {
        try {
          const result = await scanPage(body.pageId, {
            mode: 'app',
            respectWatchList: Boolean(body.fromTrigger),
            skipUnchanged: Boolean(body.fromTrigger),
            accountId: body.accountId ?? null,
            actAs: body.actAs ?? [],
          });
          await setJob(subject, {
            status: 'done',
            created: result.created.length,
            skipped: result.skipped,
            reason: result.reason ?? null,
          });
        } catch (err) {
          await setJob(subject, { status: 'error', error: String(err?.message ?? err).slice(0, 300) });
          // Permission errors won't fix themselves on retry.
          if (err?.status === 404 || err?.status === 403) return;
          throw err;
        }
      });
    }
    case 'capture-comment':
      await captureComment(body.issueId, body.commentId);
      return;
    default:
      console.warn('[precedent] unknown job', JSON.stringify(body).slice(0, 200));
  }
}
