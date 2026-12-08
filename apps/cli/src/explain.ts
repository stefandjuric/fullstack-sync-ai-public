import { RULE_IDS, type RuleId } from '@fssync/core';

export interface ExplanationEntry {
  readonly id: string;
  readonly category: 'contract-error' | 'unresolved-pattern' | 'topic';
  readonly defaultSeverity: 'error' | 'warning' | 'info';
  readonly title: string;
  readonly summary: string;
  readonly isConfirmedDefect: boolean;
  readonly howToResolve: readonly string[];
}

export const EXPLANATION_CATALOG: readonly ExplanationEntry[] = [
  {
    id: 'ENDPOINT_NOT_FOUND',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Endpoint path not found in OpenAPI contract',
    summary:
      'A statically resolved frontend API call targets a path that does not match any path template in the configured OpenAPI 3.x JSON contract.',
    isConfirmedDefect: true,
    howToResolve: [
      'Check for typos or missing API prefix (for example /api/...) in the frontend call.',
      'Confirm the OpenAPI artifact is up to date with your backend routes.',
    ],
  },
  {
    id: 'HTTP_METHOD_MISMATCH',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'HTTP method not declared for matched OpenAPI path',
    summary:
      'The path exists in the OpenAPI contract, but the statically resolved HTTP verb (GET/POST/PUT/PATCH/DELETE) is not defined on that path.',
    isConfirmedDefect: true,
    howToResolve: [
      'Verify whether the frontend should call a different HTTP method or the backend route changed.',
    ],
  },
  {
    id: 'MISSING_REQUIRED_REQUEST_FIELD',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Required request field missing from static payload',
    summary:
      'The OpenAPI requestBody schema marks a property as required, and the statically inferred frontend payload object omits it.',
    isConfirmedDefect: true,
    howToResolve: [
      'Include the required property in the frontend request payload or update the OpenAPI schema if it is optional.',
    ],
  },
  {
    id: 'UNKNOWN_REQUEST_FIELD',
    category: 'contract-error',
    defaultSeverity: 'warning',
    title: 'Unexpected property sent to strict OpenAPI schema',
    summary:
      'Reported only when the OpenAPI schema explicitly sets additionalProperties: false and the frontend payload includes an undeclared property.',
    isConfirmedDefect: true,
    howToResolve: [
      'Remove the extra property from the frontend payload or declare it in the OpenAPI request schema.',
    ],
  },
  {
    id: 'INVALID_ENUM_VALUE',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Literal request or query value violates OpenAPI enum',
    summary:
      'A statically known literal value passed in the request body or query parameters is outside the OpenAPI enum list.',
    isConfirmedDefect: true,
    howToResolve: [
      'Align the frontend literal value with the allowed OpenAPI enum values, or regenerate OpenAPI if a new value was added.',
    ],
  },
  {
    id: 'REQUEST_FIELD_TYPE_MISMATCH',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Top-level request field type disagrees with OpenAPI',
    summary:
      'A statically inferred primitive/object/array type for a top-level request body field conflicts with the OpenAPI schema.',
    isConfirmedDefect: true,
    howToResolve: [
      'Fix the TypeScript payload type or value conversion to match the contract schema.',
    ],
  },
  {
    id: 'NESTED_REQUEST_FIELD_MISMATCH',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Nested request property mismatch against OpenAPI',
    summary:
      'A nested object property inside the statically analyzed request payload disagrees with the OpenAPI object schema.',
    isConfirmedDefect: true,
    howToResolve: [
      'Inspect the reported nested property path and reconcile the TypeScript payload shape with the OpenAPI schema.',
    ],
  },
  {
    id: 'REQUEST_ARRAY_ITEM_MISMATCH',
    category: 'contract-error',
    defaultSeverity: 'error',
    title: 'Request array element type disagrees with OpenAPI items schema',
    summary:
      'The statically inferred element type of an array sent in the request payload does not match the OpenAPI array items schema.',
    isConfirmedDefect: true,
    howToResolve: [
      'Check the element type of the array payload against the OpenAPI items definition.',
    ],
  },
  {
    id: 'RESPONSE_TYPE_MISMATCH',
    category: 'contract-error',
    defaultSeverity: 'warning',
    title: 'Declared TypeScript response shape disagrees with OpenAPI response',
    summary:
      'When both the TypeScript response type and OpenAPI response schema are concrete (non-unknown), their structures or primitive types disagree.',
    isConfirmedDefect: true,
    howToResolve: [
      'Regenerate or update the frontend response DTO type, or confirm whether the backend OpenAPI response changed.',
    ],
  },
  {
    id: 'UNRESOLVED_CALL',
    category: 'unresolved-pattern',
    defaultSeverity: 'warning',
    title: 'API call could not be statically resolved (NOT a confirmed defect)',
    summary:
      'FullStack Sync AI prefers a missed issue over a guessed one. Dynamic URLs, computed paths, or unsupported wrapper patterns are reported as UNRESOLVED_CALL instead of guessing an endpoint.',
    isConfirmedDefect: false,
    howToResolve: [
      'Do NOT treat UNRESOLVED_CALL as a confirmed runtime API bug.',
      'Verify dynamic endpoints manually or simplify static path templates where practical.',
    ],
  },
  {
    id: 'supported',
    category: 'topic',
    defaultSeverity: 'info',
    title: 'Supported static analysis stack and boundaries',
    summary:
      'FullStack Sync AI statically analyzes React/TypeScript (.ts/.tsx) frontends, TanStack Query cache relationships, NestJS TypeScript backends, an ASP.NET Core static subset (no .NET SDK required), and local OpenAPI 3.x JSON contracts (local #/ refs only).',
    isConfirmedDefect: false,
    howToResolve: [
      'Supported: fetch(), axios.*, typed API wrappers, React components/hooks, Zustand create() hooks, TanStack Query (useQuery/useMutation/key factories/prefix invalidation/setQueryData), NestJS (@Controller/@Get..@Delete/DTOs/DI/guards/modules), ASP.NET Core static subset (literal [Route]/[Http*], MapGet..MapDelete, MapGroup, [Authorize], AddScoped/Transient/Singleton), and local OpenAPI 3.x JSON.',
      'Unsupported / out of scope: runtime code execution, remote OpenAPI URLs, Swagger 2.0, OpenAPI YAML, React Native, Vue/Angular/Svelte, dynamic runtime URL or decorator expressions, and full C# Roslyn semantic inheritance/partial-class analysis.',
    ],
  },
  {
    id: 'exit-codes',
    category: 'topic',
    defaultSeverity: 'info',
    title: 'CLI exit codes',
    summary:
      'Exit 0: command succeeded with zero error findings (or --help/--version/explain). Exit 1: scan completed with one or more error findings. Exit 2: usage, configuration, OpenAPI, discovery ambiguity, doctor failure, or I/O error.',
    isConfirmedDefect: false,
    howToResolve: ['Use exit code 1 in CI to gate confirmed contract errors while treating exit code 2 as a setup/config failure.'],
  },
  {
    id: 'modes',
    category: 'topic',
    defaultSeverity: 'info',
    title: 'Stable production vs experimental MCP modes',
    summary:
      'Default MCP mode is stable production compact context. Experimental modes ("experimental-hybrid", "experimental-adaptive-graph-first") and experimental tools ("analyze_api_change") are strictly opt-in.',
    isConfirmedDefect: false,
    howToResolve: [
      'Keep stable defaults unless explicitly testing opt-in experimental retrieval.',
      'Experimental retrieval has not been promoted to production default.',
    ],
  },
];

