import { DOCUMENTATION_SCHEMA_VERSION, COMPATIBLE_GRAPH_SCHEMA_VERSION } from '../schema-version.js';
import type { DocumentationSnapshot, SnapshotComparability } from '../types.js';

export interface CompatibilityAssessment {
  readonly comparability: SnapshotComparability;
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
}

/**
 * Validate whether two documentation snapshots can be compared.
 * Incomplete / incompatible analysis must not be treated as removed behavior.
 */
export function assessSnapshotCompatibility(
  baseline: DocumentationSnapshot,
  candidate: DocumentationSnapshot,
): CompatibilityAssessment {
  const notes: string[] = [];
  const blockers: string[] = [];

  if (baseline.identity.projectId !== candidate.identity.projectId) {
    blockers.push(
      `Project identity mismatch: ${baseline.identity.projectId} vs ${candidate.identity.projectId}`,
    );
  }

  if (baseline.schemaVersion !== candidate.schemaVersion) {
    notes.push(
      `Schema versions differ: ${baseline.schemaVersion} vs ${candidate.schemaVersion}`,
    );
    if (
      baseline.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION &&
      candidate.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION
    ) {
      blockers.push('Neither snapshot uses the expected documentation schema version.');
    } else {
      notes.push('Treating as partially comparable across additive schema versions.');
    }
  }

  if (baseline.identity.sourceSnapshotId === candidate.identity.sourceSnapshotId) {
    notes.push('Source snapshot ids are identical; comparison may still detect doc-layer churn.');
  }

  const baseGraph = baseline.identity.graphSchemaVersion;
  const candGraph = candidate.identity.graphSchemaVersion;
  if (baseGraph !== candGraph) {
    notes.push(`Graph schema versions differ: ${baseGraph} vs ${candGraph}`);
    if (baseGraph !== COMPATIBLE_GRAPH_SCHEMA_VERSION && candGraph !== COMPATIBLE_GRAPH_SCHEMA_VERSION) {
      blockers.push('Graph schema versions are both outside the expected compatible version.');
    }
  }

  const baseAnalyzers = baseline.identity.analyzerVersions ?? {};
  const candAnalyzers = candidate.identity.analyzerVersions ?? {};
  const analyzerKeys = unique([...Object.keys(baseAnalyzers), ...Object.keys(candAnalyzers)]);
  for (const key of analyzerKeys) {
    if (baseAnalyzers[key] !== candAnalyzers[key]) {
      notes.push(
        `Analyzer ${key} changed: ${baseAnalyzers[key] ?? '(missing)'} → ${candAnalyzers[key] ?? '(missing)'}`,
      );
    }
  }

  // Scope heuristics: empty side with populated opposite → incomplete analysis risk
  if (baseline.businessRules.length === 0 && candidate.businessRules.length > 0) {
    notes.push('Baseline has zero business rules; removals cannot be inferred from baseline emptiness.');
  }
  if (candidate.businessRules.length === 0 && baseline.businessRules.length > 0) {
    notes.push(
      'Candidate has zero business rules; do not interpret as wholesale removal without scope confirmation.',
    );
    // Fail closed for removed-rule claims when candidate is empty and analyzers differ
    if (analyzerKeys.some((k) => baseAnalyzers[k] !== candAnalyzers[k])) {
      blockers.push(
        'Candidate observation set is empty while analyzer versions differ — incompatible for removal claims.',
      );
    }
  }

  if (blockers.length > 0) {
    return { comparability: 'incompatible', notes, blockers };
  }

  const partial =
    notes.some((n) => /differ|partial|zero business rules|Analyzer/.test(n)) &&
    baseline.identity.projectId === candidate.identity.projectId;

  return {
    comparability: partial ? 'partially-comparable' : 'comparable',
    notes,
    blockers,
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}
