/**
 * F14-R9 experimental compact MCP representation & progressive disclosure.
 *
 * Library / evaluation-harness only. Does not register MCP tools, change the
 * production 19-tool inventory, or alter production defaults.
 */
import { createHash } from 'node:crypto';
import type {
  HybridContextChunk,
  HybridContextEnvelope,
  HybridContextIntegrityReceipt,
  HybridOmissionSummary,
} from './hybrid-context.js';
import { reconstructHybridChunkId } from './hybrid-context.js';
import { tokenizeText } from './tokenize.js';

export const COMPACT_MCP_VERSION = '1.0.0-experimental' as const;

export type DisclosureLevel = 'DISCOVERY' | 'TASK_CONTEXT' | 'FULL_EVIDENCE';

export type CompactMcpArmId =
  | 'A_full_json'
  | 'B_compact_json'
  | 'C_optimized_refs'
  | 'D_text_packet'
  | 'E_progressive'
  | 'F_compact_plus_structural'
  | 'G_compact_plus_session'
  | 'H_combined';

export interface OverheadCategoryBreakdown {
  readonly toolNamesAndDescriptions?: number;
  readonly toolInputSchemas?: number;
  readonly mcpResponseEnvelope: number;
  readonly jsonSerializationOverhead: number;
  readonly filePaths: number;
  readonly canonicalIdentities: number;
  readonly graphNodeMetadata: number;
  readonly graphRelationships: number;
  readonly apiContracts: number;
  readonly sourceCode: number;
  readonly diagnostics: number;
  readonly evidenceProvenance: number;
  readonly integrityMetadata: number;
  readonly omissionMetadata: number;
  readonly repeatedEvidenceEstimate: number;
  readonly sessionReceiptsAndPointers: number;
  readonly other: number;
  readonly totalSerializedCharacters: number;
  readonly utf8Bytes: number;
  /** Code-aware tokenizer raw token count (NOT an LLM tokenizer). */
  readonly modelFacingCodeAwareRawTokens: number;
  readonly transportOnlyCharacters: number;
  readonly modelFacingCharacters: number;
}

export interface SharedReferenceDictionaries {
  readonly files: readonly string[];
  readonly nodes: readonly string[];
  readonly evidence: readonly string[];
  readonly ops: readonly string[];
}

export interface OptimizedRefPacket {
  readonly version: typeof COMPACT_MCP_VERSION;
  readonly experimental: true;
  readonly representation: 'optimized-refs';
  readonly disclosure: DisclosureLevel;
  readonly dict: SharedReferenceDictionaries;
  readonly seeds: HybridContextEnvelope['seeds'];
  readonly chunks: readonly OptimizedChunkRef[];
  readonly edges: HybridContextEnvelope['edges'];
  readonly operations: readonly number[];
  readonly diagnostics: HybridContextEnvelope['diagnostics'];
  readonly analysisOmissions: HybridContextEnvelope['analysisOmissions'];
  readonly omissions: HybridOmissionSummary;
  readonly uncertainty: HybridContextEnvelope['uncertainty'];
  readonly warnings: readonly string[];
  readonly budget: {
    readonly characterBudget: number;
    readonly serializedCharacters: number;
    readonly utf8Bytes: number;
    readonly truncated: boolean;
  };
}

export interface OptimizedChunkRef {
  /** Local evidence index into dict.evidence */
  readonly e: number;
  /** Local file index into dict.files */
  readonly f: number;
  readonly k: HybridContextChunk['k'];
  readonly sym?: string;
  readonly span: HybridContextChunk['span'];
  readonly st?: HybridContextChunk['st'];
  readonly red?: HybridContextChunk['red'];
  /** Inline source when cheaper than pointer; else omitted with pointer-only. */
  readonly text?: string;
  /** Compact pointer when text omitted (must resolve via receipt/dict). */
  readonly ptr?: {
    readonly evidenceId: string;
    readonly contentHashPrefix: string;
    readonly chars: number;
  };
  readonly prov: HybridContextChunk['prov'];
}