// Compile-time check that every RuleId is documented in EXPLANATION_CATALOG.
const catalogIds = new Set(EXPLANATION_CATALOG.map((e) => e.id));
export const MISSING_RULE_DOCS: readonly RuleId[] = RULE_IDS.filter((id) => !catalogIds.has(id));

export function lookupExplanation(topic?: string): {
  readonly found: boolean;
  readonly entries: readonly ExplanationEntry[];
  readonly query?: string;
} {
  if (!topic || topic.trim().length === 0) {
    return { found: true, entries: EXPLANATION_CATALOG };
  }
  const normalized = topic.trim().toLowerCase();
  const exact = EXPLANATION_CATALOG.find((e) => e.id.toLowerCase() === normalized);
  if (exact) {
    return { found: true, entries: [exact], query: topic };
  }
  const partial = EXPLANATION_CATALOG.filter(
    (e) =>
      e.id.toLowerCase().includes(normalized) ||
      e.title.toLowerCase().includes(normalized) ||
      e.category.toLowerCase().includes(normalized),
  );
  if (partial.length > 0) {
    return { found: true, entries: partial, query: topic };
  }
  return { found: false, entries: [], query: topic };
}

export function renderExplanationsConsole(entries: readonly ExplanationEntry[]): string {
  const lines: string[] = [];
  for (const entry of entries) {
    lines.push(`${entry.id} [${entry.defaultSeverity}] — ${entry.title}`);
    lines.push(`  Category: ${entry.category} | Confirmed API defect: ${entry.isConfirmedDefect ? 'yes' : 'no'}`);
    lines.push(`  ${entry.summary}`);
    for (const step of entry.howToResolve) {
      lines.push(`  - ${step}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
