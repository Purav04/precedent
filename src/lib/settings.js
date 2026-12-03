// App settings and small job-status records in Forge KVS.
import { kvs } from '@forge/kvs';

export const DEFAULT_SETTINGS = {
  autoComment: true,
  autoConfirmNative: true,
  watchedSpaceIds: [],
  minConflictConfidence: 0.55,
};

export async function getSettings() {
  const stored = (await kvs.get('settings')) ?? {};
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current };
  if (typeof patch.autoComment === 'boolean') next.autoComment = patch.autoComment;
  if (typeof patch.autoConfirmNative === 'boolean') next.autoConfirmNative = patch.autoConfirmNative;
  if (Array.isArray(patch.watchedSpaceIds)) next.watchedSpaceIds = patch.watchedSpaceIds.map(String).slice(0, 100);
  if (Number.isFinite(Number(patch.minConflictConfidence))) {
    next.minConflictConfidence = Math.min(0.95, Math.max(0.3, Number(patch.minConflictConfidence)));
  }
  await kvs.set('settings', next);
  return next;
}

// Job markers stop the UI from queueing the same work twice while it runs.
const jobKey = (subject) => `job:${subject.replace(/[^a-zA-Z0-9:._-]/g, '_')}`;

export async function getJob(subject) {
  return (await kvs.get(jobKey(subject))) ?? null;
}

export async function setJob(subject, value) {
  await kvs.set(jobKey(subject), { ...value, at: Date.now() });
}

export async function clearJob(subject) {
  await kvs.delete(jobKey(subject));
}

// Best-effort per-subject lock so two queue jobs never scan the same page or
// comment on the same work item at once. KVS has no compare-and-set here, so
// the race window shrinks to a few milliseconds rather than disappearing.
const lockKey = (subject) => `lock:${subject.replace(/[^a-zA-Z0-9:._-]/g, '_')}`;

export async function tryLock(subject, ttlMs = 5 * 60 * 1000) {
  const held = await kvs.get(lockKey(subject));
  if (held && Date.now() - held.at < ttlMs) return false;
  await kvs.set(lockKey(subject), { at: Date.now() });
  return true;
}

export async function releaseLock(subject) {
  await kvs.delete(lockKey(subject));
}

// Last page version we scanned, so re-publishing an unchanged page (or a
// duplicate trigger) doesn't spend LLM tokens.
const scannedKey = (pageId) => `scanned:${String(pageId).replace(/[^0-9]/g, '')}`;

export async function getScannedVersion(pageId) {
  return (await kvs.get(scannedKey(pageId)))?.version ?? null;
}

export async function setScannedVersion(pageId, version) {
  await kvs.set(scannedKey(pageId), { version, at: Date.now() });
}

// What "Load sample data" created last, so the UI can link to it.
export async function getSampleRecord() {
  return (await kvs.get('sample')) ?? null;
}

export async function setSampleRecord(record) {
  await kvs.set('sample', { ...record, at: Date.now() });
}

export async function clearSampleRecord() {
  await kvs.delete('sample');
}
