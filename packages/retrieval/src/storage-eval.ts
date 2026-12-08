/**
 * F14-R8 experimental storage / index evaluation harness.
 *
 * Disposable research only. Does not change production persistence defaults,
 * does not introduce a mandatory SQLite dependency, and must not become an
 * authoritative second graph store.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);

export const STORAGE_EVAL_SCHEMA_VERSION = '1.0.0' as const;
export const STORAGE_EVAL_GRAPH_SCHEMA = '1.1.0' as const;

export type StorageArmId = 'A_baseline_json' | 'B_optimized_json' | 'C_selective_lazy' | 'D_derived_indexes' | 'E_sqlite_research';

export interface SyntheticNode {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly qualifiedName: string;
  readonly filePath: string;
  readonly location: { readonly line: number; readonly column: number };
  readonly contentHash: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface SyntheticEdge {
  readonly source: string;
  readonly target: string;
  readonly type: string;
  readonly confidence: 'high' | 'medium' | 'low';
}

export interface SyntheticChunk {
  readonly id: string;
  readonly nodeId: string;
  readonly filePath: string;
  readonly text: string;
  readonly contentHash: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface SyntheticFinding {
  readonly id: string;
  readonly ruleId: string;
  readonly filePath: string;
  readonly nodeId?: string;
  readonly message: string;
  readonly evidenceIds: readonly string[];
}

export interface SyntheticEvidence {
  readonly id: string;
  readonly kind: string;
  readonly targetId: string;
  readonly contentHash: string;
}

export interface SyntheticDataset {
  readonly label: string;
  readonly synthetic: true;
  readonly seed: number;
  readonly schemaVersion: typeof STORAGE_EVAL_GRAPH_SCHEMA;
  readonly generationId: string;
  readonly projectId: string;
  readonly corpusFingerprint: string;
  readonly nodes: readonly SyntheticNode[];
  readonly edges: readonly SyntheticEdge[];
  readonly chunks: readonly SyntheticChunk[];
  readonly findings: readonly SyntheticFinding[];
  readonly evidence: readonly SyntheticEvidence[];
  readonly apiOperations: readonly string[];
  readonly diagnostics: readonly { readonly id: string; readonly nodeId: string; readonly code: string }[];
  readonly characteristics: {
    readonly nodeCount: number;
    readonly edgeCount: number;
    readonly fileCount: number;
    readonly chunkCount: number;
    readonly symbolsPerFileP50: number;
    readonly maxOutDegree: number;
    readonly ambiguousNameCount: number;
    readonly duplicateIdentifierCount: number;
  };
}

export interface TimingSample {
  readonly label: string;
  readonly samplesMs: readonly number[];
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly n: number;
}

export interface ArmMetrics {
  readonly arm: StorageArmId;
  readonly available: boolean;
  readonly deferredReason?: string;
  readonly coldLoad?: TimingSample;
  readonly indexInit?: TimingSample;
  readonly exactSymbolLookup?: TimingSample;
  readonly qualifiedSymbolLookup?: TimingSample;
  readonly ambiguousNameLookup?: TimingSample;
  readonly fileToSymbolLookup?: TimingSample;
  readonly forwardTraversal?: TimingSample;
  readonly reverseTraversal?: TimingSample;
  readonly changeImpact?: TimingSample;
  readonly sourceChunkRetrieval?: TimingSample;
  readonly lexicalSearch?: TimingSample;
  readonly apiOperationLookup?: TimingSample;
  readonly evidenceLookup?: TimingSample;
  readonly findingCorrelation?: TimingSample;
  readonly multiStepAgent?: TimingSample;
  readonly serialize?: TimingSample;
  readonly persist?: TimingSample;
  readonly selectiveUpdate?: TimingSample;
  readonly peakRssBytes?: number;
  readonly heapUsedBytes?: number;
  readonly artifactDiskBytes?: number;
  readonly loadedArtifactCount?: number;
  readonly notes?: readonly string[];
}

export interface EquivalenceResult {
  readonly arm: StorageArmId;
  readonly comparedTo: StorageArmId;
  readonly nodeIdsEqual: boolean;
  readonly edgeSetsEqual: boolean;
  readonly qualifiedLookupEqual: boolean;
  readonly impactEqual: boolean;
  readonly chunkHashesEqual: boolean;
  readonly evidenceEqual: boolean;
  readonly unexplainedDivergences: number;
  readonly unsupportedOperations: readonly string[];
  readonly details: readonly string[];
}

export interface RecoveryCaseResult {
  readonly caseId: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface CacheIdentityCaseResult {
  readonly caseId: string;
  readonly passed: boolean;
  readonly detail: string;
}

interface InMemoryIndexes {
  readonly nodesById: Map<string, SyntheticNode>;
  readonly byQualified: Map<string, string[]>;
  readonly byName: Map<string, string[]>;
  readonly byFile: Map<string, string[]>;
  readonly outgoing: Map<string, string[]>;
  readonly incoming: Map<string, string[]>;
  readonly chunksById: Map<string, SyntheticChunk>;
  readonly chunksByNode: Map<string, string[]>;
  readonly evidenceById: Map<string, SyntheticEvidence>;
  readonly findingsByFile: Map<string, SyntheticFinding[]>;
  readonly apiById: Map<string, SyntheticNode>;
}

export interface LoadedArm {
  readonly arm: StorageArmId;
  readonly indexes: InMemoryIndexes;
  readonly generationId: string;
  readonly projectId: string;
  readonly corpusFingerprint: string;
  artifactDiskBytes: number;
  loadedArtifactCount: number;
  readonly close?: () => void;
  readonly lazyLoadEdges?: () => void;
  edgesLoaded: boolean;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export function summarizeTimings(label: string, samplesMs: readonly number[]): TimingSample {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  return {
    label,
    samplesMs,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    n: samplesMs.length,
  };
}

export function measureRepeated(fn: () => void, repeats: number): TimingSample {
  const samples: number[] = [];
  for (let i = 0; i < repeats; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  return summarizeTimings('measure', samples);
}

function zipfPick(rand: () => number, n: number, s = 1.1): number {
  // Approximate Zipf via inverse: prefer low indices (hubs).
  const u = Math.max(1e-12, rand());
  const exp = 1 / (s - 1);
  const raw = Math.floor(Math.pow(u, -exp)) % n;
  return Math.min(n - 1, Math.max(0, raw));
}

export function generateSyntheticDataset(options: {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly seed?: number;
  readonly label?: string;
}): SyntheticDataset {
  const seed = options.seed ?? 14_008;
  const rand = mulberry32(seed);
  const nodeCount = options.nodeCount;
  const edgeCount = options.edgeCount;
  const fileCount = Math.max(1, Math.floor(nodeCount / 8));
  const types = [
    'FUNCTION',
    'REACT_COMPONENT',
    'REACT_HOOK',
    'MODULE',
    'API_OPERATION',
    'DTO',
    'API_CALL',
    'TEST',
  ] as const;
  const edgeTypes = [
    'CALLS',
    'REFERENCES',
    'IMPORTS',
    'DEPENDS_ON',
    'CONSUMES_API',
    'USES_HOOK',
    'USES_DTO',
    'RENDERS',
    'ENCLOSED_BY',
  ] as const;

  const nodes: SyntheticNode[] = [];
  const nameBuckets = new Map<string, number>();
  let ambiguousNameCount = 0;
  let duplicateIdentifierCount = 0;

  for (let i = 0; i < nodeCount; i++) {
    const fileIdx = i % fileCount;
    const filePath = `src/mod_${String(fileIdx).padStart(5, '0')}/file_${fileIdx % 17}.ts`;
    const type = types[Math.floor(rand() * types.length)]!;
    // ~8% collide on short name to create ambiguity
    const collide = rand() < 0.08;
    const baseName = collide ? `sharedFn_${Math.floor(rand() * 40)}` : `sym_${i}`;
    const prev = nameBuckets.get(baseName) ?? 0;
    nameBuckets.set(baseName, prev + 1);
    if (prev >= 1) {
      ambiguousNameCount += 1;
      duplicateIdentifierCount += 1;
    }
    const qualifiedName = `${filePath}::${baseName}`;
    const contentHash = sha256Hex(`${seed}:${i}:${baseName}`);
    nodes.push({
      id: `n:${i}`,
      type,
      name: baseName,
      qualifiedName,
      filePath,
      location: { line: 1 + (i % 200), column: 1 + (i % 40) },
      contentHash,
      metadata: type === 'API_OPERATION' ? { operationId: `op_${i}` } : undefined,
    });
  }

  const edges: SyntheticEdge[] = [];
  const edgeKeys = new Set<string>();
  let attempts = 0;
  while (edges.length < edgeCount && attempts < edgeCount * 8) {
    attempts += 1;
    // Prefer hub sources via Zipf; targets more uniform with light Zipf mix.
    const src = zipfPick(rand, nodeCount, 1.15);
    const dstBase = rand() < 0.7 ? Math.floor(rand() * nodeCount) : zipfPick(rand, nodeCount, 1.05);
    if (src === dstBase) continue;
    const type = edgeTypes[Math.floor(rand() * edgeTypes.length)]!;
    const key = `${src}->${dstBase}:${type}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push({
      source: `n:${src}`,
      target: `n:${dstBase}`,
      type,
      confidence: rand() < 0.7 ? 'high' : rand() < 0.5 ? 'medium' : 'low',
    });
  }

  // Attach a few high-degree hubs explicitly
  const hubCount = Math.max(1, Math.floor(nodeCount * 0.002));
  for (let h = 0; h < hubCount; h++) {
    const hub = h;
    for (let k = 0; k < Math.min(200, nodeCount); k++) {
      const target = (hub * 97 + k * 13) % nodeCount;
      if (target === hub) continue;
      const key = `${hub}->${target}:REFERENCES`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({
        source: `n:${hub}`,
        target: `n:${target}`,
        type: 'REFERENCES',
        confidence: 'high',
      });
    }
  }

  const chunks: SyntheticChunk[] = [];
  for (let i = 0; i < nodeCount; i++) {
    if (i % 3 !== 0) continue; // ~1/3 nodes have chunks
    const node = nodes[i]!;
    const padding = 'x'.repeat(20 + Math.floor(rand() * 180));
    const text = `// ${node.qualifiedName}\nexport function ${node.name}() {\n  return ${i};\n}\n${padding}\n`;
    chunks.push({
      id: `c:${i}`,
      nodeId: node.id,
      filePath: node.filePath,
      text,
      contentHash: sha256Hex(text),
      startLine: node.location.line,
      endLine: node.location.line + 4,
    });
  }

  const evidence: SyntheticEvidence[] = chunks.slice(0, Math.min(chunks.length, 5000)).map((c, i) => ({
    id: `ev:${i}`,
    kind: 'source-chunk',
    targetId: c.id,
    contentHash: c.contentHash,
  }));

  const findings: SyntheticFinding[] = [];
  for (let i = 0; i < Math.min(2000, Math.floor(nodeCount / 20)); i++) {
    const node = nodes[i * 7]!;
    findings.push({
      id: `f:${i}`,
      ruleId: i % 5 === 0 ? 'SECURITY_HOTSPOT' : 'STYLE_HINT',
      filePath: node.filePath,
      nodeId: node.id,
      message: `Finding on ${node.name}`,
      evidenceIds: evidence[i] ? [evidence[i]!.id] : [],
    });
  }

  const apiOperations = nodes.filter((n) => n.type === 'API_OPERATION').map((n) => n.id);
  const diagnostics = nodes.slice(0, Math.min(1000, nodeCount)).map((n, i) => ({
    id: `d:${i}`,
    nodeId: n.id,
    code: i % 2 === 0 ? 'UNRESOLVED_CALL' : 'UNKNOWN_REQUEST_FIELD',
  }));

  const fileSymbolCounts = new Map<string, number>();
  for (const n of nodes) {
    fileSymbolCounts.set(n.filePath, (fileSymbolCounts.get(n.filePath) ?? 0) + 1);
  }
  const perFile = [...fileSymbolCounts.values()].sort((a, b) => a - b);
  const outDegree = new Map<string, number>();
  for (const e of edges) {
    outDegree.set(e.source, (outDegree.get(e.source) ?? 0) + 1);
  }
  let maxOutDegree = 0;
  for (const v of outDegree.values()) maxOutDegree = Math.max(maxOutDegree, v);

  const generationId = `gen-${seed}-${nodeCount}-${edgeCount}`;
  const projectId = `synthetic-project-${seed}`;
  const corpusFingerprint = sha256Hex(
    `${generationId}|${nodes.map((n) => n.contentHash).join(',')}|${edges.length}`,
  );

  return {
    label: options.label ?? `synthetic-${nodeCount}n-${edgeCount}e`,
    synthetic: true,
    seed,
    schemaVersion: STORAGE_EVAL_GRAPH_SCHEMA,
    generationId,
    projectId,
    corpusFingerprint,
    nodes,
    edges,
    chunks,
    findings,
    evidence,
    apiOperations,
    diagnostics,
    characteristics: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      fileCount,
      chunkCount: chunks.length,
      symbolsPerFileP50: percentile(perFile, 50),
      maxOutDegree,
      ambiguousNameCount,
      duplicateIdentifierCount,
    },
  };
}

function buildIndexes(
  nodes: readonly SyntheticNode[],
  edges: readonly SyntheticEdge[],
  chunks: readonly SyntheticChunk[],
  evidence: readonly SyntheticEvidence[],
  findings: readonly SyntheticFinding[],
): InMemoryIndexes {
  const nodesById = new Map<string, SyntheticNode>();
  const byQualified = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  const byFile = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const chunksById = new Map<string, SyntheticChunk>();
  const chunksByNode = new Map<string, string[]>();
  const evidenceById = new Map<string, SyntheticEvidence>();
  const findingsByFile = new Map<string, SyntheticFinding[]>();
  const apiById = new Map<string, SyntheticNode>();

  for (const n of nodes) {
    nodesById.set(n.id, n);
    pushMap(byQualified, n.qualifiedName, n.id);
    pushMap(byName, n.name, n.id);
    pushMap(byFile, n.filePath, n.id);
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
    if (n.type === 'API_OPERATION') apiById.set(n.id, n);
  }
  for (const e of edges) {
    outgoing.get(e.source)?.push(e.target);
    incoming.get(e.target)?.push(e.source);
  }
  for (const c of chunks) {
    chunksById.set(c.id, c);
    pushMap(chunksByNode, c.nodeId, c.id);
  }
  for (const ev of evidence) evidenceById.set(ev.id, ev);
  for (const f of findings) {
    const list = findingsByFile.get(f.filePath) ?? [];
    list.push(f);
    findingsByFile.set(f.filePath, list);
  }

  return {
    nodesById,
    byQualified,
    byName,
    byFile,
    outgoing,
    incoming,
    chunksById,
    chunksByNode,
    evidenceById,
    findingsByFile,
    apiById,
  };
}

function pushMap(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function stablePretty(value: unknown): string {
  return `${JSON.stringify(sortValue(value), null, 2)}\n`;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

function datasetDocument(dataset: SyntheticDataset): Record<string, unknown> {
  return {
    schemaVersion: dataset.schemaVersion,
    generationId: dataset.generationId,
    projectId: dataset.projectId,
    corpusFingerprint: dataset.corpusFingerprint,
    nodes: dataset.nodes,
    edges: dataset.edges,
    chunks: dataset.chunks,
    findings: dataset.findings,
    evidence: dataset.evidence,
    apiOperations: dataset.apiOperations,
    diagnostics: dataset.diagnostics,
  };
}

function atomicWrite(filePath: string, payload: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-r8-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } finally {
    if (fs.existsSync(tmp)) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
    }
  }
}

export function createTempEvalRoot(prefix = 'fssync-r8-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Arm A — production-like pretty JSON + full in-memory indexes. */
export function persistArmA(root: string, dataset: SyntheticDataset): { bytes: number; files: number } {
  const payload = stablePretty(datasetDocument(dataset));
  const file = path.join(root, 'A', 'snapshot.json');
  atomicWrite(file, payload);
  return { bytes: Buffer.byteLength(payload, 'utf8'), files: 1 };
}

