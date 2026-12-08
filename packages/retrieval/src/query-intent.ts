import { decomposeRawToken, tokenizeQuery } from './tokenize.js';

/**
 * Deterministic, explainable query-intent classification for experimental adaptive ranking.
 *
 * Explicit caller-provided seeds remain authoritative and are never replaced by inferred intent.
 * Classification is a ranking heuristic, not a calibrated confidence probability.
 */

export const QUERY_INTENT_VERSION = '1.0.0-experimental' as const;

export type QueryIntentCategory =
  | 'exact-symbol'
  | 'qualified-symbol'
  | 'natural-language-feature'
  | 'api-contract'
  | 'dependency-impact'
  | 'cross-layer-flow'
  | 'test-specific'
  | 'similar-implementation'
  | 'general-ambiguous';

export interface QueryIntentSignal {
  readonly category: QueryIntentCategory;
  readonly reason: string;
  readonly weight: number;
}

export interface ExtractedIdentifier {
  readonly raw: string;
  readonly simpleName: string;
  readonly qualified: boolean;
  readonly embeddedInNaturalLanguage: boolean;
}

export interface QueryIntentClassification {
  readonly version: typeof QUERY_INTENT_VERSION;
  readonly query: string;
  /** Primary category used for weight selection (conservative fallback to general-ambiguous). */
  readonly primary: QueryIntentCategory;
  readonly mixed: boolean;
  readonly signals: readonly QueryIntentSignal[];
  readonly identifiers: readonly ExtractedIdentifier[];
  readonly reasons: readonly string[];
}

const QUALIFIED_SYMBOL_RE =
  /^(?:[A-Za-z_][\w]*(?:::[A-Za-z_][\w]*|\.[A-Za-z_][\w]*)+)$|^[A-Za-z_][\w]*(?:\\[A-Za-z_][\w]*)+$/;
/** CamelCase / leading-underscore / mixed identifiers (Semble-like strong symbol shape). */
const SHAPED_SYMBOL_RE =
  /^(?:_[A-Za-z0-9_]*|[A-Z][A-Za-z0-9]*|[A-Za-z][A-Za-z0-9]*[A-Z_][A-Za-z0-9_]*)$/;
/** Single code-like token including lowercase function names (`update`, `login`). */
const SIMPLE_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const EMBEDDED_SYMBOL_RE =
  /\b(?:[A-Z][a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*|[a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]+)\b/g;
const IDENT_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'for',
  'to',
  'of',
  'in',
  'on',
  'is',
  'how',
  'what',
  'why',
  'when',
  'where',
  'which',
  'who',
  'does',
  'do',
  'with',
  'from',
  'this',
  'that',
  'into',
]);
const API_METHOD_PATH_RE = /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9._{}/*-]+)/i;
const API_PATH_RE = /\/api\/[A-Za-z0-9._{}/*-]+/i;
const OPERATION_ID_HINT_RE = /\b(?:operation(?:Id)?|openapi|endpoint|contract)\b/i;
const IMPACT_HINT_RE =
  /\b(?:impact|dependenc(?:y|ies)|dependents?|callers?|callee|change.?impact|who.?calls)\b/i;
const CROSS_LAYER_HINT_RE =
  /\b(?:cross[- ]?layer|frontend|backend|react|\.net|asp\.?net|full[- ]?stack|end[- ]?to[- ]?end)\b/i;
const TEST_HINT_RE = /\b(?:test|spec|vitest|jest|xunit|nunit|mstest|coverage|assertion)\b/i;
const SIMILAR_HINT_RE = /\b(?:similar|like|example|pattern|how(?:\s+do(?:es)?|\s+to)|implement)\b/i;
const FEATURE_HINT_RE =
  /\b(?:feature|page|flow|checkout|auth(?:entication|orization)?|login|payment|bookmark)\b/i;

function extractSimpleName(raw: string): string {
  for (const sep of ['::', '\\', '->', '.']) {
    if (raw.includes(sep)) return raw.split(sep).pop() ?? raw;
  }
  return raw;
}

function collectIdentifiers(query: string): ExtractedIdentifier[] {
  const trimmed = query.trim();
  const out: ExtractedIdentifier[] = [];
  const seen = new Set<string>();

  const push = (raw: string, embedded: boolean): void => {
    const key = raw.toLowerCase();
    if (seen.has(key) || raw.length < 2) return;
    seen.add(key);
    const qualified =
      raw.includes('::') || raw.includes('.') || raw.includes('\\') || raw.includes('->');
    out.push({
      raw,
      simpleName: extractSimpleName(raw),
      qualified,
      embeddedInNaturalLanguage: embedded,
    });
  };

  if (
    QUALIFIED_SYMBOL_RE.test(trimmed) ||
    SHAPED_SYMBOL_RE.test(trimmed) ||
    (SIMPLE_IDENT_RE.test(trimmed) && !IDENT_STOPWORDS.has(trimmed.toLowerCase()))
  ) {
    push(trimmed, false);
  }

  for (const match of trimmed.matchAll(EMBEDDED_SYMBOL_RE)) {
    push(match[0]!, true);
  }

  // Path / file-like tokens that decompose into useful symbol parts.
  for (const term of tokenizeQuery(trimmed)) {
    if (term.term.includes('/') || term.term.includes('.')) continue;
    const { parts } = decomposeRawToken(term.term);
    if (parts.length >= 2 && /^[a-z]+(?:[A-Z][a-z0-9]+)+$/.test(term.term) === false) {
      // keep compound originals already handled via embedded regex
    }
  }

  return out.sort((a, b) => a.raw.localeCompare(b.raw));
}

/**
 * Classify a free-text retrieval query into explainable intent categories.
 * Mixed intents are allowed; primary selection is conservative.
 */
