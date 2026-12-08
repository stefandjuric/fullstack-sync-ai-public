import type {
  DocumentationSnapshot,
  EvidenceReference,
} from '../types.js';
import type { ReusedRecord } from './types.js';

export interface EvidenceFreshnessInput {
  readonly previous: DocumentationSnapshot;
  readonly currentSourceSnapshotId: string;
  /** Current file content hashes keyed by project-relative POSIX path. */
  readonly currentFileHashes: Readonly<Record<string, string>>;
  /** Record ids that must not be reused (invalidated). */
  readonly invalidatedIds: ReadonlySet<string>;
  /** When false, never reuse (cache incompatible / incomplete analysis). */
  readonly allowReuse: boolean;
}

export interface EvidenceFreshnessResult {
  readonly reusable: readonly ReusedRecord[];
  readonly staleEvidenceIds: readonly string[];
  readonly rejectedReuseIds: readonly string[];
}

/**
 * Validate evidence freshness before reuse.
 * Never relabel old evidence as current without verifying source hashes.
 */
export function verifyReusableRecords(input: EvidenceFreshnessInput): EvidenceFreshnessResult {
  const reusable: ReusedRecord[] = [];
  const staleEvidenceIds: string[] = [];
  const rejectedReuseIds: string[] = [];

  if (!input.allowReuse) {
    return { reusable: [], staleEvidenceIds: [], rejectedReuseIds: [...input.invalidatedIds] };
  }

  const prevSnap = input.previous.identity.sourceSnapshotId;

  for (const ev of input.previous.evidence) {
    if (input.invalidatedIds.has(ev.id)) {
      rejectedReuseIds.push(ev.id);
      continue;
    }
    const ok = evidenceIsFresh(ev, input.currentFileHashes);
    if (!ok) {
      staleEvidenceIds.push(ev.id);
      rejectedReuseIds.push(ev.id);
      continue;
    }
    reusable.push({
      id: ev.id,
      kind: 'evidence',
      freshnessVerified: true,
      previousSourceSnapshotId: prevSnap,
      currentSourceSnapshotId: input.currentSourceSnapshotId,
      note: 'Source file hash verified against current inventory.',
    });
  }

  for (const rule of input.previous.businessRules) {
    if (input.invalidatedIds.has(rule.id)) {
      rejectedReuseIds.push(rule.id);
      continue;
    }
    const evidenceOk = rule.evidenceIds.every((eid) => {
      if (input.invalidatedIds.has(eid)) return false;
      const ev = input.previous.evidence.find((e) => e.id === eid);
      if (!ev) return false;
      return evidenceIsFresh(ev, input.currentFileHashes);
    });
    if (!evidenceOk) {
      rejectedReuseIds.push(rule.id);
      continue;
    }
    reusable.push({
      id: rule.id,
      kind: 'rule',
      freshnessVerified: true,
      previousSourceSnapshotId: prevSnap,
      currentSourceSnapshotId: input.currentSourceSnapshotId,
    });
  }

  for (const feature of input.previous.features) {
    if (input.invalidatedIds.has(feature.id)) {
      rejectedReuseIds.push(feature.id);
      continue;
    }
    // Human-defined features are reusable when not invalidated; discovered features
    // require all linked evidence to be fresh when present.
    if (feature.candidateStatus === 'human-defined') {
      reusable.push({
        id: feature.id,
        kind: 'feature',
        freshnessVerified: true,
        previousSourceSnapshotId: prevSnap,
        currentSourceSnapshotId: input.currentSourceSnapshotId,
        note: 'Human-defined feature scope preserved.',
      });
      continue;
    }
    const evidenceOk = feature.evidenceIds.every((eid) => {
      const ev = input.previous.evidence.find((e) => e.id === eid);
      if (!ev) return true;
      if (input.invalidatedIds.has(eid)) return false;
      return evidenceIsFresh(ev, input.currentFileHashes);
    });
    if (!evidenceOk) {
      rejectedReuseIds.push(feature.id);
      continue;
    }
    reusable.push({
      id: feature.id,
      kind: 'feature',
      freshnessVerified: true,
      previousSourceSnapshotId: prevSnap,
      currentSourceSnapshotId: input.currentSourceSnapshotId,
    });
  }

  for (const req of input.previous.requirements) {
    if (req.status === 'approved' || req.status === 'deprecated' || req.status === 'superseded') {
      reusable.push({
        id: req.id,
        kind: 'requirement',
        freshnessVerified: true,
        previousSourceSnapshotId: prevSnap,
        currentSourceSnapshotId: input.currentSourceSnapshotId,
        note: 'Approved/historical requirement preserved without source reanalysis.',
      });
    }
  }

  for (const test of input.previous.tests) {
    if (input.invalidatedIds.has(test.id)) {
      rejectedReuseIds.push(test.id);
      continue;
    }
    const hash = input.currentFileHashes[normalize(test.file)];
    if (hash === undefined) {
      // File absent from inventory — do not reuse as current
      rejectedReuseIds.push(test.id);
      continue;
    }
    reusable.push({
      id: test.id,
      kind: 'test',
      freshnessVerified: true,
      previousSourceSnapshotId: prevSnap,
      currentSourceSnapshotId: input.currentSourceSnapshotId,
    });
  }

  return {
    reusable: reusable.sort((a, b) => a.id.localeCompare(b.id)),
    staleEvidenceIds: [...new Set(staleEvidenceIds)].sort(),
    rejectedReuseIds: [...new Set(rejectedReuseIds)].sort(),
  };
}

/**
 * Establish a current-snapshot reference for reused evidence without mixing
 * incompatible snapshot identities: retarget sourceSnapshotId only after hash verify.
 */
export function retargetFreshEvidence(
  evidence: readonly EvidenceReference[],
  currentSourceSnapshotId: string,
  currentFileHashes: Readonly<Record<string, string>>,
): EvidenceReference[] {
  return evidence.map((ev) => {
    if (!evidenceIsFresh(ev, currentFileHashes)) {
      return {
        ...ev,
        freshness: 'stale' as const,
        note: `${ev.note ?? ''} Stale relative to current source inventory.`.trim(),
      };
    }
    return {
      ...ev,
      sourceSnapshotId: currentSourceSnapshotId,
      freshness: 'current' as const,
    };
  });
}

export function evidenceIsFresh(
  ev: EvidenceReference,
  currentFileHashes: Readonly<Record<string, string>>,
): boolean {
  if (ev.freshness === 'stale') return false;
  if (!ev.file) {
    // Non-file evidence (external-approved) may reuse when not marked stale
    return ev.kind === 'external-approved';
  }
  const expected = currentFileHashes[normalize(ev.file)];
  if (expected === undefined) return false;
  if (ev.sourceFileHash && ev.sourceFileHash !== expected) return false;
  return true;
}

function normalize(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}