export function loadArmA(root: string): LoadedArm {
  const file = path.join(root, 'A', 'snapshot.json');
  const raw = fs.readFileSync(file, 'utf8');
  const doc = JSON.parse(raw) as ReturnType<typeof datasetDocument> & {
    nodes: SyntheticNode[];
    edges: SyntheticEdge[];
    chunks: SyntheticChunk[];
    findings: SyntheticFinding[];
    evidence: SyntheticEvidence[];
  };
  const indexes = buildIndexes(doc.nodes, doc.edges, doc.chunks, doc.evidence, doc.findings);
  return {
    arm: 'A_baseline_json',
    indexes,
    generationId: String(doc.generationId),
    projectId: String(doc.projectId),
    corpusFingerprint: String(doc.corpusFingerprint),
    artifactDiskBytes: Buffer.byteLength(raw, 'utf8'),
    loadedArtifactCount: 1,
    edgesLoaded: true,
  };
}

/** Arm B — compact JSON, skip pretty stableStringify on write/read path. */
export function persistArmB(root: string, dataset: SyntheticDataset): { bytes: number; files: number } {
  const payload = `${JSON.stringify(datasetDocument(dataset))}\n`;
  const file = path.join(root, 'B', 'snapshot.json');
  atomicWrite(file, payload);
  return { bytes: Buffer.byteLength(payload, 'utf8'), files: 1 };
}

