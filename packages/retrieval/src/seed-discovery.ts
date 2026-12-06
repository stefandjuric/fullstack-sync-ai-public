import type { GraphNode, ProjectGraphSnapshot } from '@fssync/core';
import { decomposeRawToken, tokenizeQuery } from './tokenize.js';

/**
 * Deterministic, explainable natural-language seed discovery for React + ASP.NET Core graphs.
 *
 * Explicit seeds supplied by the caller remain authoritative and are never overridden.
 * Ambiguous symbol matches are reported but never silently promoted to confirmed seeds.
 *
 * F8.18 behavior is preserved when `enableApiAnchoring=false` and `selectionPolicy='f818-quotas'`.
 * F8.19 adds optional API operation anchoring and budget-aware selection behind flags.
 */

export type SeedDiscoveryMethod =
  | 'exact-symbol-name'
  | 'qualified-csharp-name'
  | 'partial-symbol-name'
  | 'normalized-identifier'
  | 'file-path'
  | 'api-operation'
  | 'api-path-segment'
  | 'endpoint-route-metadata'
  | 'connected-operation'
  | 'test-name'
  | 'bm25-graph-association'
  | 'explicit-seed';

export type SeedConfidence = 'high' | 'medium' | 'low' | 'ambiguous' | 'rejected';

export type SeedSelectionPolicy = 'f818-quotas' | 'budget-aware';

export interface SeedLexicalMatch {
  readonly term: string;
  readonly weight: number;
  readonly matchedField: 'name' | 'file' | 'operation' | 'query' | 'metadata';
}

export interface DiscoveredSeedCandidate {
  readonly nodeId: string;
  readonly unitHint: string;
  readonly name: string;
  readonly filePath: string | null;
  readonly layer: 'frontend' | 'backend' | 'operation' | 'other';
  readonly discoveryMethod: SeedDiscoveryMethod;
  readonly confidence: SeedConfidence;
  readonly score: number;
  readonly lexicalMatches: readonly SeedLexicalMatch[];
  readonly graphAssociation: 'direct' | 'inherited' | 'operation' | 'none';
  readonly fromChunkId: string | null;
  /** Estimated marginal serialized context cost for budget-aware selection. */
  readonly estimatedCostChars: number;
  readonly reason: string;
  /** True when this candidate is safe to use as a confirmed seed. */
  readonly accepted: boolean;
}

export interface SeedDiscoveryReport {
  readonly version: '1.1.0';
  readonly query: string;
  readonly performed: boolean;
  readonly explicitSeedsAuthoritative: boolean;
  readonly selectionPolicy: SeedSelectionPolicy;
  readonly enableApiAnchoring: boolean;
  readonly characterBudget: number | null;
  readonly acceptedSeedNodeIds: readonly string[];
  readonly rejectedCandidates: readonly DiscoveredSeedCandidate[];
  readonly ambiguousCandidates: readonly DiscoveredSeedCandidate[];
  readonly allCandidates: readonly DiscoveredSeedCandidate[];
  readonly diversity: {
    readonly frontendAccepted: number;
    readonly backendAccepted: number;
    readonly operationAccepted: number;
  };
  readonly limits: {
    readonly maxAcceptedSeeds: number;
    readonly seedCostBudgetChars: number | null;
    readonly inspectedLexicalChunkIds: readonly string[];
  };
}

export interface LexicalChunkSeedHint {
  readonly chunkId: string;
  readonly rank: number;
  readonly nodeIds: readonly string[];
  readonly association: 'direct' | 'inherited';
  readonly ambiguousOwnership: boolean;
}

export interface SeedOperationContract {
  readonly method: string;
  readonly path: string;
  readonly operationId?: string | null;
}

export interface DiscoverSeedsOptions {
  readonly snapshot: ProjectGraphSnapshot;
  readonly query: string;
  /** When true, discovery still reports candidates but does not accept NL-derived seeds. */
  readonly explicitSeedsSupplied?: boolean;
  readonly explicitResolvedNodeIds?: readonly string[];
  readonly lexicalChunkHints?: readonly LexicalChunkSeedHint[];
  readonly maxAcceptedSeeds?: number;
  /** Minimum score for automatic acceptance (default 8). */
  readonly minAcceptScore?: number;
  /** F8.19: soft API operation anchoring from path/metadata/graph signals. */
  readonly enableApiAnchoring?: boolean;
  /** F8.19: selection policy (`f818-quotas` preserves F8.18 acceptance). */
  readonly selectionPolicy?: SeedSelectionPolicy;
  /** Requested context budget used by budget-aware selection. */
  readonly characterBudget?: number;
  /** Optional OpenAPI-derived contracts for operationId / path anchoring. */
  readonly operations?: readonly SeedOperationContract[];
}

