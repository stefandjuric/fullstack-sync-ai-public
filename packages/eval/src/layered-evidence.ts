import type { ProjectGraphSnapshot, SymbolSpan } from '@fssync/core';
import type {
  CanonicalUnitId,
  EvalTask,
  LabeledUnit,
  LayeredEvidenceMetrics,
  RetentionCount,
  ReturnedSourceSnippet,
  StrategyResult,
} from './types.js';
import { nodeToUnitId, symbolUnit, unitKindOf } from './units.js';

export type { LayeredEvidenceMetrics, RetentionCount };

export interface EvaluateLayeredEvidenceOptions {
  readonly task: EvalTask;
  readonly result: StrategyResult;
  readonly snapshot: ProjectGraphSnapshot;
  readonly snapshotUnits: ReadonlySet<CanonicalUnitId>;
}

function retentionFrom(
  expectedUnitIds: readonly CanonicalUnitId[],
  retainedSet: ReadonlySet<CanonicalUnitId>,
): RetentionCount {
  const retainedUnitIds = expectedUnitIds.filter((id) => retainedSet.has(id)).sort(compareIds);
  const missingUnitIds = expectedUnitIds.filter((id) => !retainedSet.has(id)).sort(compareIds);
  return {
    retained: retainedUnitIds.length,
    expected: expectedUnitIds.length,
    retainedUnitIds,
    missingUnitIds,
  };
}

function compareIds(a: string, b: string): number {
  return a.localeCompare(b);
}

