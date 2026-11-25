// BM25 prefilter (pure). Keeps the LLM prompt small when the decision log is
// large: we only send the most lexically related decisions to the judge.

const STOP_WORDS = new Set(
  `a an and are as at be been but by can could did do does for from had has have how i if in into is it its
  let may me might more most must my no not of on or our out over shall should so some such than that the their
  them then there these they this those to too under up us very was we were what when where which while who why
  will with would you your yours also just only per via etc any all each both other new use using used make
  made get got need needs want wants able about after before again against between during through until
  ticket issue task story epic page please add adds added support allow allows decide decided decid decision
  decisions`.split(/\s+/),
);

// Words people use interchangeably when asking about decisions. Groups are
// stemmed on load so they match tokenize() output.
const SYNONYM_GROUPS = [
  ['database', 'datastore', 'db'],
  ['postgres', 'postgresql'],
  ['mongo', 'mongodb'],
  ['sso', 'saml', 'idp'],
  ['deploy', 'release', 'rollout'],
  ['ci', 'pipeline'],
  ['k8s', 'kubernetes'],
].map((group) => group.map(stem));
const SYNONYMS = new Map(SYNONYM_GROUPS.flatMap((group) => group.map((term) => [term, group])));

/** Query terms plus their synonyms. */
export function expandTerms(terms) {
  return [...new Set(terms.flatMap((t) => SYNONYMS.get(t) ?? [t]))];
}

export function stem(token) {
  let t = token;
  if (t.length > 5 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2);
  // "-es" is only a suffix after a sibilant (boxes, matches); "databases" -> "database".
  else if (t.length > 4 && /(?:ss|x|z|[cs]h)es$/.test(t)) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
  return t;
}

export function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
    .map(stem)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export function decisionText(decision) {
  const tags = (decision.tags ?? []).join(' ');
  // Title and tags are the strongest topical signal, so they count twice.
  return [decision.title, decision.title, tags, tags, decision.statement, decision.rationale, (decision.alternatives ?? []).join(' ')]
    .filter(Boolean)
    .join(' ');
}

/**
 * Rank decisions against a query with BM25. When the corpus is no larger
 * than `limit`, every decision is returned (sorted) so nothing is missed.
 */
export function rank(query, decisions, { limit = 40, k1 = 1.2, b = 0.75 } = {}) {
  const docs = decisions.map((d) => ({ decision: d, tokens: tokenize(decisionText(d)) }));
  const n = docs.length;
  if (n === 0) return [];
  const avgLen = docs.reduce((sum, d) => sum + d.tokens.length, 0) / n || 1;

  const df = new Map();
  for (const doc of docs) {
    for (const term of new Set(doc.tokens)) df.set(term, (df.get(term) ?? 0) + 1);
  }

  const queryTerms = expandTerms([...new Set(tokenize(query))]);
  const scored = docs.map((doc) => {
    const tf = new Map();
    for (const term of doc.tokens) tf.set(term, (tf.get(term) ?? 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const f = tf.get(term);
      if (!f) continue;
      const idf = Math.log(1 + (n - df.get(term) + 0.5) / (df.get(term) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * doc.tokens.length) / avgLen)));
    }
    return { ...doc.decision, score };
  });

  scored.sort((x, y) => y.score - x.score || (y.seq ?? 0) - (x.seq ?? 0));
  if (n <= limit) return scored;
  // Keep the lexical top-N; anything with zero overlap is dropped first.
  return scored.slice(0, limit);
}

/** Jaccard similarity of the content words in two texts (0..1). */
export function similarity(a, b) {
  const x = new Set(tokenize(a));
  const y = new Set(tokenize(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared += 1;
  return shared / (x.size + y.size - shared);
}

/** Cheap tag suggestions when the user or model gave none. */
export function suggestTags(text, max = 5) {
  const counts = new Map();
  for (const t of tokenize(text)) {
    if (t.length < 3 || /^\d+$/.test(t)) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([t]) => t);
}
