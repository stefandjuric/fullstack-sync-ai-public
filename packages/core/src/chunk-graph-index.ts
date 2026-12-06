import type { GraphNode } from '@fssync/graph';
import type { SourceChunk } from './chunks.js';
import type { ProjectGraphSnapshot } from './project-graph.js';

export const GRAPH_CHUNK_INDEX_VERSION = '1.0.0' as const;

export type ChunkGraphOwnershipKind = 'direct' | 'inherited' | 'orphan';

export interface ChunkOperationLink {
  chunkId: string;
  callNodeId: string;
  operationNodeId: string;
  association: 'direct' | 'inherited';
  inheritedFromChunkId?: string;
}

export interface ChunkNodeLookup {
  chunkId: string;
  classification: ChunkGraphOwnershipKind;
  /** Graph node IDs directly attached to this chunk and verified to exist in `snapshot.nodes`. */
  directNodeIds: readonly string[];
  /** Graph node IDs inherited from the nearest graph-linked ancestor chunk (empty if directly linked or orphan). */
  inheritedNodeIds: readonly string[];
  /** Ancestor chunk ID supplying `inheritedNodeIds`, or `null`. */
  inheritedFromChunkId: string | null;
  /** File-level `MODULE` node ID when present in `snapshot.nodes` (strictly distinct from symbol/call ownership). */
  moduleNodeId: string | null;
}

export interface NodeChunkLookupEntry {
  chunkId: string;
  association: 'direct' | 'inherited';
  /** Present only when `association === 'inherited'`. */
  inheritedFromChunkId?: string;
}

export interface AmbiguousChunkOwnership {
  chunkId: string;
  file: string;
  symbolNodeIds: readonly string[];
  reason: string;
}

export type InvalidChunkReferenceReason =
  | 'missing'
  | 'self-reference'
  | 'asymmetric-parent'
  | 'asymmetric-child'
  | 'parent-cycle';

export interface InvalidChunkReference {
  chunkId: string;
  refType: 'graph-node' | 'parent-chunk' | 'child-chunk';
  targetId: string;
  reason: InvalidChunkReferenceReason;
}

export interface GraphChunkIndexDiagnostics {
  /** Chunks with neither a verified direct graph node nor a graph-linked ancestor chunk. */
  orphanChunkIds: readonly string[];
  /** Chunks directly linked to multiple unrelated symbol nodes without a single lexical owner. */
  ambiguousOwnership: readonly AmbiguousChunkOwnership[];
  /** Invalid graph node IDs or dangling parent/child chunk references found while indexing. */
  invalidReferences: readonly InvalidChunkReference[];
}

export interface GraphChunkIndexSummary {
  totalChunks: number;
  directLinkedChunks: number;
  inheritedLinkedChunks: number;
  orphanChunks: number;
  orphanChunksWithModuleNode: number;
  /** Direct chunks overlapping multiple nested symbols that share one lexical enclosing owner (informational, not ambiguous). */
  coLocatedMultiSymbolChunks: number;
  ambiguousOwnershipChunks: number;
  invalidReferenceCount: number;
  operationsLinkedCount: number;
  operationChunkLinksCount: number;
}

