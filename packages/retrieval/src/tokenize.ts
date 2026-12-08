/**
 * Deterministic code-aware tokenizer supporting natural-language queries and source-code
 * identifiers (`camelCase`, `PascalCase`, `snake_case`, `SCREAMING_SNAKE_CASE`, `kebab-case`,
 * acronyms, digits, file paths, API paths, and Unicode letters/digits).
 *
 * Term-frequency handling (anti-inflation rule):
 * - Every contiguous raw lexical unit contributes exactly `1.0` to `rawTokenCount` (document length),
 *   regardless of how many sub-parts an identifier decomposes into.
 * - A simple token (1 part) contributes `1.0` to its normalized term.
 * - A compound token (2+ parts, e.g. `ContentEditorPage`, `BOOK_SUMMARY`, `card-bookmarks`)
 *   contributes `1.0` to its normalized original identifier AND `1 / parts.length` to each
 *   sub-part (so total split-part TF mass per occurrence is bounded by `1.0` and never inflates
 *   document length or lets long identifiers crowd out single-word query terms).
 * - Multi-segment API/file paths starting with `/` (e.g. `/api/example/bookmarks/{contentId}`) additionally
 *   emit their normalized path segments without inflating raw token counts beyond their segments.
 */

export interface TokenizationResult {
  /** Number of raw lexical units (used for BM25 document length `|D|`). */
  readonly rawTokenCount: number;
  /** Deterministic map of normalized term -> weighted term frequency. */
  readonly termFrequencies: ReadonlyMap<string, number>;
}

export interface QueryTerm {
  readonly term: string;
  readonly weight: number;
}

/**
 * Matches API-like slash paths such as `/api/example/bookmarks/{contentId}` or `/api/auth/login`.
 * Extracted before general tokenization so exact path queries match path literals cleanly.
 */
const API_PATH_REGEX = /\/[A-Za-z0-9._-]+(?:\/(?:\{[A-Za-z0-9._-]+\}|\$\{[A-Za-z0-9._-]+\}|:[A-Za-z0-9._-]+|[A-Za-z0-9._-]+))+/g;

/**
 * Matches contiguous Unicode word / code-identifier units, allowing internal underscores and
 * internal hyphens (so `snake_case`, `SCREAMING_SNAKE_CASE`, and `kebab-case` stay intact as
 * original identifiers before splitting into sub-parts).
 */
const RAW_TOKEN_REGEX = /[\p{L}\p{N}]+(?:[_-][\p{L}\p{N}]+)*/gu;

/**
 * Splits a single identifier segment (no `_` or `-`) into camelCase, PascalCase, acronym,
 * and letter/digit boundary parts while preserving Unicode letters and digits.
 *
 * Examples:
 * - `getUserById` -> `['get', 'user', 'by', 'id']`
 * - `ContentEditorPage` -> `['content', 'editor', 'page']`
 * - `HTTPServer` -> `['http', 'server']`
 * - `XMLHttpRequest` -> `['xml', 'http', 'request']`
 * - `parseJSON2Html` -> `['parse', 'json', '2', 'html']`
 * - `300ms` -> `['300', 'ms']`
 * - `v2` -> `['v', '2']`
 */
export function splitIdentifierSegment(segment: string): string[] {
  if (segment.length === 0) return [];
  // Insert boundaries between:
  // 1. Acronym followed by Capitalized word: `HTTPServer` -> `HTTP|Server`
  // 2. Lowercase/digit followed by Uppercase: `getUser` -> `get|User`, `v2Beta` -> `v2|Beta`
  // 3. Letter followed by Digit or Digit followed by Letter: `300ms` -> `300|ms`, `es2022` -> `es|2022`
  const separated = segment
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{L})(\p{N})/gu, '$1 $2')
    .replace(/(\p{N})(\p{L})/gu, '$1 $2');

  return separated
    .split(' ')
    .map((part) => part.toLowerCase())
    .filter((part) => part.length > 0);
}

/**
 * Decomposes one raw lexical unit into its normalized original form and sub-parts.
 *
 * Examples:
 * - `search` -> `{ original: 'search', parts: ['search'] }`
 * - `BOOK_SUMMARY` -> `{ original: 'book_summary', parts: ['book', 'summary'] }`
 * - `card-bookmarks` -> `{ original: 'card-bookmarks', parts: ['card', 'bookmarks'] }`
 * - `ContentEditorPage` -> `{ original: 'contenteditorpage', parts: ['content', 'editor', 'page'] }`
 */
