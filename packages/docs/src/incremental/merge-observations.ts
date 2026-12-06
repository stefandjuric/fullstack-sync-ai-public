import type {
  BusinessRuleRecord,
  DocumentationSnapshot,
  EvidenceReference,
  FeatureRecord,
  TestReference,
  DocumentationRelationship,
} from '../types.js';
import { retargetFreshEvidence } from './freshness.js';

export type AnalysisCompleteness = 'full' | 'partial' | 'failed';

export interface MergeObservationsInput {
  readonly previous: DocumentationSnapshot;
  readonly discovered: DocumentationSnapshot;
  readonly currentSourceSnapshotId: string;
  readonly currentFileHashes: Readonly<Record<string, string>>;
  readonly affectedRuleIds: ReadonlySet<string>;
  readonly affectedFeatureIds: ReadonlySet<string>;
  readonly affectedEvidenceIds: ReadonlySet<string>;
  readonly affectedTestIds: ReadonlySet<string>;
  readonly analysisCompleteness: AnalysisCompleteness;
  readonly documentationRevision: number;
}

export interface MergeObservationsResult {
  readonly snapshot: DocumentationSnapshot;
  readonly preservedRuleIds: readonly string[];
  readonly replacedRuleIds: readonly string[];
  readonly addedRuleIds: readonly string[];
  readonly removedRuleIds: readonly string[];
  readonly staleRuleIds: readonly string[];
  readonly notes: readonly string[];
}

/**
 * Incremental observation merge.
 * Partial / failed analysis must not delete valid observations merely because
 * they were not rediscovered.
 */
export function mergeIncrementalObservations(
  input: MergeObservationsInput,
): MergeObservationsResult {
  const notes: string[] = [];
  const preservedRuleIds: string[] = [];
  const replacedRuleIds: string[] = [];
  const addedRuleIds: string[] = [];
  const removedRuleIds: string[] = [];
  const staleRuleIds: string[] = [];

  if (input.analysisCompleteness === 'failed') {
    notes.push(
      'Analyzer execution failed or was incomplete; previous observations preserved; none removed.',
    );
    const evidence = retargetFreshEvidence(
      input.previous.evidence,
      input.currentSourceSnapshotId,
      input.currentFileHashes,
    );
    return {
      snapshot: {
        ...input.previous,
        identity: {
          ...input.previous.identity,
          sourceSnapshotId: input.currentSourceSnapshotId,
          sourceSnapshotContentHash: input.discovered.identity.sourceSnapshotContentHash,
        },
        documentationRevision: input.documentationRevision,
        evidence,
        unresolvedNotes: unique([
          ...input.previous.unresolvedNotes,
          'Update used failed/incomplete analyzer results; observations retained from previous snapshot.',
        ]),
        analysisLimitations: unique([
          ...input.previous.analysisLimitations,
          'Incomplete analysis must not be interpreted as observation removal.',
        ]),
        diagnostics: [
          ...input.previous.diagnostics,
          {
            code: 'INCREMENTAL_ANALYSIS_FAILED',
            severity: 'warning',
            message: 'Incremental update preserved previous observations after failed analysis.',
          },
        ],
      },
      preservedRuleIds: input.previous.businessRules.map((r) => r.id),
      replacedRuleIds: [],
      addedRuleIds: [],
      removedRuleIds: [],
      staleRuleIds: [],
      notes,
    };
  }

  if (input.analysisCompleteness === 'partial') {
    notes.push(
      'Partial analysis: only affected-file observations replaced; others preserved.',
    );
    return mergePartial(input, notes, preservedRuleIds, replacedRuleIds, addedRuleIds, staleRuleIds);
  }

  // Full analysis: discovered set is authoritative for observations / discovered features.
  // Human-defined features and approved requirements are layered by callers.
  const prevRuleIds = new Set(input.previous.businessRules.map((r) => r.id));
  const nextRuleIds = new Set(input.discovered.businessRules.map((r) => r.id));
  for (const id of nextRuleIds) {
    if (prevRuleIds.has(id)) replacedRuleIds.push(id);
    else addedRuleIds.push(id);
  }
  for (const id of prevRuleIds) {
    if (!nextRuleIds.has(id)) removedRuleIds.push(id);
  }

  const humanFeatures = input.previous.features.filter((f) => f.candidateStatus === 'human-defined');
  const discoveredFeatures = input.discovered.features.filter(
    (f) => f.candidateStatus !== 'human-defined',
  );
  const features = [...discoveredFeatures, ...humanFeatures].sort((a, b) =>
    a.id.localeCompare(b.id),
  );

  const evidence = retargetFreshEvidence(
    input.discovered.evidence,
    input.currentSourceSnapshotId,
    input.currentFileHashes,
  );

  notes.push('Full analysis: observation set taken from current discovery result.');

  return {
    snapshot: {
      ...input.discovered,
      identity: {
        ...input.discovered.identity,
        sourceSnapshotId: input.currentSourceSnapshotId,
      },
      documentationRevision: input.documentationRevision,
      features,
      requirements: input.previous.requirements, // caller may merge store; preserve here as baseline
      evidence,
      analysisLimitations: unique([
        ...input.discovered.analysisLimitations,
        'Incremental update used full-project analyzer execution with documentation merge.',
      ]),
    },
    preservedRuleIds: [],
    replacedRuleIds: replacedRuleIds.sort(),
    addedRuleIds: addedRuleIds.sort(),
    removedRuleIds: removedRuleIds.sort(),
    staleRuleIds: [],
    notes,
  };
}