function classifySymbolLayer(unitId: CanonicalUnitId): 'frontend' | 'backend' | 'other' {
  if (!unitId.startsWith('symbol:')) return 'other';
  if (unitId.includes('apps/web/') || unitId.includes('/web/src/')) return 'frontend';
  if (
    unitId.includes('apps/api/') ||
    unitId.endsWith('.cs#') ||
    unitId.includes('.cs#') ||
    /symbol:[^#]+\.cs#/.test(unitId)
  ) {
    return 'backend';
  }
  if (unitId.includes('.tsx#') || unitId.includes('.ts#')) return 'frontend';
  return 'other';
}

function isTestUnit(unit: LabeledUnit): boolean {
  if (unit.kind === 'file') {
    return /\.(test|spec)\.[tj]sx?$|Tests?\.cs$/i.test(unit.unitId.replace(/^file:/, ''));
  }
  return false;
}

function spansOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

function buildUnitSpanIndex(
  snapshot: ProjectGraphSnapshot,
): Map<CanonicalUnitId, SymbolSpan> {
  const byNodeId = new Map<string, SymbolSpan>();
  for (const span of snapshot.symbolSpans ?? []) {
    byNodeId.set(span.nodeId, span);
  }

  const byUnit = new Map<CanonicalUnitId, SymbolSpan>();
  for (const node of snapshot.nodes) {
    const mapped = nodeToUnitId(node);
    if (mapped.kind !== 'symbol') continue;
    const span = byNodeId.get(node.id);
    if (span) {
      byUnit.set(mapped.unitId, span);
      continue;
    }
    // Fallback: synthesize a single-line span from node location when symbolSpans omit the node.
    if (node.filePath && node.location) {
      byUnit.set(mapped.unitId, {
        nodeId: node.id,
        file: node.filePath,
        line: node.location.line,
        column: node.location.column,
        endLine: node.location.line,
        endColumn: node.location.column,
      });
    } else if (node.filePath) {
      // Last resort: file-level presence only; treat line 1 as a weak anchor.
      byUnit.set(mapped.unitId, {
        nodeId: node.id,
        file: node.filePath,
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 1,
      });
    }
  }
  return byUnit;
}

function parseSymbolUnit(
  unitId: CanonicalUnitId,
): { file: string; name: string } | null {
  if (!unitId.startsWith('symbol:')) return null;
  const body = unitId.slice('symbol:'.length);
  const hash = body.lastIndexOf('#');
  if (hash <= 0) return null;
  return { file: body.slice(0, hash), name: body.slice(hash + 1) };
}

/**
 * A source fragment hit requires overlapping snippet lines with the symbol span
 * AND the snippet text must contain the symbol's simple name (not just file presence).
 */
function sourceFragmentHits(
  unitId: CanonicalUnitId,
  span: SymbolSpan | undefined,
  snippets: readonly ReturnedSourceSnippet[],
): { anyOverlap: boolean; complete: boolean } {
  const parsed = parseSymbolUnit(unitId);
  if (!parsed) return { anyOverlap: false, complete: false };

  const file = span?.file ?? parsed.file;
  const start = span?.line ?? 1;
  const end = span?.endLine ?? start;
  const simpleName = parsed.name.includes('.')
    ? parsed.name.slice(parsed.name.lastIndexOf('.') + 1)
    : parsed.name;

  const covering: ReturnedSourceSnippet[] = [];
  for (const snip of snippets) {
    if (snip.file !== file) continue;
    if (!spansOverlap(snip.startLine, snip.endLine, start, end)) continue;
    if (!snip.code.includes(simpleName) && !snip.code.includes(parsed.name)) continue;
    covering.push(snip);
  }

  if (covering.length === 0) return { anyOverlap: false, complete: false };

  const covered = new Set<number>();
  for (const snip of covering) {
    const from = Math.max(snip.startLine, start);
    const to = Math.min(snip.endLine, end);
    for (let line = from; line <= to; line += 1) covered.add(line);
  }
  const totalLines = Math.max(1, end - start + 1);
  const complete = covered.size >= totalLines;
  return { anyOverlap: true, complete };
}

/**
 * Evaluate metadata retention separately from source-implementation retention.
 */
export function evaluateLayeredEvidence(
  options: EvaluateLayeredEvidenceOptions,
): LayeredEvidenceMetrics {
  const { task, result, snapshot, snapshotUnits } = options;
  const rankedSet = new Set(result.rankedItems.map((item) => item.unitId));
  const opSet = new Set(result.returnedOperationUnits);
  const snippets = result.snippetTelemetry?.snippets ?? [];
  const unitSpans = buildUnitSpanIndex(snapshot);

  const relevantSymbols = task.relevant.filter((u) => u.kind === 'symbol');
  const expectedSymbols = relevantSymbols
    .map((u) => u.unitId)
    .filter((id) => snapshotUnits.has(id))
    .sort(compareIds);

  const expectedOps = task.relevant
    .filter((u) => u.kind === 'operation')
    .map((u) => u.unitId)
    .filter((id) => snapshotUnits.has(id))
    .sort(compareIds);

  const expectedBehaviors = task.relevant
    .filter((u) => u.kind === 'behavior')
    .map((u) => u.unitId)
    .sort(compareIds);

  const expectedTests = task.relevant
    .filter(isTestUnit)
    .map((u) => u.unitId)
    .filter((id) => snapshotUnits.has(id) || id.startsWith('file:'))
    .sort(compareIds);

  const symbolDiscovery = retentionFrom(expectedSymbols, rankedSet);

  const relationshipRetained = new Set<CanonicalUnitId>();
  for (const item of result.rankedItems) {
    if (!expectedSymbols.includes(item.unitId)) continue;
    if (item.hasEvidence || item.isSeed) relationshipRetained.add(item.unitId);
  }
  const graphRelationshipRetention = retentionFrom(expectedSymbols, relationshipRetained);

  const sourceAny = new Set<CanonicalUnitId>();
  const sourceComplete = new Set<CanonicalUnitId>();
  for (const unitId of expectedSymbols) {
    const hit = sourceFragmentHits(unitId, unitSpans.get(unitId), snippets);
    if (hit.anyOverlap) sourceAny.add(unitId);
    if (hit.complete) sourceComplete.add(unitId);
  }

  // Also allow evidenceRequirements fragments when present (stricter exact text).
  if (task.evidenceRequirements && task.evidenceRequirements.length > 0) {
    for (const req of task.evidenceRequirements) {
      for (const span of req.spans) {
        const owner = span.analyzableOwnerUnitId;
        if (!owner || !expectedSymbols.includes(owner)) continue;
        const matching = snippets.filter(
          (snip) =>
            snip.file === span.file &&
            spansOverlap(snip.startLine, snip.endLine, span.startLine, span.endLine),
        );
        const combined = matching.map((s) => s.code).join('\n');
        const allFrags = span.requiredCodeFragments.every((frag) => combined.includes(frag));
        if (allFrags && span.requiredCodeFragments.length > 0) {
          sourceAny.add(owner);
          sourceComplete.add(owner);
        }
      }
    }
  }

  const exactSourceFragmentRetention = retentionFrom(expectedSymbols, sourceAny);
  const completeImplementationEvidence = retentionFrom(expectedSymbols, sourceComplete);
  const apiContractRetention = retentionFrom(expectedOps, opSet);
  const businessRuleEvidence = retentionFrom(expectedBehaviors, rankedSet);
  const testEvidence = retentionFrom(expectedTests, rankedSet);

  const frontendExpected = expectedSymbols.filter((id) => classifySymbolLayer(id) === 'frontend');
  const backendExpected = expectedSymbols.filter((id) => classifySymbolLayer(id) === 'backend');
  const frontendSourceRetention = retentionFrom(frontendExpected, sourceAny);
  const backendSourceRetention = retentionFrom(backendExpected, sourceAny);

  let metadataOnlySymbolCount = 0;
  let sourceOnlySymbolCount = 0;
  for (const unitId of expectedSymbols) {
    const inMeta = rankedSet.has(unitId);
    const inSource = sourceAny.has(unitId);
    if (inMeta && !inSource) metadataOnlySymbolCount += 1;
    if (inSource && !inMeta) sourceOnlySymbolCount += 1;
  }

  return {
    symbolDiscovery,
    graphRelationshipRetention,
    exactSourceFragmentRetention,
    completeImplementationEvidence,
    apiContractRetention,
    businessRuleEvidence,
    testEvidence,
    frontendSourceRetention,
    backendSourceRetention,
    metadataOnlySymbolCount,
    sourceOnlySymbolCount,
  };
}

/** Helper for tests and scripts: build a symbol unit id from file + name. */
export function layeredSymbolUnit(file: string, name: string): CanonicalUnitId {
  return symbolUnit(file, name);
}

export function layeredUnitKind(unitId: CanonicalUnitId) {
  return unitKindOf(unitId);
}
