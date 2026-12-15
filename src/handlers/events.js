// Product-event triggers, lifecycle events and the async queue consumer.
import { ensureSchema, forgetWorkItem } from '../lib/db.js';
import { enqueue } from '../lib/jobs.js';
import { clearJob, releaseLock, setJob, tryLock } from '../lib/settings.js';
import { captureComment, scanPage } from '../services/capture.js';
import { checkAndNotify } from '../services/conflicts.js';
import { SAMPLE_JOB } from '../services/sample.js';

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
  if (String(event?.eventType ?? '').includes('deleted')) {
    await ensureSchema();
    await forgetWorkItem(String(issueId));
    await clearJob(`jira:${issueId}`);
    return;
  }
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

/**
 * Runs `fn` under a per-subject lock; if another job holds it, the job is
 * queued again shortly. Returns false when `fn` did not run.
 */
async function exclusively(subject, body, fn) {
  if (!(await tryLock(subject))) {
    const attempt = (body.attempt ?? 0) + 1;
    if (attempt <= MAX_LOCK_RETRIES) await enqueue({ ...body, attempt }, { delayInSeconds: 20 });
    else console.warn(`[precedent] gave up waiting for ${subject}`);
    return false;
  }
  try {
    await fn();
    return true;
  } finally {
    await releaseLock(subject);
  }
}

/** Sample data: capture the page first, then re-check every sample work item against it. */
async function loadSampleJob(body) {
  if (body.pageId) {
    try {
      const ran = await exclusively(`page:${body.pageId}`, body, () =>
        scanPage(body.pageId, {
          mode: 'app',
          respectWatchList: false,
          // A trigger may already have scanned the new page; don't pay for it twice.
          skipUnchanged: true,
          accountId: body.accountId ?? null,
          actAs: [body.accountId].filter(Boolean),
        }),
      );
      if (!ran) {
        if ((body.attempt ?? 0) >= MAX_LOCK_RETRIES) await setJob(SAMPLE_JOB, { status: 'error', error: 'Timed out waiting to read the sample page.' });
        return;
      }
    } catch (err) {
      await setJob(SAMPLE_JOB, { status: 'error', error: `Couldn't capture the sample page: ${String(err?.message ?? err).slice(0, 240)}` });
      if (err?.status === 404 || err?.status === 403) return;
      throw err;
    }
  }
  await setJob(SAMPLE_JOB, { status: 'checking' });
  for (const issueId of body.issueIds ?? []) {
    await setJob(`jira:${issueId}`, { status: 'running' });
    await enqueue({ type: 'check-issue', issueId: String(issueId), force: true });
  }
  await setJob(SAMPLE_JOB, { status: 'done' });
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
          // Permission errors won't fix themselves on retry.
          const denied = err?.status === 404 || err?.status === 403;
          if (denied && body.fromTrigger) {
            // Nobody asked for this scan, so don't leave an error on the page's byline.
            console.warn('[precedent] background scan could not read page', body.pageId, err.status);
            return;
          }
          await setJob(subject, { status: 'error', error: String(err?.message ?? err).slice(0, 300) });
          if (denied) return;
          throw err;
        }
      });
    }
    case 'load-sample':
      return loadSampleJob(body);
    case 'capture-comment':
      await captureComment(body.issueId, body.commentId);
      return;
    default:
      console.warn('[precedent] unknown job', JSON.stringify(body).slice(0, 200));
  }
}
