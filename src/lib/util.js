// Small pure helpers shared by the backend. No Forge imports here so the
// module can be unit-tested with plain `node --test`.
import { createHash, randomUUID } from 'node:crypto';

export const sha = (value) => createHash('sha256').update(String(value)).digest('hex');

export const uuid = () => randomUUID();

export const now = () => Date.now();

/** Lowercase, strip punctuation, collapse whitespace. */
export const normalize = (text = '') =>
  String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Stable identity for "the same decision text from the same source". */
export const fingerprint = (statement) => sha(normalize(statement)).slice(0, 32);

export const decisionRef = (seq) => `DEC-${seq}`;

/**
 * Accepts "DEC-12", "dec 12", "#12", "12" and returns 12. Returns null when
 * the input does not look like a decision reference.
 */
export function parseRef(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isInteger(input) && input > 0 ? input : null;
  const match = String(input).trim().match(/^(?:dec[\s_-]*|#)?(\d{1,7})$/i);
  return match ? Number(match[1]) : null;
}

export function safeJson(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export const truncate = (text = '', max = 200) => {
  const s = String(text);
  return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
};

export const clamp01 = (n) => {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.min(1, Math.max(0, x));
};

/** YYYY-MM-DD for a Date, timestamp, or parseable string; '' if invalid. */
export function isoDate(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/** Split "a, b; c\n d" into trimmed, de-duplicated, non-empty items. */
export function splitList(value) {
  if (Array.isArray(value)) return [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
  if (!value) return [];
  return [
    ...new Set(
      String(value)
        .split(/[\n;,]+/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
}

export const normalizeTags = (tags) =>
  splitList(tags)
    .map((t) => normalize(t).replace(/\s+/g, '-'))
    .filter((t) => t.length > 1 && t.length <= 40)
    .slice(0, 8);

/**
 * Pull the first JSON object or array out of model text, tolerating code
 * fences and leading prose. Returns null when nothing parses.
 */
export function extractJson(text) {
  if (!text) return null;
  const s = String(text);
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = fenced ? [fenced[1], s] : [s];
  for (const candidate of candidates) {
    const start = candidate.search(/[[{]/);
    if (start === -1) continue;
    const open = candidate[start];
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < candidate.length; i += 1) {
      const ch = candidate[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === open) depth += 1;
      else if (ch === close) {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(candidate.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

/** Message content from @forge/llm can be a string or an array of text parts. */
export function contentToText(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('');
  return String(content);
}

/** Derive "https://site.atlassian.net" from any REST `self` URL. */
export function siteFromSelf(selfUrl) {
  if (!selfUrl) return '';
  try {
    return new URL(selfUrl).origin;
  } catch {
    return '';
  }
}