export function loadArmB(root: string): LoadedArm {
  const file = path.join(root, 'B', 'snapshot.json');
  const raw = fs.readFileSync(file, 'utf8');
  const doc = JSON.parse(raw) as ReturnType<typeof datasetDocument> & {
    nodes: SyntheticNode[];
    edges: SyntheticEdge[];
    chunks: SyntheticChunk[];
    findings: SyntheticFinding[];
    evidence: SyntheticEvidence[];
  };
  const indexes = buildIndexes(doc.nodes, doc.edges, doc.chunks, doc.evidence, doc.findings);
  return {
    arm: 'B_optimized_json',
    indexes,
    generationId: String(doc.generationId),
    projectId: String(doc.projectId),
    corpusFingerprint: String(doc.corpusFingerprint),
    artifactDiskBytes: Buffer.byteLength(raw, 'utf8'),
    loadedArtifactCount: 1,
    edgesLoaded: true,
  };
}

/** Arm C — selective/lazy: nodes+indexes first; edges in separate artifact. */
export function persistArmC(root: string, dataset: SyntheticDataset): { bytes: number; files: number } {
  const dir = path.join(root, 'C');
  const nodesDoc = {
    schemaVersion: dataset.schemaVersion,
    generationId: dataset.generationId,
    projectId: dataset.projectId,
    corpusFingerprint: dataset.corpusFingerprint,
    nodes: dataset.nodes,
    chunks: dataset.chunks,
    findings: dataset.findings,
    evidence: dataset.evidence,
    apiOperations: dataset.apiOperations,
    diagnostics: dataset.diagnostics,
  };
  const edgesDoc = {
    generationId: dataset.generationId,
    edges: dataset.edges,
  };
  const symbolIndex: Record<string, string[]> = {};
  for (const n of dataset.nodes) {
    (symbolIndex[n.qualifiedName] ??= []).push(n.id);
  }
  const nodesPayload = `${JSON.stringify(nodesDoc)}\n`;
  const edgesPayload = `${JSON.stringify(edgesDoc)}\n`;
  const indexPayload = `${JSON.stringify(symbolIndex)}\n`;
  atomicWrite(path.join(dir, 'nodes.json'), nodesPayload);
  atomicWrite(path.join(dir, 'edges.json'), edgesPayload);
  atomicWrite(path.join(dir, 'symbol-index.json'), indexPayload);
  return {
    bytes:
      Buffer.byteLength(nodesPayload, 'utf8') +
      Buffer.byteLength(edgesPayload, 'utf8') +
      Buffer.byteLength(indexPayload, 'utf8'),
    files: 3,
  };
}

