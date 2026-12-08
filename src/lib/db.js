// Forge SQL storage: schema migrations and a small repository layer.
import { migrationRunner, sql } from '@forge/sql';
import { now, safeJson, uuid } from './util.js';

const MIGRATIONS = [
  [
    'v001_create_decisions',
    `CREATE TABLE IF NOT EXISTS decisions (
      id VARCHAR(36) NOT NULL PRIMARY KEY,
      seq INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      statement TEXT NOT NULL,
      rationale TEXT,
      alternatives TEXT,
      tags TEXT,
      status VARCHAR(16) NOT NULL,
      origin VARCHAR(32) NOT NULL,
      confidence DOUBLE,
      decided_by TEXT,
      decided_at VARCHAR(10),
      source_type VARCHAR(32),
      source_id VARCHAR(64),
      source_url TEXT,
      source_title VARCHAR(255),
      source_quote TEXT,
      fingerprint VARCHAR(64),
      supersedes_id VARCHAR(36),
      superseded_by_id VARCHAR(36),
      created_by VARCHAR(128),
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      UNIQUE KEY uq_decisions_seq (seq),
      KEY idx_decisions_status (status),
      KEY idx_decisions_source (source_type, source_id)
    )`,
  ],
  [
    'v002_create_checks',
    `CREATE TABLE IF NOT EXISTS checks (
      subject_key VARCHAR(80) NOT NULL PRIMARY KEY,
      subject_label VARCHAR(255),
      content_hash VARCHAR(64) NOT NULL,
      corpus_version VARCHAR(64) NOT NULL,
      result TEXT NOT NULL,
      notified TEXT,
      checked_at BIGINT NOT NULL
    )`,
  ],
  [
    'v003_create_verdicts',
    `CREATE TABLE IF NOT EXISTS verdicts (
      subject_key VARCHAR(80) NOT NULL,
      decision_id VARCHAR(36) NOT NULL,
      verdict VARCHAR(16) NOT NULL,
      account_id VARCHAR(128),
      created_at BIGINT NOT NULL,
      PRIMARY KEY (subject_key, decision_id)
    )`,
  ],
  [
    'v004_create_decision_links',
    `CREATE TABLE IF NOT EXISTS decision_links (
      decision_id VARCHAR(36) NOT NULL,
      target_type VARCHAR(32) NOT NULL,
      target_id VARCHAR(64) NOT NULL,
      target_key VARCHAR(64),
      target_url TEXT,
      relation VARCHAR(16) NOT NULL,
      created_at BIGINT NOT NULL,
      PRIMARY KEY (decision_id, target_type, target_id)
    )`,
  ],
];

let schemaReady = null;