const API_OP_IN_QUERY = /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9._{}/*-]+)/gi;
const PATH_IN_QUERY = /\/api\/[A-Za-z0-9._{}/*-]+/gi;
const FILE_PATH_IN_QUERY =
  /(?:apps\/[A-Za-z0-9._/-]+\/|src\/)[A-Za-z0-9._/-]+\.(?:tsx?|cs)/gi;

/** Single-token names that are too generic for high-confidence exact matching alone. */
const WEAK_SIMPLE_NAMES = new Set([
  'update',
  'create',
  'delete',
  'remove',
  'add',
  'list',
  'get',
  'set',
  'post',
  'put',
  'patch',
  'handle',
  'auth',
  'login',
  'card',
  'page',
  'user',
  'data',
  'item',
  'content',
  'admin',
  'test',
  'status',
  'type',
  'value',
  'name',
  'id',
]);

function normalizeRel(file: string): string {
  return file.replaceAll('\\', '/').replace(/^\.\/+/, '');
}

function classifyLayer(node: GraphNode): DiscoveredSeedCandidate['layer'] {
  if (node.type === 'API_OPERATION') return 'operation';
  const file = node.filePath ?? '';
  if (file.endsWith('.cs') || file.includes('apps/api/')) return 'backend';
  if (file.endsWith('.ts') || file.endsWith('.tsx') || file.includes('apps/web/')) return 'frontend';
  return 'other';
}

