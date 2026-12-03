// "Load sample data": a Confluence page full of decisions plus Jira work items
// that contradict them, so a new install shows a conflict within minutes.
//
// Creation runs as the user (their permissions, their name as author). Capture
// and checks then go through the normal queue pipeline: the page is scanned
// first, then every work item is re-checked so the results use the new decisions.
import { createPage, listSpaces } from '../lib/confluence.js';
import { decisionsBySource, ensureSchema, getDecisionsByIds, removeLinksForTarget, updateDecision } from '../lib/db.js';
import { creatableProjects, createIssues, deleteIssue, issueTypesFor } from '../lib/jira.js';
import { enqueue } from '../lib/jobs.js';
import {
  descriptionAdf,
  pickIssueType,
  SAMPLE_DECISIONS,
  SAMPLE_PAGE_TITLE,
  SAMPLE_WORK_ITEMS,
  samplePageAdf,
  sortProjectsForSample,
} from '../lib/sample-data.js';
import { clearSampleRecord, getJob, getSampleRecord, setJob, setSampleRecord } from '../lib/settings.js';
import { logDecision } from './capture.js';

export const SAMPLE_JOB = 'sample';

export async function sampleOptions() {
  const [projects, spaces, last, job] = await Promise.all([
    creatableProjects().catch(() => []),
    listSpaces('user').catch(() => []),
    getSampleRecord(),
    getJob(SAMPLE_JOB),
  ]);
  return { projects: sortProjectsForSample(projects), spaces, last, job };
}

export async function sampleStatus() {
  const [last, job] = await Promise.all([getSampleRecord(), getJob(SAMPLE_JOB)]);
  return { last, job };
}

async function createWorkItems(projectKey) {
  const type = pickIssueType(await issueTypesFor(projectKey));
  if (!type) throw new Error(`Couldn't find a work type you can create in ${projectKey}.`);
  const fields = (item, withDescription) => ({
    project: { key: projectKey },
    issuetype: { id: type.id },
    summary: item.summary,
    ...(withDescription ? { description: descriptionAdf(item.description) } : {}),
  });
  let { created, errors } = await createIssues(SAMPLE_WORK_ITEMS.map((item) => fields(item, true)));
  // Some projects hide the description on the create screen; retry the failures without it.
  if (errors.length) {
    const retry = await createIssues(errors.map((e) => fields(SAMPLE_WORK_ITEMS[e.index] ?? SAMPLE_WORK_ITEMS[0], false)));
    created = created.concat(retry.created);
    errors = retry.errors;
  }
  if (!created.length) throw new Error(`Jira wouldn't create the work items in ${projectKey}: ${errors[0]?.message ?? 'unknown error'}`);
  return { created, failed: errors.length, typeName: type.name };
}

/**
 * Creates the sample content and queues capture and checks. With no space
 * (Confluence not connected), the decisions are logged directly instead.
 */
export async function loadSample({ projectKey, spaceId }, { accountId = null } = {}) {
  await ensureSchema();
  if (!projectKey) throw new Error('Pick a Jira space (project) for the sample work items.');
  const running = await getJob(SAMPLE_JOB);
  if (running && ['creating', 'capturing', 'checking'].includes(running.status) && Date.now() - running.at < 5 * 60 * 1000) {
    throw new Error('Sample data is already loading. Give it a minute.');
  }
  await setJob(SAMPLE_JOB, { status: 'creating' });

  try {
    let page = null;
    const decisionIds = [];
    if (spaceId) {
      page = await createPage({ spaceId, title: SAMPLE_PAGE_TITLE, adf: samplePageAdf() });
    } else {
      for (const d of SAMPLE_DECISIONS) {
        const created = await logDecision(d, { accountId, sourceTitle: 'Precedent sample data' });
        decisionIds.push(created.id);
      }
    }
    const { created, failed, typeName } = await createWorkItems(projectKey);

    const record = { projectKey, page, issues: created, failed, typeName, decisionIds, by: accountId };
    await setSampleRecord(record);
    await setJob(SAMPLE_JOB, { status: page ? 'capturing' : 'checking' });
    await enqueue({
      type: 'load-sample',
      pageId: page?.id ?? null,
      issueIds: created.map((i) => i.id),
      accountId,
    });
    return record;
  } catch (err) {
    await setJob(SAMPLE_JOB, { status: 'error', error: String(err?.message ?? err).slice(0, 300) });
    throw err;
  }
}

/**
 * Undo "Load sample data": dismiss the sample decisions (dismissed decisions
 * also stop a later edit of the page from capturing them again) and delete the
 * sample work items. The page stays; it says it can be deleted.
 */
export async function removeSample() {
  await ensureSchema();
  const record = await getSampleRecord();
  if (!record) throw new Error('There is no sample data to remove.');
  const job = await getJob(SAMPLE_JOB);
  if (job && ['creating', 'capturing', 'checking'].includes(job.status) && Date.now() - job.at < 5 * 60 * 1000) {
    throw new Error('Sample data is still loading. Try again in a minute.');
  }

  const decisions = record.page?.id
    ? await decisionsBySource('confluence-page', record.page.id)
    : await getDecisionsByIds(record.decisionIds ?? []);
  let dismissed = 0;
  for (const d of decisions) {
    if (d.status === 'dismissed') continue;
    await updateDecision(d.id, { status: 'dismissed' });
    dismissed += 1;
  }

  let deleted = 0;
  const kept = [];
  for (const issue of record.issues ?? []) {
    if (await deleteIssue(issue.id)) {
      deleted += 1;
      await removeLinksForTarget('jira-issue', issue.id);
    } else {
      kept.push(issue);
    }
  }

  if (kept.length) await setSampleRecord({ ...record, issues: kept });
  else await clearSampleRecord();
  await setJob(SAMPLE_JOB, { status: 'removed' });
  return { dismissed, deleted, kept: kept.map((i) => i.key), page: record.page ?? null };
}