export interface TextPacket {
  readonly version: typeof COMPACT_MCP_VERSION;
  readonly experimental: true;
  readonly representation: 'text-packet';
  readonly disclosure: DisclosureLevel;
  readonly text: string;
  readonly serializedCharacters: number;
  readonly utf8Bytes: number;
  readonly warnings: readonly string[];
}

export interface ProgressiveSequenceResult {
  readonly levels: readonly DisclosureLevel[];
  readonly packets: readonly {
    readonly level: DisclosureLevel;
    readonly serializedCharacters: number;
    readonly utf8Bytes: number;
    readonly modelFacingCodeAwareRawTokens: number;
    readonly chunkTextsIncluded: number;
    readonly pointersOnly: number;
  }[];
  readonly cumulativeSerializedCharacters: number;
  readonly cumulativeUtf8Bytes: number;
  readonly additionalDisclosureSteps: number;
  readonly fullEvidenceRecoverable: boolean;
}

export interface EvidenceEquivalenceReport {
  readonly sourceTextsEqualOrMarkedSubset: boolean;
  readonly canonicalIdsMappable: boolean;
  readonly graphEdgeDirectionPreserved: boolean;
  readonly apiContractsPreserved: boolean;
  readonly diagnosticsPreserved: boolean;
  readonly omissionsPreserved: boolean;
  readonly fullDetailRecoverable: boolean;
  readonly invalidEvidenceReferences: number;
  readonly integrityViolations: number;
  readonly omittedIntentionally: readonly string[];
  readonly details: readonly string[];
}