function mergePartial(
  input: MergeObservationsInput,
  notes: string[],
  preservedRuleIds: string[],
  replacedRuleIds: string[],
  addedRuleIds: string[],
  staleRuleIds: string[],
): MergeObservationsResult {
  const discoveredById = new Map(input.discovered.businessRules.map((r) => [r.id, r]));
  const rules: BusinessRuleRecord[] = [];

  for (const prev of input.previous.businessRules) {
    if (!input.affectedRuleIds.has(prev.id)) {
      // Preserve unchanged
      rules.push(prev);
      preservedRuleIds.push(prev.id);
      continue;
    }
    const next = discoveredById.get(prev.id);
    if (next) {
      rules.push(next);
      replacedRuleIds.push(prev.id);
      discoveredById.delete(prev.id);
      continue;
    }
    // Affected but not rediscovered under partial analysis → stale / unresolved, not removed
    staleRuleIds.push(prev.id);
    rules.push({
      ...prev,
      observationClassification: 'unresolved',
      analysisLimitations: unique([
        ...(prev.analysisLimitations ?? []),
        'Marked unresolved: affected by change set but not rediscovered in partial analysis.',
      ]),
    });
    notes.push(`Rule ${prev.id} marked unresolved rather than removed (partial analysis).`);
  }

  for (const [id, rule] of discoveredById) {
    // New rules from partial discovery — only keep if clearly new (not previously known)
    if (!input.previous.businessRules.some((r) => r.id === id)) {
      rules.push(rule);
      addedRuleIds.push(id);
    }
  }

  const evidenceById = new Map<string, EvidenceReference>();
  for (const ev of input.previous.evidence) {
    if (!input.affectedEvidenceIds.has(ev.id)) {
      evidenceById.set(ev.id, ev);
    }
  }
  for (const ev of input.discovered.evidence) {
    evidenceById.set(ev.id, ev);
  }
  const evidence = retargetFreshEvidence(
    [...evidenceById.values()].sort((a, b) => a.id.localeCompare(b.id)),
    input.currentSourceSnapshotId,
    input.currentFileHashes,
  );

  const features = mergeFeaturesPartial(input);
  const tests = mergeTestsPartial(input);
  const relationships = mergeRelationshipsPartial(input, rules);

  return {
    snapshot: {
      ...input.discovered,
      identity: {
        ...input.previous.identity,
        sourceSnapshotId: input.currentSourceSnapshotId,
        sourceSnapshotContentHash: input.discovered.identity.sourceSnapshotContentHash,
      },
      documentationRevision: input.documentationRevision,
      businessRules: rules.sort((a, b) => a.id.localeCompare(b.id)),
      features,
      requirements: input.previous.requirements,
      evidence,
      tests,
      relationships,
      unresolvedNotes: unique([
        ...input.previous.unresolvedNotes,
        ...input.discovered.unresolvedNotes,
        ...staleRuleIds.map((id) => `Unresolved observation after partial analysis: ${id}`),
      ]),
      analysisLimitations: unique([
        ...input.previous.analysisLimitations,
        ...input.discovered.analysisLimitations,
        'Partial analysis: non-rediscovered affected observations marked unresolved, not removed.',
      ]),
    },
    preservedRuleIds: preservedRuleIds.sort(),
    replacedRuleIds: replacedRuleIds.sort(),
    addedRuleIds: addedRuleIds.sort(),
    removedRuleIds: [],
    staleRuleIds: staleRuleIds.sort(),
    notes,
  };
}