export interface GraphChunkIndex {
  readonly version: typeof GRAPH_CHUNK_INDEX_VERSION;
  readonly chunkById: ReadonlyMap<string, SourceChunk>;
  readonly nodeById: ReadonlyMap<string, GraphNode>;
  /** Direct verified `graphNodeId -> chunkIds` lookup (excludes inherited children). */
  readonly chunksByNodeId: ReadonlyMap<string, readonly string[]>;
  /** Direct verified `chunkId -> graphNodeIds` lookup. */
  readonly directNodesByChunkId: ReadonlyMap<string, readonly string[]>;
  /** Inherited `chunkId -> { ancestorChunkId, nodeIds }` lookup (only for chunks with 0 direct nodes). */
  readonly inheritedNodesByChunkId: ReadonlyMap<
    string,
    { ancestorChunkId: string; nodeIds: readonly string[] }
  >;
  /** File-level `module:<file>` node ID for each chunk when that module exists in the snapshot. */
  readonly moduleNodeByChunkId: ReadonlyMap<string, string>;
  /** Verified `chunkId -> parentChunkId | null` lookup. */
  readonly parentByChunkId: ReadonlyMap<string, string | null>;
  /** Verified `chunkId -> childChunkIds` lookup. */
  readonly childrenByChunkId: ReadonlyMap<string, readonly string[]>;
  /** `projectRelativeFile -> chunkIds` in canonical source order. */
  readonly chunksByFile: ReadonlyMap<string, readonly string[]>;
  /** `${file}#${enclosingSymbol} -> chunkIds` in canonical source order. */
  readonly chunksByEnclosingSymbol: ReadonlyMap<string, readonly string[]>;
  /** `API_OPERATION nodeId -> linked SourceChunks` via existing `API_OPERATION -> API_CALL` (`CONSUMES_API`) edges. */
  readonly chunksByOperationId: ReadonlyMap<string, readonly ChunkOperationLink[]>;
  readonly diagnostics: GraphChunkIndexDiagnostics;
  readonly summary: GraphChunkIndexSummary;

  getChunksForNode(
    nodeId: string,
    options?: { includeInherited?: boolean },
  ): readonly NodeChunkLookupEntry[];
  getNodesForChunk(chunkId: string): ChunkNodeLookup | null;
  getChunksForOperation(operationNodeId: string): readonly ChunkOperationLink[];
  getChunksInFile(file: string): readonly SourceChunk[];
  getChunksByEnclosingSymbol(file: string, enclosingSymbol: string): readonly SourceChunk[];
  getAncestors(chunkId: string): readonly SourceChunk[];
  getDescendants(chunkId: string, maxDepth?: number): readonly SourceChunk[];
}

const SYMBOL_NODE_TYPES = new Set<GraphNode['type']>([
  'FUNCTION',
  'REACT_HOOK',
  'REACT_COMPONENT',
  'DTO',
  'TEST',
]);

/**
 * Builds a deterministic, bidirectional index between an existing `ProjectGraphSnapshot`
 * and materialized `SourceChunk`s without fabricating graph relationships.
 *
 * Distinguishes:
 * - **Direct associations**: verified `chunk.graphNodeIds` present in `snapshot.nodes`.
 * - **Inherited associations**: chunks with no direct graph node whose `parentChunkId` chain
 *   reaches a directly graph-linked ancestor chunk.
 * - **Orphan chunks**: chunks with neither direct nor inherited graph-node linkage (their
 *   file's `MODULE` node, if present, is exposed separately as `moduleNodeId`).
 */