function simpleName(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function normalizedKey(text: string): string {
  return decomposeRawToken(text).original.replace(/[_-]/g, '');
}

function partSet(text: string): Set<string> {
  return new Set(decomposeRawToken(text).parts);
}

function overlapScore(queryParts: ReadonlySet<string>, candidateParts: ReadonlySet<string>): number {
  let hit = 0;
  for (const part of candidateParts) {
    if (queryParts.has(part)) hit += 1;
  }
  if (candidateParts.size === 0) return 0;
  return hit / candidateParts.size;
}

function isTestNode(node: GraphNode): boolean {
  const file = node.filePath ?? '';
  const role = typeof node.metadata?.role === 'string' ? node.metadata.role : '';
  return (
    role === 'test' ||
    /\.(test|spec)\.[tj]sx?$/i.test(file) ||
    /Tests?\.cs$/i.test(file)
  );
}

function metaString(node: GraphNode, key: string): string | null {
  const value = node.metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function estimateCost(layer: DiscoveredSeedCandidate['layer'], method: SeedDiscoveryMethod): number {
  if (layer === 'operation' || method === 'api-operation' || method === 'api-path-segment') return 220;
  if (method === 'connected-operation' || method === 'endpoint-route-metadata') return 700;
  if (layer === 'frontend') return 1400;
  if (layer === 'backend') return 900;
  return 600;
}

function adaptiveMaxSeeds(characterBudget: number | undefined, fallback: number): number {
  if (characterBudget === undefined) return fallback;
  if (characterBudget <= 8_000) return Math.min(fallback, 3);
  if (characterBudget <= 16_000) return Math.min(fallback, 5);
  if (characterBudget <= 32_000) return Math.min(fallback, 7);
  return fallback;
}

function seedCostBudget(characterBudget: number | undefined): number | null {
  if (characterBudget === undefined) return null;
  // Reserve most of the budget for BM25/graph packing; seeds only claim a bounded share.
  if (characterBudget <= 8_000) return Math.floor(characterBudget * 0.35);
  if (characterBudget <= 16_000) return Math.floor(characterBudget * 0.4);
  return Math.floor(characterBudget * 0.45);
}

function pathSegments(path: string): string[] {
  return path
    .toLowerCase()
    .split('/')
    .map((seg) => seg.replace(/^\{|\}$/g, ''))
    .filter((seg) => seg.length >= 3 && seg !== 'api' && !seg.startsWith(':'));
}

function isStrongIdentifier(simple: string, nameParts: ReadonlySet<string>): boolean {
  // Multi-part identifiers are strong (ExplorePage, getFeed, useAuth).
  if (nameParts.size >= 2 && simple.length >= 4) return true;
  // Single-token generics (Update/Card/auth) are never "strong" on casing alone.
  if (WEAK_SIMPLE_NAMES.has(simple.toLowerCase())) return false;
  if (/^[A-Z][a-zA-Z0-9]+$/.test(simple) && simple.length >= 8) return true; // long PascalCase
  if (/^[a-z]+[A-Z]/.test(simple) && simple.length >= 5) return true; // camelCase
  return false;
}

function emptyReport(
  query: string,
  explicitSupplied: boolean,
  explicitIds: readonly string[],
  opts: {
    selectionPolicy: SeedSelectionPolicy;
    enableApiAnchoring: boolean;
    characterBudget: number | null;
    maxAccepted: number;
    inspectedLexical: readonly string[];
  },
): SeedDiscoveryReport {
  return {
    version: '1.1.0',
    query,
    performed: false,
    explicitSeedsAuthoritative: explicitSupplied,
    selectionPolicy: opts.selectionPolicy,
    enableApiAnchoring: opts.enableApiAnchoring,
    characterBudget: opts.characterBudget,
    acceptedSeedNodeIds: [...explicitIds],
    rejectedCandidates: [],
    ambiguousCandidates: [],
    allCandidates: [],
    diversity: { frontendAccepted: 0, backendAccepted: 0, operationAccepted: 0 },
    limits: {
      maxAcceptedSeeds: opts.maxAccepted,
      seedCostBudgetChars: seedCostBudget(opts.characterBudget ?? undefined),
      inspectedLexicalChunkIds: opts.inspectedLexical,
    },
  };
}

/**
 * Discover seed candidates from a natural-language query and optional BM25 graph hints.
 */
export function discoverSeeds(options: DiscoverSeedsOptions): SeedDiscoveryReport {
  const selectionPolicy = options.selectionPolicy ?? 'f818-quotas';
  const enableApiAnchoring = options.enableApiAnchoring === true;
  const requestedMax = options.maxAcceptedSeeds ?? 8;
  const maxAccepted =
    selectionPolicy === 'budget-aware'
      ? adaptiveMaxSeeds(options.characterBudget, requestedMax)
      : requestedMax;
  const minAccept = options.minAcceptScore ?? 8;
  const query = options.query.trim();
  const explicitSupplied = options.explicitSeedsSupplied === true;
  const inspectedLexical = (options.lexicalChunkHints ?? []).map((h) => h.chunkId);
  const costBudget = seedCostBudget(options.characterBudget);

  if (!query && !explicitSupplied && (options.lexicalChunkHints?.length ?? 0) === 0) {
    return emptyReport(query, explicitSupplied, options.explicitResolvedNodeIds ?? [], {
      selectionPolicy,
      enableApiAnchoring,
      characterBudget: options.characterBudget ?? null,
      maxAccepted,
      inspectedLexical,
    });
  }

  const queryTerms = tokenizeQuery(query);
  const queryPartSet = new Set<string>();
  const queryTokenSet = new Set<string>();
  const queryCaseTokens = new Set<string>();
  for (const term of queryTerms) {
    queryTokenSet.add(term.term);
    for (const part of decomposeRawToken(term.term).parts) queryPartSet.add(part);
    queryPartSet.add(term.term.replace(/[_-]/g, ''));
  }
  for (const raw of query.split(/[^A-Za-z0-9_./-]+/)) {
    if (raw.length >= 2) {
      queryTokenSet.add(raw);
      queryTokenSet.add(raw.toLowerCase());
      queryCaseTokens.add(raw);
    }
  }

  const pathMentions = new Set<string>();
  for (const match of query.matchAll(PATH_IN_QUERY)) pathMentions.add(match[0].toLowerCase());
  for (const match of query.matchAll(API_OP_IN_QUERY)) {
    pathMentions.add(`${match[1]!.toUpperCase()} ${match[2]}`.toLowerCase());
  }
  const fileMentions = [...query.matchAll(FILE_PATH_IN_QUERY)].map((m) => normalizeRel(m[0]));

  const operationIdByKey = new Map<string, string>();
  for (const op of options.operations ?? []) {
    const key = `${op.method.toUpperCase()} ${op.path}`;
    if (op.operationId) operationIdByKey.set(key, op.operationId);
  }

  const nodeById = new Map(options.snapshot.nodes.map((n) => [n.id, n]));
  const byNode = new Map<string, DiscoveredSeedCandidate>();

  // operation node id -> endpoint/handler node ids (and reverse) from DEPENDS_ON / CONSUMES_API.
  const opToHandlers = new Map<string, string[]>();
  const handlerToOps = new Map<string, string[]>();
  for (const edge of options.snapshot.edges) {
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (!src || !tgt) continue;
    if (src.type === 'API_OPERATION' && tgt.type !== 'API_OPERATION') {
      const list = opToHandlers.get(src.id) ?? [];
      list.push(tgt.id);
      opToHandlers.set(src.id, list);
      const rev = handlerToOps.get(tgt.id) ?? [];
      rev.push(src.id);
      handlerToOps.set(tgt.id, rev);
    } else if (tgt.type === 'API_OPERATION' && src.type !== 'API_OPERATION') {
      const list = opToHandlers.get(tgt.id) ?? [];
      list.push(src.id);
      opToHandlers.set(tgt.id, list);
      const rev = handlerToOps.get(src.id) ?? [];
      rev.push(tgt.id);
      handlerToOps.set(src.id, rev);
    }
  }

  const upsert = (candidate: Omit<DiscoveredSeedCandidate, 'estimatedCostChars'> & {
    estimatedCostChars?: number;
  }): void => {
    const full: DiscoveredSeedCandidate = {
      ...candidate,
      estimatedCostChars:
        candidate.estimatedCostChars ?? estimateCost(candidate.layer, candidate.discoveryMethod),
    };
    const existing = byNode.get(full.nodeId);
    if (!existing || full.score > existing.score) {
      byNode.set(full.nodeId, full);
    }
  };

  if (explicitSupplied) {
    for (const nodeId of options.explicitResolvedNodeIds ?? []) {
      const node = nodeById.get(nodeId);
      const layer = node ? classifyLayer(node) : 'other';
      upsert({
        nodeId,
        unitHint: node ? `${node.type}:${node.name}` : nodeId,
        name: node?.name ?? nodeId,
        filePath: node?.filePath ?? null,
        layer,
        discoveryMethod: 'explicit-seed',
        confidence: 'high',
        score: 100,
        lexicalMatches: [],
        graphAssociation: 'direct',
        fromChunkId: null,
        reason: 'Explicit caller-supplied seed (authoritative).',
        accepted: true,
      });
    }
  }

  for (const node of options.snapshot.nodes) {
    const layer = classifyLayer(node);
    const file = node.filePath ? normalizeRel(node.filePath) : null;
    const name = node.name;
    const simple = simpleName(name);
    const nameKey = normalizedKey(name);
    const simpleKey = normalizedKey(simple);
    const nameParts = partSet(simple);

    const exactQualified = name.includes('.') && (query.includes(name) || queryTokenSet.has(name));
    const exactSimple =
      queryTokenSet.has(simple) ||
      queryTokenSet.has(simple.toLowerCase()) ||
      queryTokenSet.has(name);
    const caseSensitiveHit = queryCaseTokens.has(simple) || queryCaseTokens.has(name);
    const strongId = isStrongIdentifier(simple, nameParts);
    const weakSimple = WEAK_SIMPLE_NAMES.has(simple.toLowerCase());

    if (exactQualified) {
      upsert({
        nodeId: node.id,
        unitHint: `${node.type}:${name}`,
        name,
        filePath: file,
        layer,
        discoveryMethod: 'qualified-csharp-name',
        confidence: 'high',
        score: 20,
        lexicalMatches: [{ term: name, weight: 1, matchedField: 'name' }],
        graphAssociation: 'none',
        fromChunkId: null,
        reason: `Exact qualified name "${name}" appears in the query.`,
        accepted: false,
      });
    } else if (exactSimple && simple.length >= 3) {
      // F8.18: keep permissive exact-simple candidates.
      // F8.19 budget-aware / api modes demote weak single-token matches.
      const demoteWeak = selectionPolicy === 'budget-aware' || enableApiAnchoring;
      if (!demoteWeak || strongId || caseSensitiveHit || !weakSimple) {
        const confidence: SeedConfidence =
          demoteWeak && weakSimple && !strongId && !caseSensitiveHit ? 'low' : 'high';
        const score =
          demoteWeak && weakSimple && !strongId && !caseSensitiveHit ? 7 : 16;
        upsert({
          nodeId: node.id,
          unitHint: `${node.type}:${name}`,
          name,
          filePath: file,
          layer,
          discoveryMethod: 'exact-symbol-name',
          confidence,
          score,
          lexicalMatches: [{ term: simple, weight: 1, matchedField: 'name' }],
          graphAssociation: 'none',
          fromChunkId: null,
          reason:
            confidence === 'low'
              ? `Weak exact token "${simple}" matched; demoted pending stronger evidence.`
              : `Exact symbol name "${simple}" appears in the query.`,
          accepted: false,
        });
      }
    }

    if (file && fileMentions.some((m) => file === m || file.endsWith(m) || m.endsWith(file))) {
      upsert({
        nodeId: node.id,
        unitHint: `${node.type}:${name}`,
        name,
        filePath: file,
        layer,
        discoveryMethod: 'file-path',
        confidence: 'high',
        score: 18,
        lexicalMatches: [{ term: file, weight: 1, matchedField: 'file' }],
        graphAssociation: 'none',
        fromChunkId: null,
        reason: `Query mentions file path "${file}".`,
        accepted: false,
      });
    }

    // Exact path / method+path mentions (always available).
    if (node.type === 'API_OPERATION') {
      const opKey = name.toLowerCase();
      const pathOnly = name.includes(' ') ? name.slice(name.indexOf(' ') + 1).toLowerCase() : opKey;
      if (pathMentions.has(opKey) || pathMentions.has(pathOnly)) {
        upsert({
          nodeId: node.id,
          unitHint: `operation:${name}`,
          name,
          filePath: file,
          layer: 'operation',
          discoveryMethod: 'api-operation',
          confidence: 'high',
          score: 22,
          lexicalMatches: [{ term: name, weight: 1, matchedField: 'operation' }],
          graphAssociation: 'operation',
          fromChunkId: null,
          reason: `Query mentions API operation "${name}".`,
          accepted: false,
        });
      }
    }

    // F8.19 API soft anchoring from available metadata only.
    if (enableApiAnchoring) {
      if (node.type === 'API_OPERATION') {
        const method = metaString(node, 'method') ?? name.split(' ')[0] ?? '';
        const path = metaString(node, 'path') ?? (name.includes(' ') ? name.slice(name.indexOf(' ') + 1) : '');
        const segs = pathSegments(path);
        const hitSegs = segs.filter((seg) => queryPartSet.has(seg) || queryTokenSet.has(seg));
        const opId = operationIdByKey.get(`${method.toUpperCase()} ${path}`);
        const opIdHit =
          opId !== undefined &&
          (query.includes(opId) || queryTokenSet.has(opId) || queryTokenSet.has(opId.toLowerCase()));
        const methodHit = /^(get|post|put|patch|delete)$/i.test(method) && queryPartSet.has(method.toLowerCase());
        if (hitSegs.length >= 1 || opIdHit) {
          const score = 12 + hitSegs.length * 3 + (opIdHit ? 4 : 0) + (methodHit ? 1 : 0);
          upsert({
            nodeId: node.id,
            unitHint: `operation:${name}`,
            name,
            filePath: file,
            layer: 'operation',
            discoveryMethod: 'api-path-segment',
            confidence: hitSegs.length >= 2 || opIdHit ? 'high' : 'medium',
            score,
            lexicalMatches: hitSegs.map((seg) => ({
              term: seg,
              weight: 1,
              matchedField: 'operation' as const,
            })),
            graphAssociation: 'operation',
            fromChunkId: null,
            reason: `API path segments [${hitSegs.join(', ')}] overlap query${opIdHit ? ` (operationId ${opId})` : ''}.`,
            accepted: false,
          });
        }
      }

      const metaPath = metaString(node, 'path');
      const metaMethod = metaString(node, 'method');
      const metaRole = metaString(node, 'role');
      if (metaPath && (metaRole === 'endpoint' || node.type === 'FUNCTION')) {
        const segs = pathSegments(metaPath);
        const hitSegs = segs.filter((seg) => queryPartSet.has(seg) || queryTokenSet.has(seg));
        if (hitSegs.length >= 1) {
          upsert({
            nodeId: node.id,
            unitHint: `${node.type}:${name}`,
            name,
            filePath: file,
            layer,
            discoveryMethod: 'endpoint-route-metadata',
            confidence: hitSegs.length >= 2 ? 'high' : 'medium',
            score: 13 + hitSegs.length * 3,
            lexicalMatches: hitSegs.map((seg) => ({
              term: seg,
              weight: 1,
              matchedField: 'metadata' as const,
            })),
            graphAssociation: 'none',
            fromChunkId: null,
            reason: `Endpoint route metadata ${metaMethod ?? '?'} ${metaPath} overlaps query segments [${hitSegs.join(', ')}].`,
            accepted: false,
          });
          for (const opId of handlerToOps.get(node.id) ?? []) {
            const opNode = nodeById.get(opId);
            if (!opNode) continue;
            upsert({
              nodeId: opId,
              unitHint: `operation:${opNode.name}`,
              name: opNode.name,
              filePath: opNode.filePath ? normalizeRel(opNode.filePath) : null,
              layer: 'operation',
              discoveryMethod: 'connected-operation',
              confidence: 'high',
              score: 17,
              lexicalMatches: hitSegs.map((seg) => ({
                term: seg,
                weight: 1,
                matchedField: 'operation' as const,
              })),
              graphAssociation: 'operation',
              fromChunkId: null,
              reason: `Connected API_OPERATION via endpoint "${name}" route metadata.`,
              accepted: false,
            });
          }
        }
      }

      // DTO / entity name parts overlapping query (available names only).
      if ((node.type === 'DTO' || metaRole === 'entity') && nameParts.size >= 2) {
        const overlap = overlapScore(queryPartSet, nameParts);
        if (overlap >= 0.66 && simple.length >= 6) {
          upsert({
            nodeId: node.id,
            unitHint: `${node.type}:${name}`,
            name,
            filePath: file,
            layer,
            discoveryMethod: 'normalized-identifier',
            confidence: 'medium',
            score: 11 + overlap * 4,
            lexicalMatches: [{ term: simpleKey, weight: overlap, matchedField: 'name' }],
            graphAssociation: 'none',
            fromChunkId: null,
            reason: `DTO/entity identifier "${name}" overlaps query tokens.`,
            accepted: false,
          });
          for (const opId of handlerToOps.get(node.id) ?? []) {
            const opNode = nodeById.get(opId);
            if (!opNode) continue;
            upsert({
              nodeId: opId,
              unitHint: `operation:${opNode.name}`,
              name: opNode.name,
              filePath: null,
              layer: 'operation',
              discoveryMethod: 'connected-operation',
              confidence: 'medium',
              score: 14,
              lexicalMatches: [{ term: simple, weight: 1, matchedField: 'operation' }],
              graphAssociation: 'operation',
              fromChunkId: null,
              reason: `API_OPERATION connected through DTO/entity "${name}".`,
              accepted: false,
            });
          }
        }
      }
    }

    if (isTestNode(node) && (exactSimple || exactQualified)) {
      const demoteWeak = selectionPolicy === 'budget-aware' || enableApiAnchoring;
      if (!(demoteWeak && weakSimple && !strongId)) {
        upsert({
          nodeId: node.id,
          unitHint: `${node.type}:${name}`,
          name,
          filePath: file,
          layer,
          discoveryMethod: 'test-name',
          confidence: 'medium',
          score: 14,
          lexicalMatches: [{ term: simple, weight: 1, matchedField: 'name' }],
          graphAssociation: 'none',
          fromChunkId: null,
          reason: `Test symbol "${name}" matched from query.`,
          accepted: false,
        });
      }
    }

    const overlap = overlapScore(queryPartSet, nameParts);
    const queryHasNormalized = queryPartSet.has(nameKey) || queryPartSet.has(simpleKey);
    const demoteWeakIdent = selectionPolicy === 'budget-aware' || enableApiAnchoring;
    if (queryHasNormalized && simple.length >= 4) {
      // Avoid promoting weak single-token generics (update/card/auth) under F8.19 policies.
      if (!(demoteWeakIdent && weakSimple && !strongId && nameParts.size < 2)) {
        upsert({
          nodeId: node.id,
          unitHint: `${node.type}:${name}`,
          name,
          filePath: file,
          layer,
          discoveryMethod: 'normalized-identifier',
          confidence: 'medium',
          score: 10 + overlap * 4,
          lexicalMatches: [{ term: simpleKey, weight: overlap, matchedField: 'name' }],
          graphAssociation: 'none',
          fromChunkId: null,
          reason: `Normalized identifier "${simpleKey}" overlaps query tokens.`,
          accepted: false,
        });
      }
    } else if (overlap >= 0.75 && nameParts.size >= 2 && simple.length >= 6) {
      upsert({
        nodeId: node.id,
        unitHint: `${node.type}:${name}`,
        name,
        filePath: file,
        layer,
        discoveryMethod: 'partial-symbol-name',
        confidence: 'low',
        score: 6 + overlap * 3,
        lexicalMatches: [{ term: simple, weight: overlap, matchedField: 'name' }],
        graphAssociation: 'none',
        fromChunkId: null,
        reason: `Partial identifier overlap (${(overlap * 100).toFixed(0)}%) for "${simple}".`,
        accepted: false,
      });
    }
  }

  for (const hint of options.lexicalChunkHints ?? []) {
    for (const nodeId of hint.nodeIds) {
      const node = nodeById.get(nodeId);
      if (!node) continue;
      const score = Math.max(8, 18 - (hint.rank - 1) * 2);
      upsert({
        nodeId,
        unitHint: `${node.type}:${node.name}`,
        name: node.name,
        filePath: node.filePath ? normalizeRel(node.filePath) : null,
        layer: classifyLayer(node),
        discoveryMethod: 'bm25-graph-association',
        confidence: hint.ambiguousOwnership ? 'ambiguous' : 'medium',
        score: hint.ambiguousOwnership ? Math.min(score, 7) : score,
        lexicalMatches: [],
        graphAssociation: hint.association,
        fromChunkId: hint.chunkId,
        reason: hint.ambiguousOwnership
          ? `BM25 chunk ${hint.chunkId} has ambiguous graph ownership; not auto-confirmed.`
          : `BM25 chunk ${hint.chunkId} (rank ${hint.rank}) has verified ${hint.association} graph association.`,
        accepted: false,
      });
    }
  }

  const allCandidates = [...byNode.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aGraph = a.graphAssociation === 'none' ? 1 : 0;
    const bGraph = b.graphAssociation === 'none' ? 1 : 0;
    if (aGraph !== bGraph) return aGraph - bGraph;
    // Prefer API operations and endpoints when scores tie.
    const aOp = a.layer === 'operation' ? 0 : 1;
    const bOp = b.layer === 'operation' ? 0 : 1;
    if (aOp !== bOp) return aOp - bOp;
    return a.nodeId.localeCompare(b.nodeId);
  });

  // Ambiguity grouping. Prefer endpoint-role metadata when resolving same simple name.
  const bySimpleName = new Map<string, DiscoveredSeedCandidate[]>();
  for (const cand of allCandidates) {
    if (cand.discoveryMethod === 'explicit-seed') continue;
    const key = `${cand.discoveryMethod}:${simpleName(cand.name).toLowerCase()}`;
    const list = bySimpleName.get(key) ?? [];
    list.push(cand);
    bySimpleName.set(key, list);
  }
  const ambiguousIds = new Set<string>();
  const disambiguatedWinner = new Set<string>();
  for (const group of bySimpleName.values()) {
    if (group.length < 2) continue;
    const top = group[0]!.score;
    const tied = group.filter((c) => top - c.score <= 2);
    if (tied.length < 2) continue;

    if (enableApiAnchoring || selectionPolicy === 'budget-aware') {
      const endpoints = tied.filter((c) => {
        const node = nodeById.get(c.nodeId);
        return node !== undefined && metaString(node, 'role') === 'endpoint';
      });
      const ops = tied.filter((c) => c.layer === 'operation');
      if (endpoints.length === 1) {
        disambiguatedWinner.add(endpoints[0]!.nodeId);
        for (const c of tied) if (c.nodeId !== endpoints[0]!.nodeId) ambiguousIds.add(c.nodeId);
        continue;
      }
      if (ops.length === 1 && endpoints.length === 0) {
        disambiguatedWinner.add(ops[0]!.nodeId);
        for (const c of tied) if (c.nodeId !== ops[0]!.nodeId) ambiguousIds.add(c.nodeId);
        continue;
      }
    }
    for (const c of tied) ambiguousIds.add(c.nodeId);
  }

  const finalized: DiscoveredSeedCandidate[] = allCandidates.map((cand) => {
    if (cand.discoveryMethod === 'explicit-seed') return cand;
    if (disambiguatedWinner.has(cand.nodeId)) {
      return {
        ...cand,
        confidence: cand.confidence === 'low' ? 'medium' : cand.confidence,
        reason: `${cand.reason} Disambiguated via endpoint/operation metadata.`,
      };
    }
    if (ambiguousIds.has(cand.nodeId)) {
      return {
        ...cand,
        confidence: 'ambiguous',
        accepted: false,
        reason: `${cand.reason} Marked ambiguous: multiple equally plausible symbols share this name.`,
      };
    }
    return cand;
  });

  const accepted: DiscoveredSeedCandidate[] = [];
  const acceptedIds = new Set<string>();
  let fe = 0;
  let be = 0;
  let op = 0;
  let spent = 0;

  if (explicitSupplied) {
    for (const cand of finalized.filter((c) => c.discoveryMethod === 'explicit-seed')) {
      accepted.push({ ...cand, accepted: true });
      acceptedIds.add(cand.nodeId);
      spent += cand.estimatedCostChars;
      if (cand.layer === 'frontend') fe += 1;
      else if (cand.layer === 'backend') be += 1;
      else if (cand.layer === 'operation') op += 1;
    }
  } else if (selectionPolicy === 'f818-quotas') {
    const layerQuota = {
      frontend: Math.max(2, Math.ceil(maxAccepted / 3)),
      backend: Math.max(2, Math.ceil(maxAccepted / 3)),
      operation: Math.max(1, Math.ceil(maxAccepted / 4)),
      other: 1,
    };
    for (const cand of finalized) {
      if (accepted.length >= maxAccepted) break;
      if (cand.confidence === 'ambiguous') continue;
      if (cand.score < minAccept) continue;
      if (cand.layer === 'frontend' && fe >= layerQuota.frontend) continue;
      if (cand.layer === 'backend' && be >= layerQuota.backend) continue;
      if (cand.layer === 'operation' && op >= layerQuota.operation) continue;
      if (cand.layer === 'other' && layerQuota.other <= 0) continue;
      accepted.push({
        ...cand,
        accepted: true,
        reason: `${cand.reason} Accepted with confidence=${cand.confidence}, score=${cand.score.toFixed(2)}.`,
      });
      acceptedIds.add(cand.nodeId);
      if (cand.layer === 'frontend') fe += 1;
      else if (cand.layer === 'backend') be += 1;
      else if (cand.layer === 'operation') op += 1;
    }
  } else {
    // Budget-aware selection: no forced FE/BE quotas; prefer API anchors and suppress overlaps.
    const highConfLayers = new Set(
      finalized
        .filter((c) => c.confidence === 'high' && c.score >= minAccept)
        .map((c) => c.layer),
    );
    const needsBothLayers = highConfLayers.has('frontend') && highConfLayers.has('backend');
    const seenFiles = new Set<string>();
    const seenSimple = new Set<string>();

    const ranked = [...finalized].sort((a, b) => {
      const aPri =
        (a.layer === 'operation' ? 30 : 0) +
        (a.graphAssociation !== 'none' ? 10 : 0) +
        (a.confidence === 'high' ? 8 : a.confidence === 'medium' ? 4 : 0) +
        a.score;
      const bPri =
        (b.layer === 'operation' ? 30 : 0) +
        (b.graphAssociation !== 'none' ? 10 : 0) +
        (b.confidence === 'high' ? 8 : b.confidence === 'medium' ? 4 : 0) +
        b.score;
      return bPri - aPri || a.nodeId.localeCompare(b.nodeId);
    });

    for (const cand of ranked) {
      if (accepted.length >= maxAccepted) break;
      if (cand.confidence === 'ambiguous' || cand.confidence === 'low') continue;
      if (cand.score < minAccept) continue;
      if (costBudget !== null && spent + cand.estimatedCostChars > costBudget && accepted.length > 0) {
        continue;
      }
      const simple = simpleName(cand.name).toLowerCase();
      if (seenSimple.has(simple) && cand.layer !== 'operation') continue;
      if (cand.filePath && seenFiles.has(cand.filePath) && cand.layer !== 'operation') continue;

      // Optional soft diversity only when both layers already have high-confidence candidates.
      if (needsBothLayers && accepted.length >= 2) {
        if (cand.layer === 'frontend' && fe >= 2 && be === 0) continue;
        if (cand.layer === 'backend' && be >= 2 && fe === 0) continue;
      }

      accepted.push({
        ...cand,
        accepted: true,
        reason: `${cand.reason} Budget-aware accept (cost≈${cand.estimatedCostChars}, spent=${spent}, budget=${costBudget ?? 'n/a'}, score=${cand.score.toFixed(2)}).`,
      });
      acceptedIds.add(cand.nodeId);
      spent += cand.estimatedCostChars;
      seenSimple.add(simple);
      if (cand.filePath) seenFiles.add(cand.filePath);
      if (cand.layer === 'frontend') fe += 1;
      else if (cand.layer === 'backend') be += 1;
      else if (cand.layer === 'operation') op += 1;
    }
  }

  const ambiguousCandidates = finalized.filter((c) => c.confidence === 'ambiguous');
  const rejectedCandidates: DiscoveredSeedCandidate[] = finalized
    .filter((c) => !acceptedIds.has(c.nodeId))
    .map((c) => {
      if (c.accepted) return c;
      const confidence: SeedConfidence =
        c.confidence === 'ambiguous' ? 'ambiguous' : 'rejected';
      return {
        ...c,
        accepted: false,
        confidence,
        reason:
          confidence === 'ambiguous'
            ? c.reason
            : `${c.reason} Rejected: below acceptance threshold, budget/overlap policy, or ambiguous.`,
      };
    });

  const acceptedWithFlag: DiscoveredSeedCandidate[] = finalized.map((c) => {
    if (acceptedIds.has(c.nodeId)) {
      return accepted.find((a) => a.nodeId === c.nodeId) ?? { ...c, accepted: true };
    }
    return { ...c, accepted: false };
  });

  return {
    version: '1.1.0',
    query,
    performed: true,
    explicitSeedsAuthoritative: explicitSupplied,
    selectionPolicy,
    enableApiAnchoring,
    characterBudget: options.characterBudget ?? null,
    acceptedSeedNodeIds: accepted.map((c) => c.nodeId),
    rejectedCandidates,
    ambiguousCandidates,
    allCandidates: acceptedWithFlag,
    diversity: {
      frontendAccepted: fe,
      backendAccepted: be,
      operationAccepted: op,
    },
    limits: {
      maxAcceptedSeeds: maxAccepted,
      seedCostBudgetChars: costBudget,
      inspectedLexicalChunkIds: inspectedLexical,
    },
  };
}
