/**
 * Deterministic character-budget packing for documentation MCP payloads.
 * Never truncates into invalid JSON. Reports UTF-16 chars and UTF-8 bytes.
 */

export const DOCS_CHARACTER_BUDGETS = [8_000, 16_000, 32_000] as const;
export const DOCS_DEFAULT_CHARACTER_BUDGET = 16_000;
export const DOCS_MAX_CHARACTER_BUDGET = 256 * 1024;

export interface PackedDocumentationPayload {
  readonly payload: Record<string, unknown>;
  readonly text: string;
  readonly serializedCharacters: number;
  readonly serializedUtf8Bytes: number;
  readonly budget: number;
  readonly truncated: boolean;
  readonly omitted: Readonly<Record<string, number>>;
  readonly insufficientBudget: boolean;
}

/**
 * Pack a documentation response under a character budget.
 * `priorityKeys` are required first; remaining array fields are shrinkable in order.
 */
export function packDocumentationPayload(
  base: Record<string, unknown>,
  options: {
    readonly characterBudget?: number;
    /** Array field names to shrink when over budget (lowest priority last). */
    readonly shrinkableArrays?: readonly string[];
    readonly requiredKeys?: readonly string[];
  } = {},
): PackedDocumentationPayload {
  const budget = clampBudget(options.characterBudget);
  const shrinkable = options.shrinkableArrays ?? [];
  const required = new Set(options.requiredKeys ?? ['ok', 'status', 'identity', 'diagnostics']);

  // Include finish() meta keys during packing so the final JSON cannot overrun the budget
  // by the wireDuplicationNote / serialized* footer.
  let candidate: Record<string, unknown> = { ...base, ...metaPlaceholders(budget) };
  let text = JSON.stringify(candidate);
  const omitted: Record<string, number> = {};

  if (text.length <= budget) {
    return finish(candidate, text, budget, false, omitted, false);
  }

  for (const key of shrinkable) {
    const arr = candidate[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    let low = 0;
    let high = arr.length;
    let bestCount = 0;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const next = {
        ...candidate,
        [key]: arr.slice(0, mid),
        truncated: true,
        omittedCounts: { ...omitted, [key]: arr.length - mid },
      };
      const nextText = JSON.stringify(next);
      if (nextText.length <= budget) {
        bestCount = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    omitted[key] = arr.length - bestCount;
    candidate = {
      ...candidate,
      [key]: arr.slice(0, bestCount),
      truncated: true,
      omittedCounts: { ...omitted },
    };
    text = JSON.stringify(candidate);
    if (text.length <= budget) {
      return finish(candidate, text, budget, true, omitted, false);
    }
  }

  // Drop non-required non-shrinkable detail keys (deterministic key order).
  const droppable = Object.keys(candidate)
    .filter((k) => !required.has(k) && !shrinkable.includes(k) && k !== 'truncated' && k !== 'omittedCounts')
    .sort((a, b) => a.localeCompare(b))
    .reverse();
  for (const key of droppable) {
    if (!(key in candidate)) continue;
    const { [key]: _removed, ...rest } = candidate;
    void _removed;
    const next = {
      ...rest,
      truncated: true,
      omittedCounts: { ...omitted, [key]: 1 },
      diagnostics: [
        ...asDiagnostics(rest.diagnostics),
        {
          code: 'INSUFFICIENT_CONTEXT_BUDGET',
          severity: 'warning',
          message: `Omitted field "${key}" to fit characterBudget=${budget}.`,
        },
      ],
    };
    omitted[key] = (omitted[key] ?? 0) + 1;
    candidate = next;
    text = JSON.stringify(candidate);
    if (text.length <= budget) {
      return finish(candidate, text, budget, true, omitted, false);
    }
  }

  const minimal = {
    ok: false,
    status: base.status ?? 'error',
    code: 'INSUFFICIENT_CONTEXT_BUDGET',
    message: `Unable to fit required documentation response within characterBudget=${budget}. Increase budget or narrow filters.`,
    identity: base.identity ?? null,
    truncated: true,
    omittedCounts: omitted,
    serializedCharacters: 0,
    serializedUtf8Bytes: 0,
  };
  text = JSON.stringify(minimal);
  if (text.length > budget) {
    // Absolute last resort: still valid tiny JSON
    const tiny = {
      ok: false,
      code: 'INSUFFICIENT_CONTEXT_BUDGET',
      message: 'Budget too small for documentation response.',
    };
    return finish(tiny, JSON.stringify(tiny), budget, true, omitted, true);
  }
  return finish(minimal, text, budget, true, omitted, true);
}

function metaPlaceholders(budget: number): Record<string, unknown> {
  return {
    // Wide placeholders so packing reserves digit width for real counts.
    serializedCharacters: 999999,
    serializedUtf8Bytes: 999999,
    characterBudget: budget,
    // Documented MCP content+structuredContent duplication cost for agents.
    wireDuplicationNote:
      'MCP returns the same JSON in content text and structuredContent; account for duplication when estimating wire size.',
  };
}

function finish(
  payload: Record<string, unknown>,
  _text: string,
  budget: number,
  truncated: boolean,
  omitted: Record<string, number>,
  insufficientBudget: boolean,
): PackedDocumentationPayload {
  const withMeta: Record<string, unknown> = {
    ...payload,
    ...metaPlaceholders(budget),
  };
  // Replace placeholders with exact sizes; digit width cannot exceed the reserved 999999.
  let finalText = JSON.stringify(withMeta);
  withMeta.serializedCharacters = finalText.length;
  withMeta.serializedUtf8Bytes = Buffer.byteLength(finalText, 'utf8');
  finalText = JSON.stringify(withMeta);
  withMeta.serializedCharacters = finalText.length;
  withMeta.serializedUtf8Bytes = Buffer.byteLength(finalText, 'utf8');
  finalText = JSON.stringify(withMeta);
  return {
    payload: withMeta,
    text: finalText,
    serializedCharacters: finalText.length,
    serializedUtf8Bytes: Buffer.byteLength(finalText, 'utf8'),
    budget,
    truncated,
    omitted,
    insufficientBudget,
  };
}

function clampBudget(value: number | undefined): number {
  if (value === undefined) return DOCS_DEFAULT_CHARACTER_BUDGET;
  if (!Number.isFinite(value)) return DOCS_DEFAULT_CHARACTER_BUDGET;
  return Math.min(DOCS_MAX_CHARACTER_BUDGET, Math.max(256, Math.floor(value)));
}

function asDiagnostics(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
}