export function buildGraphChunkIndex(
  snapshot: Pick<ProjectGraphSnapshot, 'nodes' | 'edges'>,
  chunks: readonly SourceChunk[],
): GraphChunkIndex {
  const nodeById = new Map<string, GraphNode>();
  for (const node of snapshot.nodes) {
    nodeById.set(node.id, node);
  }

  // Build lexical ENCLOSED_BY map (inner symbol -> enclosing symbol) to distinguish
  // legitimate nested symbols (e.g., mutationFn inside BookmarkButton) from true ambiguity.
  const enclosedBy = new Map<string, Set<string>>();
  for (const edge of snapshot.edges) {
    if (edge.type !== 'ENCLOSED_BY') continue;
    const set = enclosedBy.get(edge.source);
    if (set) set.add(edge.target);
    else enclosedBy.set(edge.source, new Set([edge.target]));
  }

  // Sort chunks deterministically and deduplicate by chunk.id (first wins in canonical order).
  const sortedChunks = [...chunks].sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.span.startLine - b.span.startLine ||
      a.span.startColumn - b.span.startColumn ||
      a.span.endLine - b.span.endLine ||
      a.span.endColumn - b.span.endColumn ||
      a.id.localeCompare(b.id),
  );
  const chunkById = new Map<string, SourceChunk>();
  for (const chunk of sortedChunks) {
    if (!chunkById.has(chunk.id)) {
      chunkById.set(chunk.id, chunk);
    }
  }
  const uniqueChunks = [...chunkById.values()];

  const invalidReferences: InvalidChunkReference[] = [];
  const directNodesByChunkId = new Map<string, string[]>();
  const chunksByNodeIdMutable = new Map<string, Set<string>>();
  const parentByChunkId = new Map<string, string | null>();
  const rawDeclaredChildrenByChunkId = new Map<string, Set<string>>();
  const childrenByChunkIdMutable = new Map<string, Set<string>>();
  const chunksByFileMutable = new Map<string, string[]>();
  const chunksByEnclosingMutable = new Map<string, string[]>();
  const moduleNodeByChunkId = new Map<string, string>();

  for (const chunk of uniqueChunks) {
    // 1. Validate direct graphNodeIds
    const validDirect: string[] = [];
    for (const nodeId of [...new Set(chunk.graphNodeIds)].sort((a, b) => a.localeCompare(b))) {
      if (!nodeById.has(nodeId)) {
        invalidReferences.push({
          chunkId: chunk.id,
          refType: 'graph-node',
          targetId: nodeId,
          reason: 'missing',
        });
        continue;
      }
      validDirect.push(nodeId);
      const bucket = chunksByNodeIdMutable.get(nodeId);
      if (bucket) bucket.add(chunk.id);
      else chunksByNodeIdMutable.set(nodeId, new Set([chunk.id]));
    }
    directNodesByChunkId.set(chunk.id, validDirect);

    // 2. Validate parent/child references (never fabricate missing chunks)
    if (chunk.parentChunkId !== null) {
      if (chunk.parentChunkId === chunk.id) {
        invalidReferences.push({
          chunkId: chunk.id,
          refType: 'parent-chunk',
          targetId: chunk.parentChunkId,
          reason: 'self-reference',
        });
        parentByChunkId.set(chunk.id, null);
      } else if (!chunkById.has(chunk.parentChunkId)) {
        invalidReferences.push({
          chunkId: chunk.id,
          refType: 'parent-chunk',
          targetId: chunk.parentChunkId,
          reason: 'missing',
        });
        parentByChunkId.set(chunk.id, null);
      } else {
        parentByChunkId.set(chunk.id, chunk.parentChunkId);
      }
    } else {
      parentByChunkId.set(chunk.id, null);
    }

    const declaredChildren = new Set<string>();
    for (const childId of new Set(chunk.childChunkIds)) {
      if (childId === chunk.id) {
        invalidReferences.push({
          chunkId: chunk.id,
          refType: 'child-chunk',
          targetId: childId,
          reason: 'self-reference',
        });
        continue;
      }
      if (!chunkById.has(childId)) {
        invalidReferences.push({
          chunkId: chunk.id,
          refType: 'child-chunk',
          targetId: childId,
          reason: 'missing',
        });
        continue;
      }
      declaredChildren.add(childId);
    }
    rawDeclaredChildrenByChunkId.set(chunk.id, declaredChildren);
    childrenByChunkIdMutable.set(chunk.id, new Set<string>());

    // 3. File and enclosing-symbol indices
    const fileList = chunksByFileMutable.get(chunk.file);
    if (fileList) fileList.push(chunk.id);
    else chunksByFileMutable.set(chunk.file, [chunk.id]);

    if (chunk.enclosingSymbol) {
      const key = `${chunk.file}#${chunk.enclosingSymbol}`;
      const encList = chunksByEnclosingMutable.get(key);
      if (encList) encList.push(chunk.id);
      else chunksByEnclosingMutable.set(key, [chunk.id]);
    }

    // 4. Separate module-level containment (strictly non-fabricated)
    const moduleId = `module:${chunk.file}`;
    if (nodeById.has(moduleId)) {
      moduleNodeByChunkId.set(chunk.id, moduleId);
    }
  }

  // Detect parent/child asymmetry and enforce a single canonical symmetric hierarchy policy:
  // `parentByChunkId` is the canonical upward link; `childrenByChunkId` is its exact inverse
  // (`childrenByChunkId.get(P).includes(C) <==> parentByChunkId.get(C) === P`).
  // One-way child declarations whose target does not point back to `parentId` are flagged as
  // `asymmetric-child` and excluded from `childrenByChunkId`. One-way parent links missing from
  // the parent's `childChunkIds` are flagged as `asymmetric-parent` and reflected in
  // `childrenByChunkId` so traversal and envelope `p`/`ch` fields stay symmetric.
  for (const [parentId, declaredChildren] of rawDeclaredChildrenByChunkId.entries()) {
    const verifiedChildren = childrenByChunkIdMutable.get(parentId)!;
    for (const childId of declaredChildren) {
      if (parentByChunkId.get(childId) !== parentId) {
        invalidReferences.push({
          chunkId: parentId,
          refType: 'child-chunk',
          targetId: childId,
          reason: 'asymmetric-child',
        });
      } else {
        verifiedChildren.add(childId);
      }
    }
  }

  for (const [childId, parentId] of parentByChunkId.entries()) {
    if (parentId === null) continue;
    const declared = rawDeclaredChildrenByChunkId.get(parentId);
    if (!declared || !declared.has(childId)) {
      invalidReferences.push({
        chunkId: childId,
        refType: 'parent-chunk',
        targetId: parentId,
        reason: 'asymmetric-parent',
      });
    }
    const verifiedChildren = childrenByChunkIdMutable.get(parentId);
    if (verifiedChildren) verifiedChildren.add(childId);
  }

  // Detect multi-node parent cycles deterministically without infinite loops.
  const cycleReported = new Set<string>();
  for (const chunk of uniqueChunks) {
    const pathIds: string[] = [];
    const indexInPath = new Map<string, number>();
    let cursor: string | null = chunk.id;
    while (cursor !== null) {
      const existingIdx = indexInPath.get(cursor);
      if (existingIdx !== undefined) {
        for (let i = existingIdx; i < pathIds.length; i += 1) {
          const nodeId = pathIds[i]!;
          const targetId = parentByChunkId.get(nodeId);
          if (targetId && !cycleReported.has(nodeId)) {
            cycleReported.add(nodeId);
            invalidReferences.push({
              chunkId: nodeId,
              refType: 'parent-chunk',
              targetId,
              reason: 'parent-cycle',
            });
          }
        }
        break;
      }
      indexInPath.set(cursor, pathIds.length);
      pathIds.push(cursor);
      cursor = parentByChunkId.get(cursor) ?? null;
    }
  }

  // Resolve inherited graph associations (cycle-safe walk of parentChunkId) and detect orphans.
  const inheritedNodesByChunkId = new Map<
    string,
    { ancestorChunkId: string; nodeIds: readonly string[] }
  >();
  const inheritedChunksByNodeId = new Map<
    string,
    Array<{ chunkId: string; inheritedFromChunkId: string }>
  >();
  const orphanChunkIds: string[] = [];

  for (const chunk of uniqueChunks) {
    const direct = directNodesByChunkId.get(chunk.id) ?? [];
    if (direct.length > 0) continue;

    let cursor = parentByChunkId.get(chunk.id) ?? null;
    const visited = new Set<string>([chunk.id]);
    let found: { ancestorChunkId: string; nodeIds: readonly string[] } | null = null;
    while (cursor !== null && !visited.has(cursor)) {
      visited.add(cursor);
      const ancestorDirect = directNodesByChunkId.get(cursor) ?? [];
      if (ancestorDirect.length > 0) {
        found = { ancestorChunkId: cursor, nodeIds: ancestorDirect };
        break;
      }
      cursor = parentByChunkId.get(cursor) ?? null;
    }

    if (found) {
      inheritedNodesByChunkId.set(chunk.id, found);
      for (const nodeId of found.nodeIds) {
        const list = inheritedChunksByNodeId.get(nodeId);
        const entry = { chunkId: chunk.id, inheritedFromChunkId: found.ancestorChunkId };
        if (list) list.push(entry);
        else inheritedChunksByNodeId.set(nodeId, [entry]);
      }
    } else {
      orphanChunkIds.push(chunk.id);
    }
  }

  // Classify multi-symbol direct chunks: distinguish co-located nested symbols (sharing one
  // lexical ENCLOSED_BY owner or a single graph-linked parentChunkId owner) from true ambiguity.
  const ambiguousOwnership: AmbiguousChunkOwnership[] = [];
  let coLocatedMultiSymbolChunks = 0;

  for (const chunk of uniqueChunks) {
    const direct = directNodesByChunkId.get(chunk.id) ?? [];
    const symbolIds = direct.filter((id) => {
      const node = nodeById.get(id);
      return node !== undefined && SYMBOL_NODE_TYPES.has(node.type);
    });
    if (symbolIds.length <= 1) continue;

    const parentSymbolOwner = findNearestAncestorSymbolOwner(
      chunk.id,
      parentByChunkId,
      directNodesByChunkId,
      nodeById,
    );

    if (hasSingleLexicalRoot(symbolIds, enclosedBy, parentSymbolOwner)) {
      coLocatedMultiSymbolChunks += 1;
    } else {
      ambiguousOwnership.push({
        chunkId: chunk.id,
        file: chunk.file,
        symbolNodeIds: symbolIds,
        reason:
          'Chunk directly overlaps multiple symbol graph nodes that do not share a single enclosing symbol owner.',
      });
    }
  }

  // Build deterministic API_OPERATION -> SourceChunk links exclusively via existing
  // CONSUMES_API edges (API_OPERATION -> API_CALL) and verified API_CALL -> chunk links.
  const chunksByNodeId = new Map<string, readonly string[]>();
  for (const [nodeId, chunkSet] of chunksByNodeIdMutable.entries()) {
    chunksByNodeId.set(
      nodeId,
      [...chunkSet].sort((a, b) => compareChunksById(a, b, chunkById)),
    );
  }

  const childrenByChunkId = new Map<string, readonly string[]>();
  for (const [chunkId, childSet] of childrenByChunkIdMutable.entries()) {
    childrenByChunkId.set(
      chunkId,
      [...childSet].sort((a, b) => compareChunksById(a, b, chunkById)),
    );
  }

  const chunksByOperationId = new Map<string, readonly ChunkOperationLink[]>();
  const opLinkBuckets = new Map<string, Map<string, ChunkOperationLink>>();

  for (const edge of snapshot.edges) {
    if (edge.type !== 'CONSUMES_API') continue;
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode) continue;

    let opNode: GraphNode | null = null;
    let callNode: GraphNode | null = null;
    if (sourceNode.type === 'API_OPERATION' && targetNode.type === 'API_CALL') {
      opNode = sourceNode;
      callNode = targetNode;
    } else if (targetNode.type === 'API_OPERATION' && sourceNode.type === 'API_CALL') {
      opNode = targetNode;
      callNode = sourceNode;
    }
    if (!opNode || !callNode) continue;

    const callChunkIds = chunksByNodeId.get(callNode.id) ?? [];
    for (const chunkId of callChunkIds) {
      const key = `${chunkId}\0${callNode.id}`;
      let bucket = opLinkBuckets.get(opNode.id);
      if (!bucket) {
        bucket = new Map<string, ChunkOperationLink>();
        opLinkBuckets.set(opNode.id, bucket);
      }
      if (!bucket.has(key)) {
        bucket.set(key, {
          chunkId,
          callNodeId: callNode.id,
          operationNodeId: opNode.id,
          association: 'direct',
        });
      }
    }
  }

  let operationChunkLinksCount = 0;
  for (const [opId, map] of opLinkBuckets.entries()) {
    const links = [...map.values()].sort(
      (a, b) =>
        compareChunksById(a.chunkId, b.chunkId, chunkById) ||
        a.callNodeId.localeCompare(b.callNodeId),
    );
    chunksByOperationId.set(opId, links);
    operationChunkLinksCount += links.length;
  }

  invalidReferences.sort(
    (a, b) =>
      a.chunkId.localeCompare(b.chunkId) ||
      a.refType.localeCompare(b.refType) ||
      a.targetId.localeCompare(b.targetId) ||
      a.reason.localeCompare(b.reason),
  );
  orphanChunkIds.sort((a, b) => compareChunksById(a, b, chunkById));
  ambiguousOwnership.sort((a, b) => compareChunksById(a.chunkId, b.chunkId, chunkById));

  const directLinkedChunks = uniqueChunks.length - inheritedNodesByChunkId.size - orphanChunkIds.length;
  const orphanChunksWithModuleNode = orphanChunkIds.filter((id) => moduleNodeByChunkId.has(id)).length;

  const summary: GraphChunkIndexSummary = {
    totalChunks: uniqueChunks.length,
    directLinkedChunks,
    inheritedLinkedChunks: inheritedNodesByChunkId.size,
    orphanChunks: orphanChunkIds.length,
    orphanChunksWithModuleNode,
    coLocatedMultiSymbolChunks,
    ambiguousOwnershipChunks: ambiguousOwnership.length,
    invalidReferenceCount: invalidReferences.length,
    operationsLinkedCount: chunksByOperationId.size,
    operationChunkLinksCount,
  };

  const diagnostics: GraphChunkIndexDiagnostics = {
    orphanChunkIds,
    ambiguousOwnership,
    invalidReferences,
  };

  return {
    version: GRAPH_CHUNK_INDEX_VERSION,
    chunkById,
    nodeById,
    chunksByNodeId,
    directNodesByChunkId,
    inheritedNodesByChunkId,
    moduleNodeByChunkId,
    parentByChunkId,
    childrenByChunkId,
    chunksByFile: chunksByFileMutable,
    chunksByEnclosingSymbol: chunksByEnclosingMutable,
    chunksByOperationId,
    diagnostics,
    summary,

    getChunksForNode(
      nodeId: string,
      options?: { includeInherited?: boolean },
    ): readonly NodeChunkLookupEntry[] {
      const directIds = chunksByNodeId.get(nodeId) ?? [];
      const entries: NodeChunkLookupEntry[] = directIds.map((chunkId) => ({
        chunkId,
        association: 'direct',
      }));
      if (options?.includeInherited) {
        const seen = new Set(directIds);
        const inherited = inheritedChunksByNodeId.get(nodeId) ?? [];
        for (const item of inherited) {
          if (seen.has(item.chunkId)) continue;
          seen.add(item.chunkId);
          entries.push({
            chunkId: item.chunkId,
            association: 'inherited',
            inheritedFromChunkId: item.inheritedFromChunkId,
          });
        }
      }
      return entries;
    },

    getNodesForChunk(chunkId: string): ChunkNodeLookup | null {
      if (!chunkById.has(chunkId)) return null;
      const directNodeIds = directNodesByChunkId.get(chunkId) ?? [];
      const inherited = inheritedNodesByChunkId.get(chunkId);
      const moduleNodeId = moduleNodeByChunkId.get(chunkId) ?? null;
      const classification: ChunkGraphOwnershipKind =
        directNodeIds.length > 0 ? 'direct' : inherited ? 'inherited' : 'orphan';
      return {
        chunkId,
        classification,
        directNodeIds,
        inheritedNodeIds: inherited ? inherited.nodeIds : [],
        inheritedFromChunkId: inherited ? inherited.ancestorChunkId : null,
        moduleNodeId,
      };
    },

    getChunksForOperation(operationNodeId: string): readonly ChunkOperationLink[] {
      return chunksByOperationId.get(operationNodeId) ?? [];
    },

    getChunksInFile(file: string): readonly SourceChunk[] {
      const ids = chunksByFileMutable.get(file) ?? [];
      return ids.map((id) => chunkById.get(id)!).filter(Boolean);
    },

    getChunksByEnclosingSymbol(file: string, enclosingSymbol: string): readonly SourceChunk[] {
      const ids = chunksByEnclosingMutable.get(`${file}#${enclosingSymbol}`) ?? [];
      return ids.map((id) => chunkById.get(id)!).filter(Boolean);
    },

    getAncestors(chunkId: string): readonly SourceChunk[] {
      const result: SourceChunk[] = [];
      const visited = new Set<string>([chunkId]);
      let cursor = parentByChunkId.get(chunkId) ?? null;
      while (cursor !== null && !visited.has(cursor)) {
        visited.add(cursor);
        const chunk = chunkById.get(cursor);
        if (!chunk) break;
        result.push(chunk);
        cursor = parentByChunkId.get(cursor) ?? null;
      }
      return result;
    },

    getDescendants(chunkId: string, maxDepth = 16): readonly SourceChunk[] {
      const result: SourceChunk[] = [];
      const visited = new Set<string>([chunkId]);
      const queue: Array<{ id: string; depth: number }> = [{ id: chunkId, depth: 0 }];
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (current.depth >= maxDepth) continue;
        const children = childrenByChunkId.get(current.id) ?? [];
        for (const childId of children) {
          if (visited.has(childId)) continue;
          visited.add(childId);
          const child = chunkById.get(childId);
          if (!child) continue;
          result.push(child);
          queue.push({ id: childId, depth: current.depth + 1 });
        }
      }
      return result;
    },
  };
}