/** Idempotent; memoised per warm runtime. */
export function ensureSchema() {
  if (!schemaReady) {
    let runner = migrationRunner;
    const queued = new Set(runner.getEnqueued?.().map((m) => m.name) ?? []);
    for (const [name, statement] of MIGRATIONS) {
      if (!queued.has(name)) runner = runner.enqueue(name, statement);
    }
    schemaReady = runner.run().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

const run = async (query, ...params) => {
  const statement = sql.prepare(query);
  const result = params.length ? await statement.bindParams(...params).execute() : await statement.execute();
  return result.rows;
};

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

const DECISION_COLUMNS = `id, seq, title, statement, rationale, alternatives, tags, status, origin, confidence,
  decided_by, decided_at, source_type, source_id, source_url, source_title, source_quote, fingerprint,
  supersedes_id, superseded_by_id, created_by, created_at, updated_at`;

export function toDecision(row) {
  if (!row) return null;
  return {
    id: row.id,
    seq: Number(row.seq),
    title: row.title,
    statement: row.statement,
    rationale: row.rationale ?? '',
    alternatives: safeJson(row.alternatives, []),
    tags: safeJson(row.tags, []),
    status: row.status,
    origin: row.origin,
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    decidedBy: safeJson(row.decided_by, []),
    decidedAt: row.decided_at ?? '',
    source: row.source_type
      ? { type: row.source_type, id: row.source_id, url: row.source_url, title: row.source_title, quote: row.source_quote }
      : null,
    fingerprint: row.fingerprint,
    supersedesId: row.supersedes_id ?? null,
    supersededById: row.superseded_by_id ?? null,
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function insertDecision(d) {
  const id = uuid();
  const ts = now();
  const params = [
    id,
    d.title,
    d.statement,
    d.rationale ?? '',
    JSON.stringify(d.alternatives ?? []),
    JSON.stringify(d.tags ?? []),
    d.status,
    d.origin,
    d.confidence ?? null,
    JSON.stringify(d.decidedBy ?? []),
    d.decidedAt ?? '',
    d.source?.type ?? null,
    d.source?.id ?? null,
    d.source?.url ?? null,
    d.source?.title ?? null,
    d.source?.quote ?? null,
    d.fingerprint ?? null,
    d.supersedesId ?? null,
    d.createdBy ?? null,
    ts,
    ts,
  ];
  // seq is allocated in the same statement; retry if two writers collide.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await run(
        `INSERT INTO decisions (id, seq, title, statement, rationale, alternatives, tags, status, origin, confidence,
           decided_by, decided_at, source_type, source_id, source_url, source_title, source_quote, fingerprint,
           supersedes_id, created_by, created_at, updated_at)
         SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM decisions`,
        ...params,
      );
      return getDecisionById(id);
    } catch (err) {
      if (!/duplicate/i.test(String(err?.message)) || attempt === 3) throw err;
    }
  }
  return null;
}

const UPDATABLE = {
  title: 'title',
  statement: 'statement',
  rationale: 'rationale',
  alternatives: 'alternatives',
  tags: 'tags',
  status: 'status',
  decidedBy: 'decided_by',
  decidedAt: 'decided_at',
  supersedesId: 'supersedes_id',
  supersededById: 'superseded_by_id',
  confidence: 'confidence',
};
const JSON_FIELDS = new Set(['alternatives', 'tags', 'decidedBy']);

export async function updateDecision(id, patch) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (patch[key] === undefined) continue;
    sets.push(`${column} = ?`);
    params.push(JSON_FIELDS.has(key) ? JSON.stringify(patch[key]) : patch[key]);
  }
  if (!sets.length) return getDecisionById(id);
  sets.push('updated_at = ?');
  params.push(now(), id);
  await run(`UPDATE decisions SET ${sets.join(', ')} WHERE id = ?`, ...params);
  return getDecisionById(id);
}

export async function getDecisionById(id) {
  const rows = await run(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE id = ?`, id);
  return toDecision(rows[0]);
}

export async function getDecisionBySeq(seq) {
  const rows = await run(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE seq = ?`, seq);
  return toDecision(rows[0]);
}

export async function getDecisionsByIds(ids) {
  if (!ids.length) return [];
  const rows = await run(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE id IN (${ids.map(() => '?').join(', ')})`, ...ids);
  return rows.map(toDecision);
}

export async function listDecisions({ statuses = ['active'], query = '', limit = 25, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (statuses?.length) {
    where.push(`status IN (${statuses.map(() => '?').join(', ')})`);
    params.push(...statuses);
  }
  const terms = String(query ?? '')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .slice(0, 6);
  for (const term of terms) {
    const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    where.push('(title LIKE ? OR statement LIKE ? OR rationale LIKE ? OR tags LIKE ?)');
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 25));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const rows = await run(
    `SELECT ${DECISION_COLUMNS} FROM decisions ${clause} ORDER BY seq DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    ...params,
  );
  const [{ total }] = await run(`SELECT COUNT(*) AS total FROM decisions ${clause}`, ...params);
  return { decisions: rows.map(toDecision), total: Number(total) };
}

export async function activeDecisions(max = 500) {
  const rows = await run(`SELECT ${DECISION_COLUMNS} FROM decisions WHERE status = 'active' ORDER BY seq DESC LIMIT ${max}`);
  return rows.map(toDecision);
}

export async function decisionsBySource(type, id) {
  const rows = await run(
    `SELECT ${DECISION_COLUMNS} FROM decisions WHERE source_type = ? AND source_id = ? ORDER BY seq ASC`,
    type,
    String(id),
  );
  return rows.map(toDecision);
}

export async function findBySourceFingerprint(type, id, fp) {
  const rows = await run(
    `SELECT ${DECISION_COLUMNS} FROM decisions WHERE source_type = ? AND source_id = ? AND fingerprint = ? LIMIT 1`,
    type,
    String(id),
    fp,
  );
  return toDecision(rows[0]);
}

/** Changes whenever the set of active decisions changes. */
export async function corpusVersion() {
  const [row] = await run(`SELECT COUNT(*) AS c, COALESCE(MAX(updated_at), 0) AS m FROM decisions WHERE status = 'active'`);
  return `${row?.c ?? 0}:${row?.m ?? 0}`;
}