export function classifyQueryIntent(query: string): QueryIntentClassification {
  const normalized = (query ?? '').normalize('NFC').trim();
  const signals: QueryIntentSignal[] = [];
  const identifiers = collectIdentifiers(normalized);

  if (!normalized) {
    return {
      version: QUERY_INTENT_VERSION,
      query: normalized,
      primary: 'general-ambiguous',
      mixed: false,
      signals: [
        {
          category: 'general-ambiguous',
          reason: 'empty-query',
          weight: 1,
        },
      ],
      identifiers: [],
      reasons: ['empty-query → general-ambiguous'],
    };
  }

  const qualifiedWhole = QUALIFIED_SYMBOL_RE.test(normalized);
  const shapedBare = !qualifiedWhole && SHAPED_SYMBOL_RE.test(normalized);
  const simpleBare =
    !qualifiedWhole &&
    !shapedBare &&
    SIMPLE_IDENT_RE.test(normalized) &&
    !IDENT_STOPWORDS.has(normalized.toLowerCase());
  const bare = shapedBare || simpleBare;

  if (qualifiedWhole) {
    signals.push({
      category: 'qualified-symbol',
      reason: 'whole-query-qualified-identifier',
      weight: 1.0,
    });
  } else if (shapedBare) {
    signals.push({
      category: 'exact-symbol',
      reason: 'whole-query-symbol-shaped-identifier',
      weight: 1.0,
    });
  } else if (simpleBare) {
    signals.push({
      category: 'exact-symbol',
      reason: 'whole-query-simple-identifier',
      weight: 0.95,
    });
  }

  if (API_METHOD_PATH_RE.test(normalized) || API_PATH_RE.test(normalized) || OPERATION_ID_HINT_RE.test(normalized)) {
    signals.push({
      category: 'api-contract',
      reason: 'http-method-path-or-operation-hint',
      weight: 0.9,
    });
  }

  if (IMPACT_HINT_RE.test(normalized)) {
    signals.push({
      category: 'dependency-impact',
      reason: 'dependency-or-impact-vocabulary',
      weight: 0.85,
    });
  }

  if (CROSS_LAYER_HINT_RE.test(normalized)) {
    signals.push({
      category: 'cross-layer-flow',
      reason: 'cross-layer-vocabulary',
      weight: 0.8,
    });
  }

  if (TEST_HINT_RE.test(normalized)) {
    signals.push({
      category: 'test-specific',
      reason: 'test-vocabulary',
      weight: 0.8,
    });
  }

  if (SIMILAR_HINT_RE.test(normalized)) {
    signals.push({
      category: 'similar-implementation',
      reason: 'similarity-or-howto-vocabulary',
      weight: 0.7,
    });
  }

  if (FEATURE_HINT_RE.test(normalized) || (identifiers.some((i) => i.embeddedInNaturalLanguage) && !bare && !qualifiedWhole)) {
    signals.push({
      category: 'natural-language-feature',
      reason: identifiers.some((i) => i.embeddedInNaturalLanguage)
        ? 'nl-with-embedded-identifiers'
        : 'feature-vocabulary',
      weight: 0.75,
    });
  }

  if (signals.length === 0) {
    signals.push({
      category: 'general-ambiguous',
      reason: 'no-strong-intent-signal',
      weight: 1.0,
    });
  }

  signals.sort(
    (a, b) =>
      b.weight - a.weight ||
      a.category.localeCompare(b.category) ||
      a.reason.localeCompare(b.reason),
  );

  const primary = signals[0]!.category;
  const distinct = new Set(signals.map((s) => s.category));
  const mixed = distinct.size > 1;
  const reasons = signals.map((s) => `${s.category}: ${s.reason} (w=${s.weight})`);

  return {
    version: QUERY_INTENT_VERSION,
    query: normalized,
    primary,
    mixed,
    signals,
    identifiers,
    reasons,
  };
}
