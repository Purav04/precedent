// Post-processing of model output (pure): validation, mapping and ordering.
import { RELATIONS } from './prompts.js';
import { similarity } from './retrieve.js';
import { clamp01, decisionRef, isoDate, normalize, normalizeTags, parseRef, splitList, truncate } from './util.js';

const RELATION_ORDER = { conflicts: 0, aligns: 1, related: 2 };

/**
 * Turn the judge's raw findings into trusted findings: only known decisions,
 * only known relations, one finding per decision, conflicts first.
 */
export function mapFindings(raw, candidates, { minConflictConfidence = 0.55 } = {}) {
  const bySeq = new Map(candidates.map((d) => [d.seq, d]));
  const seen = new Set();
  const out = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    const seq = parseRef(f?.decisionRef);
    const decision = seq ? bySeq.get(seq) : null;
    if (!decision || seen.has(decision.id)) continue;
    let relation = String(f.relation ?? '').toLowerCase();
    if (!RELATIONS.includes(relation)) continue;
    const confidence = clamp01(f.confidence);
    // Low-confidence conflicts are shown as "related" so we do not cry wolf.
    if (relation === 'conflicts' && confidence < minConflictConfidence) relation = 'related';
    seen.add(decision.id);
    out.push({
      decisionId: decision.id,
      ref: decisionRef(decision.seq),
      relation,
      confidence,
      explanation: truncate(String(f.explanation ?? '').trim(), 600),
      evidence: truncate(String(f.evidence ?? '').trim(), 300),
    });
  }
  out.sort((a, b) => RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation] || b.confidence - a.confidence);
  return out;
}

export function summarizeFindings(findings) {
  const counts = { conflicts: 0, aligns: 0, related: 0 };
  for (const f of findings) counts[f.relation] += 1;
  return counts;
}

const joinRefs = (items) => {
  const labels = items.slice(0, 3).map((f) => (f.decision?.title ? `${f.ref} (${f.decision.title})` : f.ref));
  const more = items.length > 3 ? `, and ${items.length - 3} more` : '';
  if (labels.length <= 2) return labels.join(' and ') + more;
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}${more}`;
};

const lozenge = (label, type) => ({ type: 'lozenge', value: { label, type } });

/**
 * The status lozenge shown on the collapsed Precedent section of a work item.
 * Conflicts marked "not relevant" don't count; acknowledged ones are shown
 * separately so an acknowledged work item doesn't look alarming.
 */
export function glanceStatus({ activeCount = 0, findings = null, verdicts = {}, checking = false } = {}) {
  if (!activeCount) return null;
  if (!findings) return checking ? lozenge('Checking', 'inprogress') : lozenge('Not checked', 'default');
  const verdictOf = (f) => verdicts[f.decisionId]?.verdict ?? f.verdict?.verdict ?? null;
  const conflicts = findings.filter((f) => f.relation === 'conflicts' && verdictOf(f) !== 'not-relevant');
  const open = conflicts.filter((f) => verdictOf(f) !== 'acknowledged');
  if (open.length) return lozenge(`${open.length} ${open.length === 1 ? 'conflict' : 'conflicts'}`, 'removed');
  if (conflicts.length) return lozenge(`${conflicts.length} acknowledged`, 'moved');
  return lozenge('No conflicts', 'success');
}

/** One-line verdict, used when the model didn't write one. */
export function summaryFor(findings, checkedCount = 0) {
  const conflicts = findings.filter((f) => f.relation === 'conflicts');
  if (conflicts.length) return `Conflicts with ${joinRefs(conflicts)}.`;
  const aligns = findings.filter((f) => f.relation === 'aligns');
  if (aligns.length) return `No conflicts. Consistent with ${joinRefs(aligns)}.`;
  if (!checkedCount) return 'There are no active decisions to check against yet.';
  return `No conflicts with the ${checkedCount} active decision${checkedCount === 1 ? '' : 's'}.`;
}

/**
 * Validate decisions returned by the extraction model and make sure every
 * explicit decision item is represented exactly once.
 */
export function sanitizeExtracted(raw, explicit = [], mentions = {}) {
  const list = Array.isArray(raw) ? raw : [];
  const used = new Set();
  const out = [];
  for (const d of list) {
    const statement = String(d?.statement ?? '').trim();
    if (!statement) continue;
    let explicitIndex = Number.isInteger(d.explicitIndex) ? d.explicitIndex : -1;
    if (explicitIndex >= explicit.length || explicitIndex < -1 || used.has(explicitIndex)) explicitIndex = -1;
    if (explicitIndex >= 0) used.add(explicitIndex);
    out.push(toCandidate(d, explicitIndex, explicit, mentions));
  }
  // Model skipped an explicit item: keep it anyway, it was written as a decision.
  explicit.forEach((item, i) => {
    if (!used.has(i)) out.push(toCandidate({ statement: item.text, title: item.text, quote: item.text }, i, explicit, mentions));
  });
  return out;
}

function toCandidate(d, explicitIndex, explicit, mentions) {
  const isExplicit = explicitIndex >= 0;
  const statement = truncate(String(d.statement ?? '').trim(), 1000);
  const decidedByNames = splitList(d.decidedBy);
  const itemMentions = isExplicit ? explicit[explicitIndex].mentions ?? {} : {};
  const decidedBy = decidedByNames.map((name) => {
    const clean = name.replace(/^@/, '').trim();
    const accountId = itemMentions[clean] ?? mentions[clean] ?? null;
    return accountId ? { name: clean, accountId } : { name: clean };
  });
  // Mentions inside an explicit decision item are usually the deciders.
  for (const [name, accountId] of Object.entries(itemMentions)) {
    if (!decidedBy.some((p) => p.accountId === accountId)) decidedBy.push({ name, accountId });
  }
  return {
    explicitIndex,
    explicitText: isExplicit ? explicit[explicitIndex].text : null,
    title: truncate(String(d.title || statement).trim(), 120),
    statement,
    rationale: truncate(String(d.rationale ?? '').trim(), 2000),
    alternatives: splitList(d.alternatives).map((a) => truncate(a, 300)).slice(0, 8),
    tags: normalizeTags(d.tags),
    decidedBy: decidedBy.slice(0, 6),
    decidedAt: isoDate(d.decidedAt),
    quote: truncate(String(d.quote || (isExplicit ? explicit[explicitIndex].text : statement)).trim(), 600),
    confidence: isExplicit ? 1 : clamp01(d.confidence),
  };
}

/** Heuristic gate before paying for an extraction call. */
export function looksLikeItHasDecisions(text) {
  return /\b(decid|decision|agreed|agree to|we chose|we choose|chosen|going with|go with|settled|approved|policy|will not|won't|we will|must not|must always|standardi[sz]e|adopt|reject|deprecat|sunset|no longer|from now on|going forward)/i.test(
    String(text ?? ''),
  );
}

// The model words the same decision a little differently on every run, so a
// rescan matches on fingerprint, on the quoted source text, or on wording.
const SAME_DECISION_SIMILARITY = 0.6;

const sameQuote = (a, b) => a.length > 20 && b.length > 20 && (a.includes(b) || b.includes(a));

export function isKnownDecision(candidate, fp, existing) {
  const quote = normalize(candidate.quote ?? '');
  return existing.some(
    (e) =>
      e.fingerprint === fp ||
      sameQuote(quote, normalize(e.source?.quote ?? '')) ||
      similarity(e.statement, candidate.statement) >= SAME_DECISION_SIMILARITY,
  );
}