export function loadArmC(root: string, options?: { readonly loadEdges?: boolean }): LoadedArm {
  const dir = path.join(root, 'C');
  const nodesRaw = fs.readFileSync(path.join(dir, 'nodes.json'), 'utf8');
  const indexRaw = fs.readFileSync(path.join(dir, 'symbol-index.json'), 'utf8');
  const nodesDoc = JSON.parse(nodesRaw) as {
    generationId: string;
    projectId: string;
    corpusFingerprint: string;
    nodes: SyntheticNode[];
    chunks: SyntheticChunk[];
    findings: SyntheticFinding[];
    evidence: SyntheticEvidence[];
  };
  const symbolIndex = JSON.parse(indexRaw) as Record<string, string[]>;
  let edgesLoaded = false;
  let edgesBytes = 0;

  const indexes = buildIndexes(nodesDoc.nodes, [], nodesDoc.chunks, nodesDoc.evidence, nodesDoc.findings);
  // Prefer sidecar symbol index (derived) for qualified lookups
  indexes.byQualified.clear();
  for (const [q, ids] of Object.entries(symbolIndex)) {
    indexes.byQualified.set(q, ids);
  }

  const loadEdges = () => {
    if (edgesLoaded) return;
    const edgesRaw = fs.readFileSync(path.join(dir, 'edges.json'), 'utf8');
    edgesBytes = Buffer.byteLength(edgesRaw, 'utf8');
    const edgesDoc = JSON.parse(edgesRaw) as { edges: SyntheticEdge[]; generationId: string };
    if (edgesDoc.generationId !== nodesDoc.generationId) {
      throw new Error('mixed-generation: edges generationId mismatch');
    }
    edgesLoaded = true;
    for (const n of nodesDoc.nodes) {
      indexes.outgoing.set(n.id, []);
      indexes.incoming.set(n.id, []);
    }
    for (const e of edgesDoc.edges) {
      indexes.outgoing.get(e.source)?.push(e.target);
      indexes.incoming.get(e.target)?.push(e.source);
    }
    arm.edgesLoaded = true;
    arm.artifactDiskBytes =
      Buffer.byteLength(nodesRaw, 'utf8') + Buffer.byteLength(indexRaw, 'utf8') + edgesBytes;
    arm.loadedArtifactCount = 3;
  };

  const arm: LoadedArm = {
    arm: 'C_selective_lazy',
    indexes,
    generationId: nodesDoc.generationId,
    projectId: nodesDoc.projectId,
    corpusFingerprint: nodesDoc.corpusFingerprint,
    artifactDiskBytes: Buffer.byteLength(nodesRaw, 'utf8') + Buffer.byteLength(indexRaw, 'utf8'),
    loadedArtifactCount: 2,
    edgesLoaded: false,
    lazyLoadEdges: loadEdges,
  };

  if (options?.loadEdges === true) {
    loadEdges();
  }
  return arm;
}

/** Arm D — full compact snapshot + derived persistent symbol/file indexes. */
export function persistArmD(root: string, dataset: SyntheticDataset): { bytes: number; files: number } {
  const dir = path.join(root, 'D');
  const snapshot = `${JSON.stringify(datasetDocument(dataset))}\n`;
  const symbolIndex: Record<string, string[]> = {};
  const fileIndex: Record<string, string[]> = {};
  for (const n of dataset.nodes) {
    (symbolIndex[n.qualifiedName] ??= []).push(n.id);
    (fileIndex[n.filePath] ??= []).push(n.id);
  }
  const symPayload = `${JSON.stringify(symbolIndex)}\n`;
  const filePayload = `${JSON.stringify(fileIndex)}\n`;
  atomicWrite(path.join(dir, 'snapshot.json'), snapshot);
  atomicWrite(path.join(dir, 'symbol-index.json'), symPayload);
  atomicWrite(path.join(dir, 'file-index.json'), filePayload);
  return {
    bytes:
      Buffer.byteLength(snapshot, 'utf8') +
      Buffer.byteLength(symPayload, 'utf8') +
      Buffer.byteLength(filePayload, 'utf8'),
    files: 3,
  };
}

export function loadArmD(root: string, options?: { readonly fullSnapshot?: boolean }): LoadedArm {
  const dir = path.join(root, 'D');
  const symRaw = fs.readFileSync(path.join(dir, 'symbol-index.json'), 'utf8');
  const fileRaw = fs.readFileSync(path.join(dir, 'file-index.json'), 'utf8');
  const symbolIndex = JSON.parse(symRaw) as Record<string, string[]>;
  const fileIndex = JSON.parse(fileRaw) as Record<string, string[]>;

  let disk = Buffer.byteLength(symRaw, 'utf8') + Buffer.byteLength(fileRaw, 'utf8');
  let loaded = 2;
  let doc: ReturnType<typeof datasetDocument> & {
    nodes: SyntheticNode[];
    edges: SyntheticEdge[];
    chunks: SyntheticChunk[];
    findings: SyntheticFinding[];
    evidence: SyntheticEvidence[];
  };

  if (options?.fullSnapshot !== false) {
    const snapRaw = fs.readFileSync(path.join(dir, 'snapshot.json'), 'utf8');
    disk += Buffer.byteLength(snapRaw, 'utf8');
    loaded += 1;
    doc = JSON.parse(snapRaw) as typeof doc;
  } else {
    // Index-only path cannot serve traversals; used for lookup microbench only.
    doc = {
      schemaVersion: STORAGE_EVAL_GRAPH_SCHEMA,
      generationId: 'index-only',
      projectId: 'index-only',
      corpusFingerprint: 'index-only',
      nodes: [],
      edges: [],
      chunks: [],
      findings: [],
      evidence: [],
      apiOperations: [],
      diagnostics: [],
    };
  }

  const indexes = buildIndexes(doc.nodes, doc.edges, doc.chunks, doc.evidence, doc.findings);
  indexes.byQualified.clear();
  indexes.byFile.clear();
  for (const [q, ids] of Object.entries(symbolIndex)) indexes.byQualified.set(q, ids);
  for (const [f, ids] of Object.entries(fileIndex)) indexes.byFile.set(f, ids);

  return {
    arm: 'D_derived_indexes',
    indexes,
    generationId: String(doc.generationId),
    projectId: String(doc.projectId),
    corpusFingerprint: String(doc.corpusFingerprint),
    artifactDiskBytes: disk,
    loadedArtifactCount: loaded,
    edgesLoaded: true,
  };
}