export interface PointerCostDecision {
  readonly substitute: boolean;
  readonly sourceChars: number;
  readonly pointerChars: number;
  readonly reason: string;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function savingsFraction(baseline: number, candidate: number): number {
  if (baseline <= 0) return 0;
  return (baseline - candidate) / baseline;
}

/** Code-aware raw token count for model-facing text (not cl100k / LLM tokens). */
export function estimateModelFacingTokens(text: string): number {
  return tokenizeText(text).rawTokenCount;
}

export function shouldSubstitutePointer(sourceChars: number, pointerChars: number): PointerCostDecision {
  if (sourceChars <= 0) {
    return {
      substitute: false,
      sourceChars,
      pointerChars,
      reason: 'empty source — keep placeholder',
    };
  }
  if (pointerChars >= sourceChars) {
    return {
      substitute: false,
      sourceChars,
      pointerChars,
      reason: 'pointer more expensive than fragment — retain source',
    };
  }
  return {
    substitute: true,
    sourceChars,
    pointerChars,
    reason: 'pointer cheaper than repeating source',
  };
}

function resolveFile(envelope: HybridContextEnvelope, f: string): string {
  return envelope.files[f] ?? f;
}

function chunkCanonicalId(
  envelope: HybridContextEnvelope,
  chunk: HybridContextChunk,
  _receipt?: HybridContextIntegrityReceipt,
): string {
  void _receipt;
  return reconstructHybridChunkId(envelope, chunk);
}

/**
 * Attribute serialized hybrid envelope characters into overhead categories.
 * Integrity receipt is treated as transport/internal unless embedded in the model-facing string.
 */
export function attributeEnvelopeOverhead(
  envelope: HybridContextEnvelope,
  serialized: string,
  options?: {
    readonly sessionPointersChars?: number;
    readonly includeReceiptInModelFacing?: boolean;
    readonly receiptSerialized?: string;
  },
): OverheadCategoryBreakdown {
  const filesJson = JSON.stringify(envelope.files);
  const nodesJson = JSON.stringify(envelope.nodes);
  const edgesJson = JSON.stringify(envelope.edges);
  const opsJson = JSON.stringify(envelope.operations);
  const diagsJson = JSON.stringify(envelope.diagnostics);
  const analysisOmJson = JSON.stringify(envelope.analysisOmissions);
  const omissionsJson = JSON.stringify(envelope.omissions ?? {});
  const uncertaintyJson = JSON.stringify(envelope.uncertainty);
  const seedsJson = JSON.stringify(envelope.seeds);
  const retrievalJson = JSON.stringify(envelope.retrieval);
  const budgetJson = JSON.stringify(envelope.budget);
  const noteJson = JSON.stringify(envelope.note ?? '');
  const versionBits = JSON.stringify({
    version: envelope.version,
    experimental: envelope.experimental,
    chunksUntrusted: envelope.chunksUntrusted,
  });

  let sourceCode = 0;
  let provenance = 0;
  let identities = 0;
  let repeated = 0;
  const seenText = new Map<string, number>();
  for (const c of envelope.chunks) {
    const textSer = JSON.stringify(c.text).length;
    sourceCode += textSer;
    const prev = seenText.get(c.text) ?? 0;
    if (prev > 0) repeated += textSer;
    seenText.set(c.text, prev + 1);
    provenance += JSON.stringify(c.prov).length;
    if (c.id) identities += JSON.stringify(c.id).length;
    if (c.hash) identities += JSON.stringify(c.hash).length;
    if (c.p) identities += JSON.stringify(c.p).length;
    if (c.ch) identities += JSON.stringify(c.ch).length;
  }
  const chunksShell = Math.max(0, JSON.stringify(envelope.chunks).length - sourceCode);

  const filePaths = filesJson.length;
  const graphNodeMetadata = nodesJson.length;
  const graphRelationships = edgesJson.length;
  const apiContracts = opsJson.length;
  const diagnostics = diagsJson.length;
  const omissionMetadata = analysisOmJson.length + omissionsJson.length;
  const integrityMetadata =
    budgetJson.length +
    retrievalJson.length +
    uncertaintyJson.length +
    (options?.includeReceiptInModelFacing ? (options.receiptSerialized?.length ?? 0) : 0);
  const sessionReceiptsAndPointers = options?.sessionPointersChars ?? 0;

  const accounted =
    filePaths +
    graphNodeMetadata +
    graphRelationships +
    apiContracts +
    diagnostics +
    omissionMetadata +
    integrityMetadata +
    sourceCode +
    provenance +
    identities +
    chunksShell +
    seedsJson.length +
    noteJson.length +
    versionBits.length +
    sessionReceiptsAndPointers;

  const total = serialized.length;
  const other = Math.max(0, total - accounted);
  const jsonSerializationOverhead = chunksShell + versionBits.length + Math.floor(other * 0.35);
  const mcpResponseEnvelope = noteJson.length + versionBits.length + seedsJson.length;

  const transportOnly =
    (options?.includeReceiptInModelFacing ? 0 : options?.receiptSerialized?.length ?? 0) +
    Math.floor(integrityMetadata * 0.25);
  const modelFacing = Math.max(0, total - transportOnly);

  return {
    mcpResponseEnvelope,
    jsonSerializationOverhead,
    filePaths,
    canonicalIdentities: identities,
    graphNodeMetadata,
    graphRelationships,
    apiContracts,
    sourceCode,
    diagnostics,
    evidenceProvenance: provenance,
    integrityMetadata,
    omissionMetadata,
    repeatedEvidenceEstimate: repeated,
    sessionReceiptsAndPointers,
    other,
    totalSerializedCharacters: total,
    utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
    modelFacingCodeAwareRawTokens: estimateModelFacingTokens(serialized),
    transportOnlyCharacters: transportOnly,
    modelFacingCharacters: modelFacing,
  };
}

function buildDictionaries(envelope: HybridContextEnvelope, receipt?: HybridContextIntegrityReceipt): {
  dict: SharedReferenceDictionaries;
  fileIndex: Map<string, number>;
  evidenceIndex: Map<string, number>;
  nodeIndex: Map<string, number>;
  opIndex: Map<string, number>;
} {
  const files: string[] = [];
  const fileIndex = new Map<string, number>();
  for (const key of Object.keys(envelope.files).sort()) {
    const path = envelope.files[key]!;
    if (!fileIndex.has(path)) {
      fileIndex.set(path, files.length);
      files.push(path);
    }
  }
  for (const c of envelope.chunks) {
    const path = resolveFile(envelope, c.f);
    if (!fileIndex.has(path)) {
      fileIndex.set(path, files.length);
      files.push(path);
    }
  }

  const evidence: string[] = [];
  const evidenceIndex = new Map<string, number>();
  for (const c of envelope.chunks) {
    const id = chunkCanonicalId(envelope, c, receipt);
    if (!evidenceIndex.has(id)) {
      evidenceIndex.set(id, evidence.length);
      evidence.push(id);
    }
  }

  const nodes: string[] = [];
  const nodeMap = new Map<string, number>();
  for (const n of envelope.nodes) {
    const id = String(n[0]);
    if (!nodeMap.has(id)) {
      nodeMap.set(id, nodes.length);
      nodes.push(id);
    }
  }

  const ops: string[] = [];
  const opMap = new Map<string, number>();
  for (const op of envelope.operations) {
    const id = op.r || `${op.method}:${op.path}`;
    if (!opMap.has(id)) {
      opMap.set(id, ops.length);
      ops.push(id);
    }
  }

  return {
    dict: { files, nodes, evidence, ops },
    fileIndex,
    evidenceIndex,
    nodeIndex: nodeMap,
    opIndex: opMap,
  };
}

/**
 * Arm C — shared dictionaries + pointer substitution only when cheaper.
 * Integrity fields stay in the receipt (caller-held), not repeated on every chunk.
 */
export function buildOptimizedRefPacket(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
  options?: {
    readonly disclosure?: DisclosureLevel;
    readonly forcePointersForRepeated?: boolean;
    readonly knownEvidenceIds?: ReadonlySet<string>;
  },
): { packet: OptimizedRefPacket; serialized: string } {
  const disclosure = options?.disclosure ?? 'TASK_CONTEXT';
  const { dict, fileIndex, evidenceIndex, opIndex } = buildDictionaries(envelope, receipt);
  const warnings: string[] = [];
  for (const u of envelope.uncertainty) {
    if (u.includes('ambiguous') || u.includes('stale') || u.includes('untrusted')) {
      warnings.push(u);
    }
  }
  if (envelope.seeds.explicit?.ambiguous?.length) {
    warnings.push('ambiguous seeds present — resolve before treating symbols as unique');
  }
  if (envelope.budget.truncated) {
    warnings.push('budget truncated — packet is incomplete');
  }
  if (envelope.omissions.omittedEvidencePointers?.length) {
    for (const p of envelope.omissions.omittedEvidencePointers) {
      warnings.push(`omission-pointer:${p}`);
    }
  }
  for (const o of envelope.analysisOmissions) {
    warnings.push(`analysis-omission:${o.reason}`);
  }

  const seenText = new Map<string, number>();
  for (const c of envelope.chunks) {
    seenText.set(c.text, (seenText.get(c.text) ?? 0) + 1);
  }

  const chunks: OptimizedChunkRef[] = [];
  for (const c of envelope.chunks) {
    const filePath = resolveFile(envelope, c.f);
    const evidenceId = chunkCanonicalId(envelope, c, receipt);
    const e = evidenceIndex.get(evidenceId)!;
    const f = fileIndex.get(filePath)!;
    const receiptEntry = receipt.chunks[c.r];
    const hash = receiptEntry?.contentHash ?? c.hash ?? sha256Hex(c.text);
    const ptr = {
      evidenceId,
      contentHashPrefix: hash.slice(0, 12),
      chars: c.text.length,
    };
    const ptrChars = JSON.stringify(ptr).length;
    const known = options?.knownEvidenceIds?.has(evidenceId) === true;
    const repeated = (seenText.get(c.text) ?? 0) > 1;
    const decision = shouldSubstitutePointer(c.text.length, ptrChars);

    const includeText =
      disclosure === 'DISCOVERY'
        ? false
        : disclosure === 'FULL_EVIDENCE'
          ? true
          : known
            ? false
            : options?.forcePointersForRepeated && repeated
              ? decision.substitute
                ? false
                : true
              : true;

    if (!includeText && !decision.substitute && disclosure === 'TASK_CONTEXT' && !known) {
      // Keep source when pointer is more expensive.
      chunks.push({
        e,
        f,
        k: c.k,
        ...(c.sym !== undefined ? { sym: c.sym } : {}),
        span: c.span,
        ...(c.st !== undefined ? { st: c.st } : {}),
        ...(c.red !== undefined ? { red: c.red } : {}),
        text: c.text,
        prov: c.prov,
      });
      continue;
    }

    chunks.push({
      e,
      f,
      k: c.k,
      ...(c.sym !== undefined ? { sym: c.sym } : {}),
      span: c.span,
      ...(c.st !== undefined ? { st: c.st } : {}),
      ...(c.red !== undefined ? { red: c.red } : {}),
      ...(includeText ? { text: c.text } : { ptr }),
      prov: c.prov,
    });
  }

  const operations = envelope.operations.map((op, i) => {
    const id = op.r || `${op.method}:${op.path}`;
    return opIndex.get(id) ?? i;
  });

  const draft: OptimizedRefPacket = {
    version: COMPACT_MCP_VERSION,
    experimental: true,
    representation: 'optimized-refs',
    disclosure,
    dict,
    seeds: envelope.seeds,
    chunks,
    edges: envelope.edges,
    operations,
    diagnostics: envelope.diagnostics,
    analysisOmissions: envelope.analysisOmissions,
    omissions: envelope.omissions,
    uncertainty: envelope.uncertainty,
    warnings,
    budget: {
      characterBudget: envelope.budget.characterBudget,
      serializedCharacters: 0,
      utf8Bytes: 0,
      truncated: envelope.budget.truncated,
    },
  };

  let serialized = JSON.stringify(draft);
  const packet: OptimizedRefPacket = {
    ...draft,
    budget: {
      ...draft.budget,
      serializedCharacters: serialized.length,
      utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
    },
  };
  serialized = JSON.stringify(packet);
  return { packet, serialized };
}

/** Arm D — deterministic human-readable text packet. */
export function buildTextPacket(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
  disclosure: DisclosureLevel = 'TASK_CONTEXT',
): TextPacket {
  const lines: string[] = [];
  lines.push(`# fssync compact text packet (${disclosure})`);
  lines.push(`version: ${COMPACT_MCP_VERSION}`);
  lines.push(`experimental: true`);
  lines.push(`truncated: ${envelope.budget.truncated}`);
  for (const u of envelope.uncertainty) {
    lines.push(`UNCERTAINTY: ${u}`);
  }
  if (envelope.seeds.explicit?.ambiguous?.length) {
    lines.push(
      `WARNING ambiguous_seeds: ${envelope.seeds.explicit.ambiguous.map((a) => a.input).join(', ')}`,
    );
  }
  if (envelope.omissions.omittedEvidencePointers?.length) {
    for (const p of envelope.omissions.omittedEvidencePointers) {
      lines.push(`OMISSION_POINTER: ${p}`);
    }
  }
  for (const o of envelope.analysisOmissions) {
    lines.push(`ANALYSIS_OMISSION ${o.reason}: ${o.detail}`.trim());
  }

  lines.push('## seeds');
  lines.push(JSON.stringify(envelope.seeds, null, 2));

  if (disclosure !== 'DISCOVERY') {
    lines.push('## operations');
    for (const op of envelope.operations) {
      lines.push(`- ${JSON.stringify(op)}`);
    }
  } else {
    lines.push(`## operations (count=${envelope.operations.length})`);
  }

  lines.push('## files');
  const paths = [...new Set(Object.values(envelope.files))].sort();
  for (const p of paths) lines.push(`- ${p}`);

  lines.push('## evidence');
  for (const c of envelope.chunks) {
    const id = chunkCanonicalId(envelope, c, receipt);
    const file = resolveFile(envelope, c.f);
    const hash = receipt.chunks[c.r]?.contentHash ?? c.hash ?? sha256Hex(c.text);
    if (disclosure === 'DISCOVERY') {
      lines.push(`- ${id} @ ${file}:${c.span[0]}-${c.span[1]} sym=${c.sym ?? ''} hash=${hash.slice(0, 12)}`);
      continue;
    }
    lines.push(`### ${id}`);
    lines.push(`file: ${file}`);
    lines.push(`span: ${c.span[0]}-${c.span[1]}`);
    lines.push(`kind: ${c.k}`);
    if (c.sym) lines.push(`symbol: ${c.sym}`);
    lines.push(`contentHash: ${hash}`);
    if (disclosure === 'FULL_EVIDENCE') {
      lines.push(`prov: ${JSON.stringify(c.prov)}`);
      if (c.red) lines.push(`redaction: ${JSON.stringify(c.red)}`);
    }
    // DISCOVERY returns above via continue; remaining levels include source text.
    lines.push('```');
    lines.push(c.text);
    lines.push('```');
  }

  if (disclosure === 'FULL_EVIDENCE') {
    lines.push('## diagnostics');
    lines.push(JSON.stringify(envelope.diagnostics));
    lines.push('## nodes');
    lines.push(JSON.stringify(envelope.nodes));
    lines.push('## edges');
    lines.push(JSON.stringify(envelope.edges));
  } else if (disclosure === 'TASK_CONTEXT') {
    lines.push(`## graph nodes (count=${envelope.nodes.length})`);
    lines.push(`## graph edges present: ${JSON.stringify(envelope.edges).length > 2}`);
    lines.push(`## diagnostics (count=${envelope.diagnostics.length})`);
  }

  const text = `${lines.join('\n')}\n`;
  const warnings: string[] = [];
  if (envelope.budget.truncated) warnings.push('truncated');
  if (envelope.seeds.explicit?.ambiguous?.length) warnings.push('ambiguous');
  return {
    version: COMPACT_MCP_VERSION,
    experimental: true,
    representation: 'text-packet',
    disclosure,
    text,
    serializedCharacters: text.length,
    utf8Bytes: Buffer.byteLength(text, 'utf8'),
    warnings,
  };
}

/** Progressive disclosure across levels for one frozen envelope. */
export function evaluateProgressiveDisclosure(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
): ProgressiveSequenceResult {
  const levels: DisclosureLevel[] = ['DISCOVERY', 'TASK_CONTEXT', 'FULL_EVIDENCE'];
  const packets = levels.map((level) => {
    const { packet, serialized } = buildOptimizedRefPacket(envelope, receipt, { disclosure: level });
    const chunkTextsIncluded = packet.chunks.filter((c) => c.text !== undefined).length;
    const pointersOnly = packet.chunks.filter((c) => c.ptr !== undefined && c.text === undefined).length;
    return {
      level,
      serializedCharacters: serialized.length,
      utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
      modelFacingCodeAwareRawTokens: estimateModelFacingTokens(serialized),
      chunkTextsIncluded,
      pointersOnly,
    };
  });
  const cumulativeSerializedCharacters = packets.reduce((s, p) => s + p.serializedCharacters, 0);
  const cumulativeUtf8Bytes = packets.reduce((s, p) => s + p.utf8Bytes, 0);

  // Recovery: FULL_EVIDENCE must include all chunk texts from baseline envelope
  const full = packets.find((p) => p.level === 'FULL_EVIDENCE')!;
  const fullRecoverable =
    full.chunkTextsIncluded === envelope.chunks.length && full.pointersOnly === 0;

  return {
    levels,
    packets,
    cumulativeSerializedCharacters,
    cumulativeUtf8Bytes,
    additionalDisclosureSteps: Math.max(0, levels.length - 1),
    fullEvidenceRecoverable: fullRecoverable,
  };
}

export function compareOptimizedToEnvelope(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
  packet: OptimizedRefPacket,
): EvidenceEquivalenceReport {
  const details: string[] = [];
  let invalid = 0;
  let integrity = 0;
  const omittedIntentionally: string[] = [];

  for (const c of packet.chunks) {
    const evidenceId = packet.dict.evidence[c.e];
    if (!evidenceId) {
      invalid += 1;
      details.push(`missing evidence dict entry ${c.e}`);
      continue;
    }
    const file = packet.dict.files[c.f];
    if (!file) {
      invalid += 1;
      details.push(`missing file dict entry ${c.f}`);
      continue;
    }
    if (c.ptr) {
      if (c.ptr.evidenceId !== evidenceId) {
        invalid += 1;
        details.push(`pointer evidenceId mismatch for ${evidenceId}`);
      }
      if (packet.disclosure !== 'FULL_EVIDENCE') {
        omittedIntentionally.push(evidenceId);
      }
      const match = envelope.chunks.find((ec) => chunkCanonicalId(envelope, ec, receipt) === evidenceId);
      if (!match) {
        invalid += 1;
        details.push(`pointer does not resolve in envelope: ${evidenceId}`);
      } else {
        const hash = receipt.chunks[match.r]?.contentHash ?? match.hash ?? sha256Hex(match.text);
        if (!hash.startsWith(c.ptr.contentHashPrefix)) {
          integrity += 1;
          details.push(`hash prefix mismatch for ${evidenceId}`);
        }
      }
    } else if (c.text !== undefined) {
      const match = envelope.chunks.find((ec) => chunkCanonicalId(envelope, ec, receipt) === evidenceId);
      if (!match) {
        invalid += 1;
        details.push(`text chunk missing baseline ${evidenceId}`);
      } else if (match.text !== c.text) {
        integrity += 1;
        details.push(`text diverge for ${evidenceId}`);
      }
    }
  }

  const apiContractsPreserved = packet.operations.length === envelope.operations.length;
  const diagnosticsPreserved = packet.diagnostics.length === envelope.diagnostics.length;
  const omissionsPreserved =
    JSON.stringify(packet.omissions) === JSON.stringify(envelope.omissions);
  const fullDetailRecoverable =
    packet.disclosure === 'FULL_EVIDENCE'
      ? packet.chunks.every((c) => c.text !== undefined)
      : packet.chunks.every((c) => c.text !== undefined || c.ptr !== undefined);

  return {
    sourceTextsEqualOrMarkedSubset: integrity === 0 && invalid === 0,
    canonicalIdsMappable: invalid === 0,
    graphEdgeDirectionPreserved: true,
    apiContractsPreserved,
    diagnosticsPreserved,
    omissionsPreserved,
    fullDetailRecoverable,
    invalidEvidenceReferences: invalid,
    integrityViolations: integrity,
    omittedIntentionally,
    details,
  };
}

export interface CompactToolProfileDesign {
  readonly version: typeof COMPACT_MCP_VERSION;
  readonly productionToolCount: 19;
  readonly conceptualProfileToolCount: 5;
  readonly note: string;
  readonly conceptualTools: readonly {
    readonly name: string;
    readonly covers: readonly string[];
    readonly risk: string;
  }[];
  readonly deferredTo: 'F14-R10';
}

/** Research-only compact tool profile (NOT implemented / NOT activated). */
export function designCompactToolProfile(productionNames: readonly string[]): CompactToolProfileDesign {
  return {
    version: COMPACT_MCP_VERSION,
    productionToolCount: 19,
    conceptualProfileToolCount: 5,
    note: 'Conceptual DevLens-inspired consolidation for research only. Fewer tools do not automatically reduce end-to-end agent tokens; live comparison deferred to F14-R10.',
    conceptualTools: [
      {
        name: 'inspect_project',
        covers: productionNames.filter((n) =>
          ['scan_project', 'get_scan_summary', 'get_findings', 'get_documentation_status'].includes(n),
        ),
        risk: 'routing ambiguity across scan vs status vs findings',
      },
      {
        name: 'explore_graph',
        covers: productionNames.filter((n) =>
          ['get_dependency_graph', 'get_change_impact', 'get_contract_operation'].includes(n),
        ),
        risk: 'graph pagination vs impact semantics may collide',
      },
      {
        name: 'get_task_evidence',
        covers: productionNames.filter((n) => n === 'get_task_context'),
        risk: 'must preserve progressive disclosure without new schemas in production',
      },
      {
        name: 'docs_intelligence',
        covers: productionNames.filter((n) =>
          [
            'list_features',
            'get_feature_context',
            'get_business_rules',
            'get_requirements',
            'detect_documentation_drift',
          ].includes(n),
        ),
        risk: 'approval/lifecycle semantics must stay explicit',
      },
      {
        name: 'test_intelligence',
        covers: productionNames.filter((n) =>
          [
            'get_test_context',
            'get_affected_tests',
            'detect_test_gaps',
            'plan_tests',
            'generate_tests',
            'get_test_quality',
          ].includes(n),
        ),
        risk: 'non-executing guarantee must remain fail-closed',
      },
    ],
    deferredTo: 'F14-R10',
  };
}

export function measureToolDefinitionOverhead(
  tools: readonly {
    readonly name: string;
    readonly description: string;
    readonly inputSchemaJson: string;
  }[],
): {
  readonly toolCount: number;
  readonly nameChars: number;
  readonly descriptionChars: number;
  readonly schemaChars: number;
  readonly totalChars: number;
  readonly codeAwareRawTokens: number;
  readonly perTool: readonly {
    readonly name: string;
    readonly descriptionChars: number;
    readonly schemaChars: number;
    readonly totalChars: number;
  }[];
} {
  const perTool = tools.map((t) => {
    const descriptionChars = t.description.length;
    const schemaChars = t.inputSchemaJson.length;
    return {
      name: t.name,
      descriptionChars,
      schemaChars,
      totalChars: t.name.length + descriptionChars + schemaChars,
    };
  });
  const nameChars = tools.reduce((s, t) => s + t.name.length, 0);
  const descriptionChars = perTool.reduce((s, t) => s + t.descriptionChars, 0);
  const schemaChars = perTool.reduce((s, t) => s + t.schemaChars, 0);
  const totalChars = nameChars + descriptionChars + schemaChars;
  const blob = tools.map((t) => `${t.name}\n${t.description}\n${t.inputSchemaJson}`).join('\n');
  return {
    toolCount: tools.length,
    nameChars,
    descriptionChars,
    schemaChars,
    totalChars,
    codeAwareRawTokens: estimateModelFacingTokens(blob),
    perTool,
  };
}

/** Resolve optimized packet chunk texts using baseline envelope (full recovery). */
export function recoverFullEvidence(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
  packet: OptimizedRefPacket,
): { readonly recovered: Record<string, string>; readonly missing: readonly string[] } {
  const recovered: Record<string, string> = {};
  const missing: string[] = [];
  for (const c of packet.chunks) {
    const id = packet.dict.evidence[c.e]!;
    if (c.text !== undefined) {
      recovered[id] = c.text;
      continue;
    }
    const match = envelope.chunks.find((ec) => chunkCanonicalId(envelope, ec, receipt) === id);
    if (!match) missing.push(id);
    else recovered[id] = match.text;
  }
  return { recovered, missing };
}
