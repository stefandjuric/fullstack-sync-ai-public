import type {
  EntityCorrelationResult,
  ResolvedSourceLocation,
  SourceInventory,
  SymbolSpanRef,
} from '../types.js';

function fileSet(inventory: SourceInventory | undefined): Set<string> {
  if (!inventory) return new Set();
  if (inventory.files instanceof Set) return inventory.files as Set<string>;
  return new Set(inventory.files);
}

function normalizeRel(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Conservative correlation: never exact by basename or display name alone.
 * File-level exact requires inventory membership of the resolved relative path.
 * Symbol-level exact requires a unique overlapping symbol span.
 */
export function correlateLocation(
  location: ResolvedSourceLocation,
  inventory: SourceInventory | undefined,
): EntityCorrelationResult {
  if (location.resolution !== 'resolved' || !location.resolvedPath) {
    return {
      outcome: 'unresolved',
      level: 'none',
      reason: location.rejectionReason ?? 'location-unresolved',
    };
  }

  const rel = normalizeRel(location.resolvedPath);
  const files = fileSet(inventory);
  if (files.size === 0) {
    return {
      outcome: 'unresolved',
      level: 'none',
      file: rel,
      reason: 'no-inventory',
    };
  }

  if (!files.has(rel)) {
    // Do not fall back to basename matching.
    return {
      outcome: 'unresolved',
      level: 'none',
      file: rel,
      reason: 'file-not-in-inventory',
    };
  }

  const symbols = inventory?.symbols ?? [];
  if (!location.span || symbols.length === 0) {
    return {
      outcome: 'exact',
      level: 'file',
      file: rel,
      reason: 'file-in-inventory',
    };
  }

  const overlapping = symbols.filter((s) => {
    if (normalizeRel(s.file) !== rel) return false;
    return spansOverlap(location.span!, s);
  });

  if (overlapping.length === 0) {
    return {
      outcome: 'exact',
      level: 'file',
      file: rel,
      reason: 'file-in-inventory-no-symbol-overlap',
    };
  }

  if (overlapping.length > 1) {
    // Prefer unique graph node; if multiple distinct nodes → ambiguous.
    const nodeIds = [
      ...new Set(overlapping.map((s) => s.graphNodeId).filter((id): id is string => Boolean(id))),
    ];
    if (nodeIds.length > 1) {
      return {
        outcome: 'ambiguous',
        level: 'symbol',
        file: rel,
        graphNodeIds: nodeIds,
        symbolNames: overlapping.map((s) => s.symbolName),
        reason: 'multiple-overlapping-symbols',
      };
    }
    if (overlapping.length > 1 && nodeIds.length <= 1) {
      // Multiple symbols same node or without ids — still ambiguous at symbol level.
      return {
        outcome: 'ambiguous',
        level: 'symbol',
        file: rel,
        graphNodeIds: nodeIds.length ? nodeIds : undefined,
        symbolNames: overlapping.map((s) => s.symbolName),
        reason: 'multiple-overlapping-symbols',
      };
    }
  }

  const only = overlapping[0]!;
  if (only.graphNodeId) {
    return {
      outcome: 'exact',
      level: 'symbol',
      file: rel,
      graphNodeIds: [only.graphNodeId],
      symbolNames: [only.symbolName],
      reason: 'unique-symbol-span-overlap',
    };
  }

  return {
    outcome: 'inferred',
    level: 'symbol',
    file: rel,
    symbolNames: [only.symbolName],
    reason: 'unique-symbol-without-graph-node',
  };
}

function spansOverlap(
  region: { startLine: number; endLine: number },
  symbol: SymbolSpanRef,
): boolean {
  return region.startLine <= symbol.endLine && region.endLine >= symbol.startLine;
}