export function decomposeRawToken(raw: string): { original: string; parts: string[] } {
  const normalized = raw.normalize('NFC');
  const original = normalized.toLowerCase();
  const coarseSegments = normalized.split(/[_-]+/).filter((seg) => seg.length > 0);
  const parts: string[] = [];
  for (const seg of coarseSegments) {
    parts.push(...splitIdentifierSegment(seg));
  }
  if (parts.length === 0) {
    return { original, parts: original.length > 0 ? [original] : [] };
  }
  return { original, parts };
}

/**
 * Normalizes a matched API path literal into a canonical lowercase path token where
 * `{param}`, `${param}`, and `:param` placeholders are preserved in normalized `{param}` form
 * only as exact lowercase text (e.g. `/api/example/bookmarks/{contentid}`).
 */
function normalizePathToken(rawPath: string): string {
  return rawPath
    .normalize('NFC')
    .replace(/\$\{([A-Za-z0-9._-]+)\}/g, '{$1}')
    .toLowerCase();
}

/**
 * Tokenizes source code or metadata text into a deterministic weighted term-frequency map
 * and raw lexical unit count (`rawTokenCount`).
 */
export function tokenizeText(input: string): TokenizationResult {
  if (!input || input.trim().length === 0) {
    return { rawTokenCount: 0, termFrequencies: new Map() };
  }

  const normalized = input.normalize('NFC');
  const tf = new Map<string, number>();
  let rawTokenCount = 0;

  const addTerm = (term: string, delta: number): void => {
    if (term.length === 0 || delta <= 0) return;
    tf.set(term, (tf.get(term) ?? 0) + delta);
  };

  // Extract normalized API path literals (exact path matching without inflating rawTokenCount).
  for (const match of normalized.matchAll(API_PATH_REGEX)) {
    const pathToken = normalizePathToken(match[0]);
    if (pathToken.length >= 4) {
      addTerm(pathToken, 1.0);
    }
  }

  for (const match of normalized.matchAll(RAW_TOKEN_REGEX)) {
    const raw = match[0];
    if (raw.length === 0) continue;
    rawTokenCount += 1;

    const { original, parts } = decomposeRawToken(raw);
    if (parts.length <= 1) {
      addTerm(original, 1.0);
      continue;
    }

    // Compound identifier: preserve original identifier at weight 1.0, and distribute
    // a total split mass of 1.0 evenly across its sub-parts to prevent TF inflation.
    addTerm(original, 1.0);
    const partWeight = 1.0 / parts.length;
    for (const part of parts) {
      if (part === original) continue;
      addTerm(part, partWeight);
    }
  }

  return { rawTokenCount, termFrequencies: tf };
}

/**
 * Tokenizes a natural-language or code query into deterministic unique query terms with
 * anti-inflation query weights.
 *
 * - Simple query words receive weight `1.0`.
 * - Compound query identifiers emit their normalized original form (`1.0`) plus each sub-part
 *   at `1 / parts.length` (capped at `1.0` if a term also appears standalone in the query).
 * - Output is sorted lexicographically by `term` so floating-point summation order is 100% deterministic.
 */
export function tokenizeQuery(query: string): QueryTerm[] {
  if (!query || query.trim().length === 0) return [];

  const normalized = query.normalize('NFC');
  const weights = new Map<string, number>();

  const register = (term: string, weight: number): void => {
    if (term.length === 0 || weight <= 0) return;
    const prev = weights.get(term) ?? 0;
    // Cap per-term query weight at 1.0 so compound expansion or repeated words do not
    // artificially dominate other query terms.
    weights.set(term, Math.min(1.0, Math.max(prev, weight)));
  };

  for (const match of normalized.matchAll(API_PATH_REGEX)) {
    const pathToken = normalizePathToken(match[0]);
    if (pathToken.length >= 4) {
      register(pathToken, 1.0);
    }
  }

  for (const match of normalized.matchAll(RAW_TOKEN_REGEX)) {
    const raw = match[0];
    if (raw.length === 0) continue;
    const { original, parts } = decomposeRawToken(raw);
    if (parts.length <= 1) {
      register(original, 1.0);
      continue;
    }
    register(original, 1.0);
    const partWeight = 1.0 / parts.length;
    for (const part of parts) {
      if (part === original) continue;
      register(part, partWeight);
    }
  }

  return [...weights.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([term, weight]) => ({ term, weight }));
}