function mergeFeaturesPartial(input: MergeObservationsInput): FeatureRecord[] {
  const discovered = new Map(
    input.discovered.features
      .filter((f) => f.candidateStatus !== 'human-defined')
      .map((f) => [f.id, f]),
  );
  const out: FeatureRecord[] = [];
  for (const prev of input.previous.features) {
    if (prev.candidateStatus === 'human-defined') {
      out.push(prev);
      continue;
    }
    if (!input.affectedFeatureIds.has(prev.id)) {
      out.push(prev);
      continue;
    }
    const next = discovered.get(prev.id);
    if (next) {
      out.push(next);
      discovered.delete(prev.id);
    } else {
      // Boundary uncertain — preserve previous feature identity/ambiguity
      out.push({
        ...prev,
        unresolvedRelationshipNotes: unique([
          ...(prev.unresolvedRelationshipNotes ?? []),
          'Feature boundary uncertain after partial incremental update; previous scope preserved.',
        ]),
      });
    }
  }
  for (const f of discovered.values()) {
    out.push(f);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function mergeTestsPartial(input: MergeObservationsInput): TestReference[] {
  const discovered = new Map(input.discovered.tests.map((t) => [t.id, t]));
  const out: TestReference[] = [];
  for (const prev of input.previous.tests) {
    if (!input.affectedTestIds.has(prev.id)) {
      out.push(prev);
      continue;
    }
    const next = discovered.get(prev.id);
    if (next) {
      out.push(next);
      discovered.delete(prev.id);
    }
    // Affected test missing from partial discovery: drop only when file deleted
    // Otherwise skip (do not invent)
  }
  for (const t of discovered.values()) out.push(t);
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function mergeRelationshipsPartial(
  input: MergeObservationsInput,
  rules: readonly BusinessRuleRecord[],
): DocumentationRelationship[] {
  const ruleIds = new Set(rules.map((r) => r.id));
  const featureIds = new Set(
    mergeFeaturesPartial(input).map((f) => f.id),
  );
  const prev = input.previous.relationships.filter(
    (r) =>
      (ruleIds.has(r.fromId) || featureIds.has(r.fromId) || r.fromId.startsWith('req:')) &&
      (ruleIds.has(r.toId) || featureIds.has(r.toId) || r.toId.startsWith('req:') || r.toId.startsWith('ev:')),
  );
  const discoveredExtra = input.discovered.relationships.filter(
    (r) => !prev.some((p) => p.id === r.id),
  );
  return [...prev, ...discoveredExtra].sort((a, b) => a.id.localeCompare(b.id));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