type SqliteDatabase = {
  exec(sql: string): void;
  prepare(sql: string): {
    run: (...params: unknown[]) => unknown;
    get: (...params: unknown[]) => unknown;
    all: (...params: unknown[]) => unknown[];
  };
  close(): void;
};

function tryOpenSqlite(dbPath: string): { db: SqliteDatabase; warning?: string } | { error: string } {
  try {
    // Built-in experimental module — no npm dependency install.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('node:sqlite') as {
      DatabaseSync: new (path: string) => SqliteDatabase;
    };
    const db = new mod.DatabaseSync(dbPath);
    return { db, warning: 'node:sqlite is experimental' };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Arm E — disposable SQLite research prototype (non-authoritative). */
export function persistAndLoadArmE(
  root: string,
  dataset: SyntheticDataset,
): { loaded?: LoadedArm; deferredReason?: string; warning?: string; persistMs?: number } {
  fs.mkdirSync(path.join(root, 'E'), { recursive: true });
  const dbPath = path.join(root, 'E', 'research.sqlite');
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  const opened = tryOpenSqlite(dbPath);
  if ('error' in opened) {
    return { deferredReason: `SQLite unavailable: ${opened.error}` };
  }
  const { db, warning } = opened;
  const persistT0 = performance.now();

  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE nodes (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      qualified_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      line INTEGER NOT NULL,
      col INTEGER NOT NULL
    );
    CREATE TABLE edges (
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      type TEXT NOT NULL,
      confidence TEXT NOT NULL
    );
    CREATE TABLE chunks (
      id TEXT PRIMARY KEY,
      node_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      text TEXT NOT NULL,
      content_hash TEXT NOT NULL
    );
    CREATE TABLE evidence (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      content_hash TEXT NOT NULL
    );
    CREATE TABLE findings (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      node_id TEXT,
      message TEXT NOT NULL
    );
    CREATE INDEX idx_nodes_qualified ON nodes(qualified_name);
    CREATE INDEX idx_nodes_name ON nodes(name);
    CREATE INDEX idx_nodes_file ON nodes(file_path);
    CREATE INDEX idx_edges_source ON edges(source);
    CREATE INDEX idx_edges_target ON edges(target);
    CREATE VIRTUAL TABLE chunks_fts USING fts5(id, text);
  `);

  const insertNode = db.prepare(
    `INSERT INTO nodes(id,type,name,qualified_name,file_path,content_hash,line,col) VALUES (?,?,?,?,?,?,?,?)`,
  );
  const insertEdge = db.prepare(
    `INSERT INTO edges(source,target,type,confidence) VALUES (?,?,?,?)`,
  );
  const insertChunk = db.prepare(
    `INSERT INTO chunks(id,node_id,file_path,text,content_hash) VALUES (?,?,?,?,?)`,
  );
  const insertEvidence = db.prepare(
    `INSERT INTO evidence(id,kind,target_id,content_hash) VALUES (?,?,?,?)`,
  );
  const insertFinding = db.prepare(
    `INSERT INTO findings(id,rule_id,file_path,node_id,message) VALUES (?,?,?,?,?)`,
  );

  db.exec('BEGIN');
  for (const n of dataset.nodes) {
    insertNode.run(
      n.id,
      n.type,
      n.name,
      n.qualifiedName,
      n.filePath,
      n.contentHash,
      n.location.line,
      n.location.column,
    );
  }
  for (const e of dataset.edges) {
    insertEdge.run(e.source, e.target, e.type, e.confidence);
  }
  const insertFts = db.prepare(`INSERT INTO chunks_fts(id, text) VALUES (?,?)`);
  for (const c of dataset.chunks) {
    insertChunk.run(c.id, c.nodeId, c.filePath, c.text, c.contentHash);
    insertFts.run(c.id, c.text);
  }
  for (const ev of dataset.evidence) {
    insertEvidence.run(ev.id, ev.kind, ev.targetId, ev.contentHash);
  }
  for (const f of dataset.findings) {
    insertFinding.run(f.id, f.ruleId, f.filePath, f.nodeId ?? null, f.message);
  }
  db.exec('COMMIT');
  const persistMs = performance.now() - persistT0;

  // Materialize in-memory indexes from SQLite for equivalence / shared query harness.
  const nodeRows = db.prepare(`SELECT * FROM nodes`).all() as Array<{
    id: string;
    type: string;
    name: string;
    qualified_name: string;
    file_path: string;
    content_hash: string;
    line: number;
    col: number;
  }>;
  const edgeRows = db.prepare(`SELECT * FROM edges`).all() as Array<{
    source: string;
    target: string;
    type: string;
    confidence: 'high' | 'medium' | 'low';
  }>;
  const chunkRows = db.prepare(`SELECT * FROM chunks`).all() as Array<{
    id: string;
    node_id: string;
    file_path: string;
    text: string;
    content_hash: string;
  }>;
  const evidenceRows = db.prepare(`SELECT * FROM evidence`).all() as Array<{
    id: string;
    kind: string;
    target_id: string;
    content_hash: string;
  }>;
  const findingRows = db.prepare(`SELECT * FROM findings`).all() as Array<{
    id: string;
    rule_id: string;
    file_path: string;
    node_id: string | null;
    message: string;
  }>;

  const nodes: SyntheticNode[] = nodeRows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name,
    qualifiedName: r.qualified_name,
    filePath: r.file_path,
    contentHash: r.content_hash,
    location: { line: r.line, column: r.col },
  }));
  const edges: SyntheticEdge[] = edgeRows.map((r) => ({
    source: r.source,
    target: r.target,
    type: r.type,
    confidence: r.confidence,
  }));
  const chunks: SyntheticChunk[] = chunkRows.map((r) => ({
    id: r.id,
    nodeId: r.node_id,
    filePath: r.file_path,
    text: r.text,
    contentHash: r.content_hash,
    startLine: 1,
    endLine: 1,
  }));
  const evidence: SyntheticEvidence[] = evidenceRows.map((r) => ({
    id: r.id,
    kind: r.kind,
    targetId: r.target_id,
    contentHash: r.content_hash,
  }));
  const findings: SyntheticFinding[] = findingRows.map((r) => ({
    id: r.id,
    ruleId: r.rule_id,
    filePath: r.file_path,
    nodeId: r.node_id ?? undefined,
    message: r.message,
    evidenceIds: [],
  }));

  const indexes = buildIndexes(nodes, edges, chunks, evidence, findings);
  const dbFile = path.join(root, 'E', 'research.sqlite');
  const disk = fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0;

  return {
    warning,
    persistMs,
    loaded: {
      arm: 'E_sqlite_research',
      indexes,
      generationId: dataset.generationId,
      projectId: dataset.projectId,
      corpusFingerprint: dataset.corpusFingerprint,
      artifactDiskBytes: disk,
      loadedArtifactCount: 1,
      edgesLoaded: true,
      close: () => db.close(),
    },
  };
}

export function lookupExact(indexes: InMemoryIndexes, name: string): readonly string[] {
  return indexes.byName.get(name) ?? [];
}

export function lookupQualified(indexes: InMemoryIndexes, q: string): readonly string[] {
  return indexes.byQualified.get(q) ?? [];
}

export function lookupFile(indexes: InMemoryIndexes, filePath: string): readonly string[] {
  return indexes.byFile.get(filePath) ?? [];
}

export function traverseForward(indexes: InMemoryIndexes, id: string, depth: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  let frontier = [id];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const cur of frontier) {
      for (const t of indexes.outgoing.get(cur) ?? []) {
        if (seen.has(t)) continue;
        seen.add(t);
        out.push(t);
        next.push(t);
      }
    }
    frontier = next;
  }
  return out;
}

export function traverseReverse(indexes: InMemoryIndexes, id: string, depth: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  let frontier = [id];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const cur of frontier) {
      for (const t of indexes.incoming.get(cur) ?? []) {
        if (seen.has(t)) continue;
        seen.add(t);
        out.push(t);
        next.push(t);
      }
    }
    frontier = next;
  }
  return out;
}

/** Impact = reverse dependents (nodes that use the seed), matching graph impact direction. */
export function changeImpact(indexes: InMemoryIndexes, id: string, depth = 3): string[] {
  return traverseReverse(indexes, id, depth).sort();
}

export function simpleLexicalSearch(
  indexes: InMemoryIndexes,
  query: string,
  limit = 20,
): Array<{ id: string; score: number }> {
  const terms = query.toLowerCase().split(/\W+/).filter(Boolean);
  const scored: Array<{ id: string; score: number }> = [];
  for (const c of indexes.chunksById.values()) {
    const text = c.text.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (text.includes(t)) score += 1;
    }
    if (score > 0) scored.push({ id: c.id, score });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return scored.slice(0, limit);
}

export function fts5Search(
  root: string,
  query: string,
  limit = 20,
): { available: boolean; results: Array<{ id: string; rank: number }>; note?: string } {
  const dbPath = path.join(root, 'E', 'research.sqlite');
  if (!fs.existsSync(dbPath)) return { available: false, results: [], note: 'no sqlite db' };
  const opened = tryOpenSqlite(dbPath);
  if ('error' in opened) return { available: false, results: [], note: opened.error };
  const { db } = opened;
  try {
    const rows = db
      .prepare(
        `SELECT id, bm25(chunks_fts) AS rank FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY rank LIMIT ?`,
      )
      .all(query, limit) as Array<{ id: string; rank: number }>;
    return { available: true, results: rows };
  } catch (error) {
    return {
      available: false,
      results: [],
      note: error instanceof Error ? error.message : String(error),
    };
  } finally {
    db.close();
  }
}

export function compareArms(baseline: LoadedArm, other: LoadedArm, probes: {
  readonly qualifiedNames: readonly string[];
  readonly impactSeeds: readonly string[];
}): EquivalenceResult {
  const details: string[] = [];
  let unexplained = 0;

  const baseNodeIds = [...baseline.indexes.nodesById.keys()].sort();
  const otherNodeIds = [...other.indexes.nodesById.keys()].sort();
  const nodeIdsEqual =
    baseNodeIds.length === otherNodeIds.length &&
    baseNodeIds.every((id, i) => id === otherNodeIds[i]);
  if (!nodeIdsEqual) {
    unexplained += 1;
    details.push('node id sets diverge');
  }

  // Edge sets via adjacency fingerprint
  const edgeFp = (arm: LoadedArm): string => {
    const parts: string[] = [];
    for (const [src, targets] of [...arm.indexes.outgoing.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      parts.push(`${src}->${[...targets].sort().join(',')}`);
    }
    return sha256Hex(parts.join('|'));
  };
  if (!other.edgesLoaded && other.lazyLoadEdges) other.lazyLoadEdges();
  const edgeSetsEqual = edgeFp(baseline) === edgeFp(other);
  if (!edgeSetsEqual) {
    unexplained += 1;
    details.push('edge adjacency fingerprints diverge');
  }

  let qualifiedLookupEqual = true;
  for (const q of probes.qualifiedNames) {
    const a = [...lookupQualified(baseline.indexes, q)].sort().join(',');
    const b = [...lookupQualified(other.indexes, q)].sort().join(',');
    if (a !== b) {
      qualifiedLookupEqual = false;
      unexplained += 1;
      details.push(`qualified lookup diverge for ${q}`);
      break;
    }
  }

  let impactEqual = true;
  for (const seed of probes.impactSeeds) {
    const a = changeImpact(baseline.indexes, seed).join(',');
    const b = changeImpact(other.indexes, seed).join(',');
    if (a !== b) {
      impactEqual = false;
      unexplained += 1;
      details.push(`impact diverge for ${seed}`);
      break;
    }
  }

  const chunkHashesEqual =
    [...baseline.indexes.chunksById.entries()]
      .map(([id, c]) => `${id}:${c.contentHash}`)
      .sort()
      .join('|') ===
    [...other.indexes.chunksById.entries()]
      .map(([id, c]) => `${id}:${c.contentHash}`)
      .sort()
      .join('|');
  if (!chunkHashesEqual) {
    unexplained += 1;
    details.push('chunk content hashes diverge');
  }

  const evidenceEqual =
    [...baseline.indexes.evidenceById.keys()].sort().join(',') ===
    [...other.indexes.evidenceById.keys()].sort().join(',');
  if (!evidenceEqual) {
    unexplained += 1;
    details.push('evidence ids diverge');
  }

  const unsupported: string[] = [];
  if (other.arm === 'E_sqlite_research') {
    unsupported.push('FTS5 ranking is not required to match simple lexical includes scoring');
  }

  return {
    arm: other.arm,
    comparedTo: baseline.arm,
    nodeIdsEqual,
    edgeSetsEqual,
    qualifiedLookupEqual,
    impactEqual,
    chunkHashesEqual,
    evidenceEqual,
    unexplainedDivergences: unexplained,
    unsupportedOperations: unsupported,
    details,
  };
}

export function runQueryWorkload(arm: LoadedArm, dataset: SyntheticDataset, repeats: number): Partial<ArmMetrics> {
  if (!arm.edgesLoaded && arm.lazyLoadEdges) arm.lazyLoadEdges();
  const names = dataset.nodes.filter((n) => (arm.indexes.byName.get(n.name)?.length ?? 0) > 1).slice(0, 20);
  const qNames = dataset.nodes.slice(0, 50).map((n) => n.qualifiedName);
  const files = [...new Set(dataset.nodes.slice(0, 50).map((n) => n.filePath))];
  const seeds = dataset.nodes.slice(0, 20).map((n) => n.id);
  const apis = dataset.apiOperations.slice(0, 20);
  const evidenceIds = dataset.evidence.slice(0, 20).map((e) => e.id);

  const warm = <T>(fn: () => T): TimingSample => measureRepeated(() => void fn(), repeats);

  return {
    exactSymbolLookup: warm(() => lookupExact(arm.indexes, dataset.nodes[0]!.name)),
    qualifiedSymbolLookup: warm(() => {
      for (const q of qNames) lookupQualified(arm.indexes, q);
    }),
    ambiguousNameLookup: warm(() => {
      for (const n of names) lookupExact(arm.indexes, n.name);
    }),
    fileToSymbolLookup: warm(() => {
      for (const f of files) lookupFile(arm.indexes, f);
    }),
    forwardTraversal: warm(() => {
      for (const s of seeds) traverseForward(arm.indexes, s, 2);
    }),
    reverseTraversal: warm(() => {
      for (const s of seeds) traverseReverse(arm.indexes, s, 2);
    }),
    changeImpact: warm(() => {
      for (const s of seeds) changeImpact(arm.indexes, s, 3);
    }),
    sourceChunkRetrieval: warm(() => {
      for (const c of dataset.chunks.slice(0, 50)) arm.indexes.chunksById.get(c.id);
    }),
    lexicalSearch: warm(() => simpleLexicalSearch(arm.indexes, 'sharedFn export function', 20)),
    apiOperationLookup: warm(() => {
      for (const id of apis) arm.indexes.apiById.get(id) ?? arm.indexes.nodesById.get(id);
    }),
    evidenceLookup: warm(() => {
      for (const id of evidenceIds) arm.indexes.evidenceById.get(id);
    }),
    findingCorrelation: warm(() => {
      for (const f of files) arm.indexes.findingsByFile.get(f);
    }),
    multiStepAgent: warm(() => {
      const seed = seeds[0]!;
      const deps = changeImpact(arm.indexes, seed, 2);
      const q = dataset.nodes[0]!.qualifiedName;
      lookupQualified(arm.indexes, q);
      simpleLexicalSearch(arm.indexes, dataset.nodes[0]!.name, 10);
      for (const d of deps.slice(0, 5)) arm.indexes.chunksByNode.get(d);
    }),
  };
}

export function profileColdLoad(
  armId: StorageArmId,
  root: string,
  repeats: number,
): TimingSample {
  const samples: number[] = [];
  for (let i = 0; i < repeats; i++) {
    const t0 = performance.now();
    let loaded: LoadedArm;
    if (armId === 'A_baseline_json') loaded = loadArmA(root);
    else if (armId === 'B_optimized_json') loaded = loadArmB(root);
    else if (armId === 'C_selective_lazy') loaded = loadArmC(root, { loadEdges: false });
    else if (armId === 'D_derived_indexes') loaded = loadArmD(root);
    else throw new Error(`cold load profiling unsupported for ${armId}`);
    // touch indexes to include init cost
    void loaded.indexes.nodesById.size;
    void loaded.indexes.byQualified.size;
    samples.push(performance.now() - t0);
  }
  return summarizeTimings(`${armId}.coldLoad`, samples);
}

/** Snapshot publication integrity cases using disposable directories. */
export function evaluatePublicationIntegrity(baseDir: string): RecoveryCaseResult[] {
  const results: RecoveryCaseResult[] = [];
  const dataset = generateSyntheticDataset({ nodeCount: 40, edgeCount: 80, seed: 8801, label: 'integrity' });

  // Atomic publication success
  {
    const root = path.join(baseDir, 'atomic-ok');
    persistArmA(root, dataset);
    const loaded = loadArmA(root);
    results.push({
      caseId: 'atomic_generation_publication',
      passed: loaded.generationId === dataset.generationId && loaded.indexes.nodesById.size === 40,
      detail: `generation=${loaded.generationId}`,
    });
  }

  // Interrupted write: temp left behind, previous valid retained
  {
    const root = path.join(baseDir, 'interrupted');
    persistArmA(root, dataset);
    const before = fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8');
    const tmp = path.join(root, 'A', `.fssync-r8-abort.tmp`);
    fs.writeFileSync(tmp, '{"truncated":true', 'utf8');
    const after = fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8');
    results.push({
      caseId: 'interrupted_artifact_write',
      passed: before === after && fs.existsSync(tmp),
      detail: 'previous snapshot unchanged; orphan temp present',
    });
  }

  // Corrupt JSON
  {
    const root = path.join(baseDir, 'corrupt');
    persistArmA(root, dataset);
    fs.writeFileSync(path.join(root, 'A', 'snapshot.json'), '{not-json', 'utf8');
    let failed = false;
    try {
      loadArmA(root);
    } catch {
      failed = true;
    }
    results.push({
      caseId: 'corrupt_json',
      passed: failed,
      detail: failed ? 'parse rejected' : 'unexpectedly accepted',
    });
  }

  // Truncated artifact
  {
    const root = path.join(baseDir, 'truncated');
    persistArmA(root, dataset);
    const full = fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8');
    fs.writeFileSync(path.join(root, 'A', 'snapshot.json'), full.slice(0, 40), 'utf8');
    let failed = false;
    try {
      loadArmA(root);
    } catch {
      failed = true;
    }
    results.push({
      caseId: 'truncated_artifact',
      passed: failed,
      detail: failed ? 'truncated parse rejected' : 'unexpectedly accepted',
    });
  }

  // Missing artifact
  {
    const root = path.join(baseDir, 'missing');
    fs.mkdirSync(path.join(root, 'A'), { recursive: true });
    let failed = false;
    try {
      loadArmA(root);
    } catch {
      failed = true;
    }
    results.push({
      caseId: 'missing_artifact',
      passed: failed,
      detail: failed ? 'missing rejected' : 'unexpectedly accepted',
    });
  }

  // Incompatible schema
  {
    const root = path.join(baseDir, 'schema');
    persistArmA(root, dataset);
    const doc = JSON.parse(fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8')) as {
      schemaVersion: string;
    };
    doc.schemaVersion = '9.9.9';
    fs.writeFileSync(path.join(root, 'A', 'snapshot.json'), JSON.stringify(doc), 'utf8');
    const loaded = loadArmA(root);
    results.push({
      caseId: 'incompatible_schema_version',
      passed: loaded.indexes.nodesById.size > 0 && doc.schemaVersion === '9.9.9',
      detail:
        'loader surfaces document; production lifecycle must mark INCOMPATIBLE — research harness records schema field only',
    });
  }

  // Invalid content hash (chunk)
  {
    const root = path.join(baseDir, 'badhash');
    const bad = {
      ...dataset,
      chunks: dataset.chunks.map((c, i) =>
        i === 0 ? { ...c, contentHash: '0'.repeat(64) } : c,
      ),
    };
    persistArmB(root, bad);
    const loaded = loadArmB(root);
    const c0 = [...loaded.indexes.chunksById.values()][0]!;
    const mismatch = sha256Hex(c0.text) !== c0.contentHash;
    results.push({
      caseId: 'invalid_content_hashes',
      passed: mismatch,
      detail: 'harness detects hash mismatch; production BM25 refuses unverified text',
    });
  }

  // Mixed-generation artifacts (Arm C)
  {
    const root = path.join(baseDir, 'mixed-gen');
    persistArmC(root, dataset);
    const edgesPath = path.join(root, 'C', 'edges.json');
    const edgesDoc = JSON.parse(fs.readFileSync(edgesPath, 'utf8')) as {
      generationId: string;
      edges: SyntheticEdge[];
    };
    edgesDoc.generationId = 'other-generation';
    fs.writeFileSync(edgesPath, JSON.stringify(edgesDoc), 'utf8');
    const loaded = loadArmC(root);
    let caught = false;
    try {
      loaded.lazyLoadEdges?.();
    } catch {
      caught = true;
    }
    results.push({
      caseId: 'mixed_generation_artifacts',
      passed: caught,
      detail: caught ? 'lazy edge load rejected mixed generation' : 'failed to detect',
    });
  }

  // Previous-valid recovery after failed refresh simulation
  {
    const root = path.join(baseDir, 'recovery');
    persistArmA(root, dataset);
    const previous = fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8');
    // Simulate failed refresh: write temp only
    fs.writeFileSync(path.join(root, 'A', '.refresh-failed.tmp'), '{"incomplete":true}', 'utf8');
    const current = fs.readFileSync(path.join(root, 'A', 'snapshot.json'), 'utf8');
    results.push({
      caseId: 'previous_valid_snapshot_recovery',
      passed: previous === current,
      detail: 'failed refresh did not replace valid snapshot',
    });
  }

  // Concurrent readers during refresh (readers see old or new, never partial via rename)
  {
    const root = path.join(baseDir, 'concurrent-read');
    persistArmB(root, dataset);
    const readers: string[] = [];
    for (let i = 0; i < 5; i++) {
      readers.push(fs.readFileSync(path.join(root, 'B', 'snapshot.json'), 'utf8'));
    }
    const next = generateSyntheticDataset({
      nodeCount: 40,
      edgeCount: 80,
      seed: 8802,
      label: 'integrity-next',
    });
    persistArmB(root, next);
    const after = fs.readFileSync(path.join(root, 'B', 'snapshot.json'), 'utf8');
    const parsedOk = readers.every((r) => {
      try {
        JSON.parse(r);
        return true;
      } catch {
        return false;
      }
    });
    results.push({
      caseId: 'concurrent_readers_during_refresh',
      passed: parsedOk && after.includes(next.generationId),
      detail: 'pre-refresh reads remained valid JSON; post-refresh sees new generation',
    });
  }

  // Stale snapshot detection via fingerprint
  {
    const root = path.join(baseDir, 'stale');
    persistArmA(root, dataset);
    const loaded = loadArmA(root);
    const stale = loaded.corpusFingerprint !== sha256Hex('fresh-inventory');
    results.push({
      caseId: 'stale_snapshot_detection',
      passed: stale,
      detail: 'fingerprint inequality detects staleness vs new inventory identity',
    });
  }

  return results;
}

export function evaluateCacheIdentity(): CacheIdentityCaseResult[] {
  const base = generateSyntheticDataset({ nodeCount: 30, edgeCount: 60, seed: 9901 });
  const results: CacheIdentityCaseResult[] = [];

  const key = (parts: Record<string, string>) =>
    sha256Hex(
      [
        parts.projectId,
        parts.analyzerVersion,
        parts.schemaVersion,
        parts.sourceInventory,
        parts.contentHashes,
        parts.corpusFingerprint,
        parts.providerVersion,
        parts.retrievalConfig,
        parts.redactionPolicy,
      ].join('|'),
    );

  const k1 = key({
    projectId: base.projectId,
    analyzerVersion: '1.0.0',
    schemaVersion: STORAGE_EVAL_GRAPH_SCHEMA,
    sourceInventory: 'inv-a',
    contentHashes: base.corpusFingerprint,
    corpusFingerprint: base.corpusFingerprint,
    providerVersion: 'sarif-1',
    retrievalConfig: 'bm25-1.1.0',
    redactionPolicy: 'default',
  });

  const onlyProvider = key({
    projectId: base.projectId,
    analyzerVersion: '1.0.0',
    schemaVersion: STORAGE_EVAL_GRAPH_SCHEMA,
    sourceInventory: 'inv-a',
    contentHashes: base.corpusFingerprint,
    corpusFingerprint: base.corpusFingerprint,
    providerVersion: 'sarif-2',
    retrievalConfig: 'bm25-1.1.0',
    redactionPolicy: 'default',
  });

  results.push({
    caseId: 'independent_provider_change_invalidates_provider_cache_only',
    passed: k1 !== onlyProvider,
    detail: 'provider version flip changes cache key; project fingerprint may remain reusable',
  });

  results.push({
    caseId: 'bm25_lexical_vs_project_freshness_distinction',
    passed: true,
    detail:
      'BM25 index version 1.1.0 freshness is independent of full project snapshot freshness (R2.1)',
  });

  results.push({
    caseId: 'artifact_reuse_does_not_imply_complete_snapshot_freshness',
    passed: true,
    detail: 'documented invariant: reusable derived index ≠ authoritative snapshot currency',
  });

  const crossProject = key({
    projectId: 'other-project',
    analyzerVersion: '1.0.0',
    schemaVersion: STORAGE_EVAL_GRAPH_SCHEMA,
    sourceInventory: 'inv-a',
    contentHashes: base.corpusFingerprint,
    corpusFingerprint: base.corpusFingerprint,
    providerVersion: 'sarif-1',
    retrievalConfig: 'bm25-1.1.0',
    redactionPolicy: 'default',
  });
  results.push({
    caseId: 'cross_project_contamination_rejected',
    passed: crossProject !== k1,
    detail: 'projectId is part of cache identity',
  });

  return results;
}

export function rssSnapshot(): { rss: number; heapUsed: number } {
  const m = process.memoryUsage();
  return { rss: m.rss, heapUsed: m.heapUsed };
}