export async function countByStatus() {
  const rows = await run('SELECT status, COUNT(*) AS c FROM decisions GROUP BY status');
  const out = { active: 0, pending: 0, superseded: 0, reversed: 0, dismissed: 0 };
  for (const r of rows) out[r.status] = Number(r.c);
  return out;
}

// ---------------------------------------------------------------------------
// Checks (cached conflict results), verdicts, links
// ---------------------------------------------------------------------------

export async function getCheck(subjectKey) {
  const rows = await run(
    'SELECT subject_key, subject_label, content_hash, corpus_version, result, notified, checked_at FROM checks WHERE subject_key = ?',
    subjectKey,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    subjectKey: row.subject_key,
    subjectLabel: row.subject_label,
    contentHash: row.content_hash,
    corpusVersion: row.corpus_version,
    result: safeJson(row.result, null),
    notified: safeJson(row.notified, []),
    checkedAt: Number(row.checked_at),
  };
}

export async function putCheck({ subjectKey, subjectLabel, contentHash, corpusVersion: version, result, notified }) {
  const ts = now();
  await run(
    `INSERT INTO checks (subject_key, subject_label, content_hash, corpus_version, result, notified, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE subject_label = VALUES(subject_label), content_hash = VALUES(content_hash),
       corpus_version = VALUES(corpus_version), result = VALUES(result),
       notified = COALESCE(VALUES(notified), notified), checked_at = VALUES(checked_at)`,
    subjectKey,
    subjectLabel ?? null,
    contentHash,
    version,
    JSON.stringify(result),
    notified ? JSON.stringify(notified) : null,
    ts,
  );
}

export async function setNotified(subjectKey, notified) {
  await run('UPDATE checks SET notified = ? WHERE subject_key = ?', JSON.stringify(notified), subjectKey);
}

/** All cached checks; used for "most contradicted decisions" insights. */
export async function recentChecks(limit = 300) {
  const rows = await run(`SELECT subject_key, subject_label, result, checked_at FROM checks ORDER BY checked_at DESC LIMIT ${limit}`);
  return rows.map((r) => ({
    subjectKey: r.subject_key,
    subjectLabel: r.subject_label,
    result: safeJson(r.result, null),
    checkedAt: Number(r.checked_at),
  }));
}

export async function setVerdict(subjectKey, decisionId, verdict, accountId) {
  if (!verdict) {
    await run('DELETE FROM verdicts WHERE subject_key = ? AND decision_id = ?', subjectKey, decisionId);
    return;
  }
  await run(
    `INSERT INTO verdicts (subject_key, decision_id, verdict, account_id, created_at) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE verdict = VALUES(verdict), account_id = VALUES(account_id), created_at = VALUES(created_at)`,
    subjectKey,
    decisionId,
    verdict,
    accountId ?? null,
    now(),
  );
}

export async function getVerdicts(subjectKey) {
  const rows = await run('SELECT decision_id, verdict, account_id, created_at FROM verdicts WHERE subject_key = ?', subjectKey);
  return Object.fromEntries(
    rows.map((r) => [r.decision_id, { verdict: r.verdict, accountId: r.account_id, at: Number(r.created_at) }]),
  );
}

export async function upsertLink({ decisionId, targetType, targetId, targetKey, targetUrl, relation }) {
  await run(
    `INSERT INTO decision_links (decision_id, target_type, target_id, target_key, target_url, relation, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE target_key = VALUES(target_key), target_url = VALUES(target_url), relation = VALUES(relation)`,
    decisionId,
    targetType,
    String(targetId),
    targetKey ?? null,
    targetUrl ?? null,
    relation,
    now(),
  );
}

/** Forgets a deleted work item: its cached check, verdicts and links. */
export async function forgetWorkItem(issueId) {
  const subjectKey = `jira:${issueId}`;
  await run('DELETE FROM checks WHERE subject_key = ?', subjectKey);
  await run('DELETE FROM verdicts WHERE subject_key = ?', subjectKey);
  await removeLinksForTarget('jira-issue', issueId);
}

export async function removeLinksForTarget(targetType, targetId) {
  await run('DELETE FROM decision_links WHERE target_type = ? AND target_id = ?', targetType, String(targetId));
}

export async function linksForDecision(decisionId) {
  const rows = await run(
    'SELECT target_type, target_id, target_key, target_url, relation, created_at FROM decision_links WHERE decision_id = ? ORDER BY created_at DESC LIMIT 50',
    decisionId,
  );
  return rows.map((r) => ({
    type: r.target_type,
    id: r.target_id,
    key: r.target_key,
    url: r.target_url,
    relation: r.relation,
    at: Number(r.created_at),
  }));
}
