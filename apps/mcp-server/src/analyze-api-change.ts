import type { TaskOperationContract } from '@fssync/context';
import {
  analyzeChangeImpact,
  pathSpecificity,
  pathsMatch,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { HTTP_METHODS, type ApiContract, type ContractOperation, type HttpMethod } from '@fssync/openapi';
import {
  ADAPTIVE_GRAPH_FIRST_DEFAULT_MAX_UTF8_BYTES,
  assembleVerifiedAdaptiveGraphFirstContext,
  type AdaptiveChunkEntry,
  type AdaptiveCompleteFileEntry,
} from './adaptive-graph-first.js';
import type { CachedHybridIndex, HybridExecutionHooks } from './hybrid-context.js';
import { ToolInputError } from './paths.js';

export const ANALYZE_API_CHANGE_TOOL_NAME = 'analyze_api_change' as const;
export const ANALYZE_API_CHANGE_VERSION = '0.1.0-experimental-task-operation' as const;
export const ANALYZE_API_CHANGE_DEFAULT_MAX_UTF8_BYTES = 24_000;
export const ANALYZE_API_CHANGE_MAX_UTF8_BYTES_CAP = ADAPTIVE_GRAPH_FIRST_DEFAULT_MAX_UTF8_BYTES; // 36,000 B

export interface AnalyzeApiChangeRequest {
  readonly method?: string;
  readonly path?: string;
  readonly operationId?: string;
  readonly intendedChange?: string;
  readonly symbols?: ReadonlyArray<{ readonly name: string; readonly file?: string }>;
  readonly maxDepth?: number;
  readonly maxUtf8Bytes?: number;
  readonly includeCompleteFiles?: boolean;
}

export interface ApiChangeDirectCaller {
  readonly nodeId: string;
  readonly nodeType: string;
  readonly name: string;
  readonly file: string;
  readonly lines: readonly number[];
}

export interface ApiChangeDependent {
  readonly nodeId: string;
  readonly nodeType: string;
  readonly name: string;
  readonly file?: string;
  readonly depth: number;
  readonly viaEdges: readonly string[];
}

export interface ApiChangeStaticCacheClue {
  readonly file: string;
  readonly line: number;
  readonly kind: 'queryKey' | 'invalidateQueries' | 'removeQueries' | 'useQuery' | 'useMutation';
  readonly excerpt: string;
}

export interface AnalyzeApiChangeEnvelope {
  readonly version: typeof ANALYZE_API_CHANGE_VERSION;
  readonly experimental: true;
  readonly sourceUntrusted: true;
  readonly snapshotFingerprint: string;
  readonly target: {
    readonly method: HttpMethod;
    readonly path: string;
    readonly operationId?: string;
    readonly intendedChange?: string;
  };
  readonly contract: {
    readonly method: HttpMethod;
    readonly path: string;
    readonly operationId?: string;
    readonly parameters: ContractOperation['parameters'];
    readonly requestBody?: ContractOperation['requestBody'];
    readonly responses: ContractOperation['responses'];
  };
  readonly directCallers: readonly ApiChangeDirectCaller[];
  readonly relatedTypes: readonly string[];
  readonly transitiveDependents: readonly ApiChangeDependent[];
  readonly cacheAndMutationClues: readonly ApiChangeStaticCacheClue[];
  readonly completeFiles: readonly AdaptiveCompleteFileEntry[];
  readonly fragments: readonly AdaptiveChunkEntry[];
  readonly potentialImpactAreas: readonly string[];
  readonly uncertainty: readonly string[];
  readonly omissions: {
    readonly transitiveDependentsTruncated: number;
    readonly completeFilesDemotedByBudget: number;
    readonly fragmentsDroppedByBudget: number;
    readonly diagnosticsCount: number;
    readonly analysisOmissionsCount: number;
  };
  readonly suggestedVerification: readonly string[];
  readonly budget: {
    readonly requestedMaxUtf8Bytes: number;
    readonly effectiveMaxUtf8Bytes: number;
    readonly finalSerializedChars: number;
    readonly finalSerializedUtf8Bytes: number;
  };
  readonly timing: {
    readonly cached: boolean;
    readonly analysisDurationMs: number;
    readonly assemblyDurationMs: number;
  };
}

function isHttpMethod(value: string): value is HttpMethod {
  return (HTTP_METHODS as readonly string[]).includes(value);
}

export function resolveContractOperation(
  contract: ApiContract,
  request: { readonly method?: string; readonly path?: string; readonly operationId?: string },
): ContractOperation {
  if (request.operationId && request.operationId.trim().length > 0) {
    const wanted = request.operationId.trim();
    const byId = contract.operations.filter((op) => op.operationId === wanted);
    if (byId.length === 1 && byId[0]) {
      return byId[0];
    }
    if (byId.length > 1) {
      throw new ToolInputError(
        `Multiple OpenAPI operations match operationId "${wanted}". Specify method and path explicitly.`,
      );
    }
    if (!request.method && !request.path) {
      throw new ToolInputError(`No OpenAPI operation matches operationId "${wanted}".`);
    }
  }

  if (!request.method || !request.path) {
    throw new ToolInputError(
      'Provide either operationId or both method and path to identify the target API operation.',
    );
  }
  const normalizedMethod = request.method.trim().toUpperCase();
  if (!isHttpMethod(normalizedMethod)) {
    throw new ToolInputError(`method must be one of ${HTTP_METHODS.join(', ')}.`);
  }
  const rawPath = request.path.trim();
  if (rawPath.length === 0) {
    throw new ToolInputError('path must be a non-empty OpenAPI or concrete path.');
  }

  const matches = contract.operations.filter(
    (op) => op.method === normalizedMethod && pathsMatch(op.path, rawPath),
  );
  if (matches.length === 0) {
    throw new ToolInputError(`No ${normalizedMethod} OpenAPI operation matches "${rawPath}".`);
  }
  const ranked = [...matches].sort(
    (a, b) => pathSpecificity(b.path, rawPath) - pathSpecificity(a.path, rawPath),
  );
  const best = ranked[0]!;
  const second = ranked[1];
  if (
    second &&
    pathSpecificity(best.path, rawPath) === pathSpecificity(second.path, rawPath) &&
    best.path !== second.path
  ) {
    throw new ToolInputError(
      `Ambiguous operation match for ${normalizedMethod} ${rawPath}: ${ranked.map((r) => r.path).join(', ')}. Pass the exact OpenAPI path.`,
    );
  }
  return best;
}

const CACHE_CLUE_PATTERNS: ReadonlyArray<{
  readonly kind: ApiChangeStaticCacheClue['kind'];
  readonly re: RegExp;
}> = [
  { kind: 'invalidateQueries', re: /\binvalidateQueries\s*\(/ },
  { kind: 'removeQueries', re: /\bremoveQueries\s*\(/ },
  { kind: 'queryKey', re: /\bqueryKey\s*:/ },
  { kind: 'useMutation', re: /\buseMutation\s*[<(]/ },
  { kind: 'useQuery', re: /\buse(?:Infinite)?Query\s*[<(]/ },
];

function extractStaticCacheClues(
  completeFiles: readonly AdaptiveCompleteFileEntry[],
  fragments: readonly AdaptiveChunkEntry[],
): ApiChangeStaticCacheClue[] {
  const seen = new Set<string>();
  const clues: ApiChangeStaticCacheClue[] = [];

  const scanText = (file: string, text: string, startLine: number): void => {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i] ?? '';
      const lineNumber = startLine + i;
      for (const pat of CACHE_CLUE_PATTERNS) {
        if (!pat.re.test(lineText)) continue;
        const key = `${file}:${lineNumber}:${pat.kind}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const trimmed = lineText.trim();
        clues.push({
          file,
          line: lineNumber,
          kind: pat.kind,
          excerpt: trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed,
        });
        if (clues.length >= 24) return;
      }
    }
  };

  for (const cf of completeFiles) {
    scanText(cf.f, cf.text, cf.span[0]);
    if (clues.length >= 24) break;
  }
  if (clues.length < 24) {
    for (const frag of fragments) {
      scanText(frag.f, frag.text, frag.span[0]);
      if (clues.length >= 24) break;
    }
  }

  return clues;
}

function resolveFileRef(ref: string, fileTable: Readonly<Record<string, string>>): string {
  return fileTable[ref] ?? ref;
}

function collectRelatedTypeNames(
  operation: ContractOperation,
  completeFiles: readonly AdaptiveCompleteFileEntry[],
  fragments: readonly AdaptiveChunkEntry[],
): string[] {
  const found = new Set<string>();
  const scanSchema = (schema: unknown): void => {
    if (!schema || typeof schema !== 'object') return;
    const obj = schema as Record<string, unknown>;
    if (typeof obj.name === 'string' && obj.name.length > 0) found.add(obj.name);
    if (typeof obj.ref === 'string' && obj.ref.length > 0) {
      const seg = obj.ref.split('/').pop();
      if (seg) found.add(seg);
    }
    for (const val of Object.values(obj)) {
      if (Array.isArray(val)) {
        for (const item of val) scanSchema(item);
      } else if (val && typeof val === 'object') {
        scanSchema(val);
      }
    }
  };
  scanSchema(operation.requestBody);
  scanSchema(operation.responses);

  const typeRefRe = /\b(?:api|useQuery|useInfiniteQuery|useMutation)<\s*([A-Z][A-Za-z0-9_]*)/g;
  const importTypeRe = /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"][^'"]*(?:types|models|api\.generated|contracts)[^'"]*['"]/g;
  const scanSource = (text: string): void => {
    for (const m of text.matchAll(typeRefRe)) {
      if (m[1]) found.add(m[1]);
    }
    for (const m of text.matchAll(importTypeRe)) {
      const list = (m[1] ?? '')
        .split(',')
        .map((s) => s.replace(/^\s*type\s+/, '').split(/\s+as\s+/)[0]?.trim())
        .filter((s): s is string => Boolean(s && /^[A-Z]/.test(s)));
      for (const name of list) found.add(name);
    }
  };
  for (const cf of completeFiles) scanSource(cf.text);
  for (const fr of fragments) scanSource(fr.text);

  return [...found].sort().slice(0, 24);
}

export function assembleAnalyzeApiChange(params: {
  readonly projectRoot: string;
  readonly snapshotFingerprint: string;
  readonly snapshot: ProjectGraphSnapshot;
  readonly contract: ApiContract;
  readonly operations: readonly TaskOperationContract[];
  readonly hybridIndex: CachedHybridIndex;
  readonly request: AnalyzeApiChangeRequest;
  readonly maxOutputChars: number;
  readonly cached: boolean;
  readonly hooks?: HybridExecutionHooks;
}): AnalyzeApiChangeEnvelope {
  const started = Date.now();
  const op = resolveContractOperation(params.contract, params.request);

  const requestedMaxUtf8Bytes =
    params.request.maxUtf8Bytes ?? ANALYZE_API_CHANGE_DEFAULT_MAX_UTF8_BYTES;
  if (!Number.isInteger(requestedMaxUtf8Bytes) || requestedMaxUtf8Bytes < 2_000) {
    throw new ToolInputError('maxUtf8Bytes must be an integer >= 2000.');
  }
  const effectiveMaxUtf8Bytes = Math.min(
    requestedMaxUtf8Bytes,
    ANALYZE_API_CHANGE_MAX_UTF8_BYTES_CAP,
    params.maxOutputChars,
  );
  const maxDepth = Math.min(Math.max(params.request.maxDepth ?? 4, 1), 6);

  // 1. Direct callers & transitive dependents from existing graph + impact engine.
  const nodeById = new Map(params.snapshot.nodes.map((node) => [node.id, node]));
  const endpointNode = params.snapshot.nodes.find(
    (node) => node.type === 'API_OPERATION' && node.name === `${op.method} ${op.path}`,
  );

  const directCallers: ApiChangeDirectCaller[] = [];
  if (endpointNode) {
    const outgoingConsumes = params.snapshot.edges.filter(
      (edge) => edge.type === 'CONSUMES_API' && edge.source === endpointNode.id,
    );
    const callerLinesByNode = new Map<string, Set<number>>();
    for (const edge of outgoingConsumes) {
      const set = callerLinesByNode.get(edge.target) ?? new Set<number>();
      for (const ev of edge.evidence ?? []) {
        const lineMatch = /:(\d+)(?::\d+)?$/.exec(ev);
        if (lineMatch?.[1]) set.add(Number.parseInt(lineMatch[1], 10));
      }
      callerLinesByNode.set(edge.target, set);
    }
    for (const [nodeId, lines] of callerLinesByNode.entries()) {
      const node = nodeById.get(nodeId);
      if (!node) continue;
      if (node.location?.line !== undefined) lines.add(node.location.line);
      directCallers.push({
        nodeId: node.id,
        nodeType: node.type,
        name: node.name,
        file: node.filePath ?? '',
        lines: [...lines].sort((a, b) => a - b),
      });
    }
    directCallers.sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
  }

  let transitiveDependents: ApiChangeDependent[] = [];
  let transitiveDependentsTruncated = 0;
  if (endpointNode) {
    const impact = analyzeChangeImpact(params.snapshot, {
      nodeId: endpointNode.id,
      maxDepth,
      relation: 'semantic',
      limit: 50,
    });
    const directIds = new Set(directCallers.map((c) => c.nodeId));
    const nonDirect = impact.impacted
      .filter((entry) => !directIds.has(entry.id))
      .map((entry) => ({
        nodeId: entry.id,
        nodeType: entry.type,
        name: entry.name,
        ...(entry.filePath ? { file: entry.filePath } : {}),
        depth: entry.distance,
        viaEdges: entry.edges.map((e) => e.type),
      }));
    const MAX_DEPS = 20;
    if (nonDirect.length > MAX_DEPS) {
      transitiveDependentsTruncated = nonDirect.length - MAX_DEPS + impact.pagination.omitted;
      transitiveDependents = nonDirect.slice(0, MAX_DEPS);
    } else {
      transitiveDependentsTruncated = impact.pagination.omitted;
      transitiveDependents = nonDirect;
    }
  }

  // 2. Reuse verified graph-first + complete-file context assembly for source evidence.
  // Reserve headroom for contract + callers + impact metadata so total stays inside effectiveMaxUtf8Bytes.
  const subBudget = Math.max(4_000, Math.floor(effectiveMaxUtf8Bytes * 0.65));
  const queryParts = [
    `${op.method} ${op.path}`,
    op.operationId ?? '',
    params.request.intendedChange ?? '',
  ]
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const adaptive = assembleVerifiedAdaptiveGraphFirstContext({
    projectRoot: params.projectRoot,
    snapshotFingerprint: params.snapshotFingerprint,
    snapshot: params.snapshot,
    operations: params.operations,
    hybridIndex: params.hybridIndex,
    request: {
      operations: [`${op.method} ${op.path}`],
      ...(params.request.symbols && params.request.symbols.length > 0
        ? { symbols: [...params.request.symbols] }
        : {}),
      query: queryParts.join(' '),
      direction: 'dependents',
      maxDepth,
      characterBudget: subBudget,
      maxUtf8Bytes: subBudget,
      includeCompleteFiles: params.request.includeCompleteFiles ?? true,
    },
    maxOutputChars: subBudget,
    ...(params.hooks ? { hooks: params.hooks } : {}),
  });

  // Resolve compact file table references in completeFiles and fragments so callers get
  // unambiguous relative file paths (no dangling f0/f1 keys outside the adaptive envelope).
  const resolvedCompleteFiles: AdaptiveCompleteFileEntry[] = adaptive.completeFiles.map((cf) => ({
    ...cf,
    f: resolveFileRef(cf.f, adaptive.files),
  }));
  const resolvedFragments: AdaptiveChunkEntry[] = adaptive.chunks.map((chunk) => ({
    ...chunk,
    f: resolveFileRef(chunk.f, adaptive.files),
  }));

  const cacheAndMutationClues = extractStaticCacheClues(
    resolvedCompleteFiles,
    resolvedFragments,
  );
  const relatedTypes = collectRelatedTypeNames(op, resolvedCompleteFiles, resolvedFragments);

  const potentialImpactAreas: string[] = [];
  if (directCallers.length > 0) {
    potentialImpactAreas.push(
      `${directCallers.length} statically detected frontend caller(s) across ${new Set(directCallers.map((c) => c.file)).size} file(s).`,
    );
  } else {
    potentialImpactAreas.push(
      'No direct static frontend callers matched this OpenAPI operation; check unresolved/dynamic calls.',
    );
  }
  if (transitiveDependents.length > 0) {
    potentialImpactAreas.push(
      `${transitiveDependents.length + transitiveDependentsTruncated} static semantic dependent(s) up to depth ${maxDepth}.`,
    );
  }
  if (cacheAndMutationClues.length > 0) {
    potentialImpactAreas.push(
      `${cacheAndMutationClues.length} static query/cache/mutation clue(s) observed in retrieved caller sources.`,
    );
  }
  if (relatedTypes.length > 0) {
    potentialImpactAreas.push(`Related statically observed type names: ${relatedTypes.slice(0, 8).join(', ')}.`);
  }

  const uncertainty: string[] = [
    'Static frontend AST + OpenAPI analysis does not inspect backend server handlers (e.g. C#/ASP.NET Core controllers) or database constraints.',
    'Dynamic URL construction, aliased fetch wrappers, or string-concatenated endpoints may appear as unresolved calls and are not guaranteed to be listed under directCallers.',
    'Static reachability and queryKey/invalidateQueries clues do not prove runtime execution order, cache staleness, or production breakage.',
  ];
  if (adaptive.diagnostics.length > 0) {
    uncertainty.push(
      `${adaptive.diagnostics.length} structural diagnostic(s) were recorded during static analysis of this neighborhood.`,
    );
  }

  const suggestedVerification: string[] = [
    `Inspect backend endpoint handler and validator for ${op.method} ${op.path} directly in source.`,
    'Check unit/integration tests and mocks referencing the direct caller files before changing the contract.',
    'Run `fssync scan` after updating OpenAPI and frontend callers to confirm zero contract drift findings.',
  ];

  // 3. Final serialized UTF-8 byte-budget sealing (fixed-point trimming, zero invalid JSON truncation).
  let completeFiles = [...resolvedCompleteFiles];
  let fragments = [...resolvedFragments];
  let deps = [...transitiveDependents];
  let clues = [...cacheAndMutationClues];
  let demotedComplete = adaptive.omissions.completeFilesDemotedByBudget ?? 0;
  let droppedFragments = adaptive.omissions.chunksByBudget ?? 0;

  const buildEnvelope = (finalChars: number, finalBytes: number): AnalyzeApiChangeEnvelope => ({
    version: ANALYZE_API_CHANGE_VERSION,
    experimental: true,
    sourceUntrusted: true,
    snapshotFingerprint: adaptive.snapshotFingerprint,
    target: {
      method: op.method,
      path: op.path,
      ...(op.operationId ? { operationId: op.operationId } : {}),
      ...(params.request.intendedChange ? { intendedChange: params.request.intendedChange } : {}),
    },
    contract: {
      method: op.method,
      path: op.path,
      ...(op.operationId ? { operationId: op.operationId } : {}),
      parameters: op.parameters,
      ...(op.requestBody ? { requestBody: op.requestBody } : {}),
      responses: op.responses,
    },
    directCallers,
    relatedTypes,
    transitiveDependents: deps,
    cacheAndMutationClues: clues,
    completeFiles,
    fragments,
    potentialImpactAreas,
    uncertainty,
    omissions: {
      transitiveDependentsTruncated,
      completeFilesDemotedByBudget: demotedComplete,
      fragmentsDroppedByBudget: droppedFragments,
      diagnosticsCount: adaptive.diagnostics.length,
      analysisOmissionsCount: adaptive.analysisOmissions.length,
    },
    suggestedVerification,
    budget: {
      requestedMaxUtf8Bytes,
      effectiveMaxUtf8Bytes,
      finalSerializedChars: finalChars,
      finalSerializedUtf8Bytes: finalBytes,
    },
    timing: {
      cached: params.cached,
      analysisDurationMs: params.snapshot.analysisDurationMs,
      assemblyDurationMs: Date.now() - started,
    },
  });

  // Trim deterministically until final serialized UTF-8 bytes <= effectiveMaxUtf8Bytes.
  for (let pass = 0; pass < 64; pass += 1) {
    const probe = buildEnvelope(0, 0);
    const probeJson = JSON.stringify(probe);
    const probeBytes = Buffer.byteLength(probeJson, 'utf8');
    const sealed = buildEnvelope(probeJson.length, probeBytes);
    const sealedJson = JSON.stringify(sealed);
    const sealedBytes = Buffer.byteLength(sealedJson, 'utf8');

    if (sealedBytes <= effectiveMaxUtf8Bytes) {
      // One final fixed-point pass so budget.finalSerializedUtf8Bytes matches actual serialized bytes exactly.
      const exact = buildEnvelope(sealedJson.length, sealedBytes);
      const exactJson = JSON.stringify(exact);
      const exactBytes = Buffer.byteLength(exactJson, 'utf8');
      if (exactBytes <= effectiveMaxUtf8Bytes) {
        return buildEnvelope(exactJson.length, exactBytes);
      }
    }

    if (completeFiles.length > 0) {
      completeFiles = completeFiles.slice(0, -1);
      demotedComplete += 1;
      continue;
    }
    if (fragments.length > 0) {
      fragments = fragments.slice(0, -1);
      droppedFragments += 1;
      continue;
    }
    if (clues.length > 0) {
      clues = clues.slice(0, -1);
      continue;
    }
    if (deps.length > 0) {
      deps = deps.slice(0, -1);
      transitiveDependentsTruncated += 1;
      continue;
    }

    throw new ToolInputError(
      `analyze_api_change minimal contract + metadata (${sealedBytes} UTF-8 bytes) exceeds effective maxUtf8Bytes (${effectiveMaxUtf8Bytes}). Raise maxUtf8Bytes.`,
    );
  }

  throw new ToolInputError(
    `analyze_api_change could not converge within ${effectiveMaxUtf8Bytes} UTF-8 bytes.`,
  );
}
