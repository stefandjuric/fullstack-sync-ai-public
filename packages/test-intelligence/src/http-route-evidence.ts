/**
 * Extract and normalize HTTP route evidence from static test observations.
 * Used by discovery normalization and traceability — does not invent routes.
 */

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export interface ExtractedHttpOperation {
  readonly method: string;
  readonly rawPath: string;
  /** Template-normalized path for catalog matching (e.g. `{draft.Id}` → `{id}`). */
  readonly canonicalPath: string;
  /** `METHOD /path` form using canonicalPath. */
  readonly apiOperation: string;
}

/**
 * Pull METHOD + path pairs from C#/JS test expression text (assertions, invocations).
 * Supports HttpClient verbs, fetch(), and explicit `POST /path` declarations.
 */
export function extractHttpOperationsFromText(text: string): ExtractedHttpOperation[] {
  if (!text || typeof text !== 'string') return [];
  const out: ExtractedHttpOperation[] = [];
  const seen = new Set<string>();

  const push = (method: string, path: string) => {
    const m = method.toUpperCase();
    if (!HTTP_METHODS.includes(m as (typeof HTTP_METHODS)[number])) return;
    const rawPath = path.trim();
    if (!rawPath.startsWith('/')) return;
    const canonicalPath = canonicalizeRoutePath(rawPath);
    const apiOperation = `${m} ${canonicalPath}`;
    if (seen.has(apiOperation)) return;
    seen.add(apiOperation);
    out.push({ method: m, rawPath, canonicalPath, apiOperation });
  };

  // Explicit "POST /api/..." declarations
  for (const match of text.matchAll(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s'"`]+)/gi)) {
    push(match[1]!, stripTrailingPunctuation(match[2]!));
  }

  // HttpClient-style: PostAsync("/path"), PostAsync($"/path/{id}"), .PostAsJsonAsync(...)
  for (const match of text.matchAll(
    /\.(Get|Post|Put|Patch|Delete)(?:AsJson)?Async\s*\(\s*\$?(?:@"|@)?["'`]([^"'`]+)["'`]/gi,
  )) {
    push(match[1]!, stripTrailingPunctuation(match[2]!));
  }

  // fetch('/path', { method: 'POST' })
  for (const match of text.matchAll(/fetch\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    const method =
      text.match(/method:\s*['"`](GET|POST|PUT|PATCH|DELETE)['"`]/i)?.[1] ?? 'GET';
    push(method, stripTrailingPunctuation(match[1]!));
  }

  return out;
}

/** Normalize interpolated / named route templates toward OpenAPI-style `{id}` segments. */
export function canonicalizeRoutePath(path: string): string {
  let p = path.trim();
  // Drop query/hash
  p = p.split('?')[0]!.split('#')[0]!;
  // C# interpolated segments like {draft.Id} or {content.Id}
  p = p.replace(/\{([^}]+)\}/g, (_full, inner: string) => {
    const trimmed = inner.trim();
    if (/^id$/i.test(trimmed)) return '{id}';
    if (/\.Id$/i.test(trimmed) || /Id$/i.test(trimmed) || /_id$/i.test(trimmed)) {
      return '{id}';
    }
    // Keep simple identifiers as-is for catalog match attempts
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) return `{${trimmed}}`;
    return '{id}';
  });
  // Collapse accidental double slashes
  p = p.replace(/\/{2,}/g, '/');
  return p;
}

/**
 * Compare API operations allowing template-parameter name differences
 * (`{draftId}` vs `{id}`) via wildcard normalization.
 */
export function apiOperationsLooselyEqual(a: string, b: string): boolean {
  const na = normalizeApiOperationKey(a);
  const nb = normalizeApiOperationKey(b);
  return na === nb;
}

export function normalizeApiOperationKey(op: string): string {
  const trimmed = op.trim();
  const withoutPrefix = trimmed.startsWith('operation:') ? trimmed.slice('operation:'.length) : trimmed;
  const parts = withoutPrefix.split(/\s+/);
  if (parts.length < 2) {
    return withoutPrefix.replace(/\{[^}]+\}/g, '{}').toLowerCase();
  }
  const method = parts[0]!.toUpperCase();
  const path = canonicalizeRoutePath(parts.slice(1).join(' ')).replace(/\{[^}]+\}/g, '{}');
  return `${method} ${path}`.toLowerCase();
}

function stripTrailingPunctuation(path: string): string {
  return path.replace(/[),.;]+$/g, '');
}