function compareChunksById(
  leftId: string,
  rightId: string,
  chunkById: ReadonlyMap<string, SourceChunk>,
): number {
  const left = chunkById.get(leftId);
  const right = chunkById.get(rightId);
  if (!left || !right) return leftId.localeCompare(rightId);
  return (
    left.file.localeCompare(right.file) ||
    left.span.startLine - right.span.startLine ||
    left.span.startColumn - right.span.startColumn ||
    left.span.endLine - right.span.endLine ||
    left.span.endColumn - right.span.endColumn ||
    left.id.localeCompare(right.id)
  );
}

function findNearestAncestorSymbolOwner(
  chunkId: string,
  parentByChunkId: ReadonlyMap<string, string | null>,
  directNodesByChunkId: ReadonlyMap<string, readonly string[]>,
  nodeById: ReadonlyMap<string, GraphNode>,
): string | null {
  const visited = new Set<string>([chunkId]);
  let cursor = parentByChunkId.get(chunkId) ?? null;
  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    const nodes = directNodesByChunkId.get(cursor) ?? [];
    const sym = nodes.find((id) => {
      const node = nodeById.get(id);
      return node !== undefined && SYMBOL_NODE_TYPES.has(node.type);
    });
    if (sym) return sym;
    cursor = parentByChunkId.get(cursor) ?? null;
  }
  return null;
}

function hasSingleLexicalRoot(
  symbolIds: readonly string[],
  enclosedBy: ReadonlyMap<string, ReadonlySet<string>>,
  parentSymbolOwner: string | null,
): boolean {
  const roots = new Set<string>();
  const symbolSet = new Set(symbolIds);

  for (const id of symbolIds) {
    // Walk ENCLOSED_BY chain upward until reaching an owner in symbolSet, parentSymbolOwner,
    // or a top-level root.
    let current = id;
    const visited = new Set<string>([current]);
    let matchedRoot = id;
    while (true) {
      const owners = enclosedBy.get(current);
      if (!owners || owners.size === 0) break;
      const next = [...owners].sort((a, b) => a.localeCompare(b))[0]!;
      if (visited.has(next)) break;
      visited.add(next);
      current = next;
      if (symbolSet.has(current) || (parentSymbolOwner !== null && current === parentSymbolOwner)) {
        matchedRoot = current;
      }
    }
    roots.add(matchedRoot);
  }

  return roots.size === 1;
}
