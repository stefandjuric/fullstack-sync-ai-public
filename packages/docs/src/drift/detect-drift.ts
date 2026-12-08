import { createHash } from 'node:crypto';
import type {
  AnalysisCoverage,
  ApprovedRequirement,
  BusinessRuleRecord,
  DocumentationRevisionPair,
  DocumentationSnapshot,
  DriftCategory,
  DriftClassification,
  DriftEvidenceStrength,
  DriftFinding,
  DriftReport,
  DriftSeverity,
  EvidenceComparison,
  EvidenceReference,
  FeatureImpact,
  FeatureRecord,
  RequirementAssociationRecord,
  RequirementImpact,
  UnresolvedComparison,
} from '../types.js';
import { assessSnapshotCompatibility } from './compatibility.js';
import { compareOutcomes, compareRuleConditions } from './compare-conditions.js';
import { matchBusinessRules } from './match-rules.js';

/**
 * Deterministic drift detection engine (F9.5).
 * Never mutates approved requirements. Never executes application code.
 */
export function detectDocumentationDrift(pair: DocumentationRevisionPair): DriftReport {
  const baseline = pair.baseline;
  const candidate = pair.candidate;
  const compatibility = assessSnapshotCompatibility(baseline, candidate);

  const unresolvedComparisons: UnresolvedComparison[] = compatibility.blockers.map((reason, i) => ({
    id: `unresolved:compat:${i}`,
    reason,
  }));

  if (compatibility.comparability === 'incompatible') {
    return emptyIncompatibleReport(baseline, candidate, compatibility.notes, unresolvedComparisons);
  }

  const allowRemovalClaims =
    candidate.businessRules.length > 0 ||
    compatibility.notes.every((n) => !/Candidate has zero business rules/.test(n));

  const matching = matchBusinessRules(
    baseline.businessRules,
    candidate.businessRules,
    baseline.evidence,
    candidate.evidence,
  );

  const findings: DriftFinding[] = [];
  const prevRules = new Map(baseline.businessRules.map((r) => [r.id, r]));
  const curRules = new Map(candidate.businessRules.map((r) => [r.id, r]));
  const prevEv = indexEvidence(baseline.evidence);
  const curEv = indexEvidence(candidate.evidence);

  for (const pairMatch of matching.ambiguousPairs) {
    findings.push(
      finding({
        category: 'unresolved-comparison',
        baseline,
        candidate,
        ruleIdPrevious: pairMatch.previousId,
        ruleIdCurrent: pairMatch.currentId ?? undefined,
        explanation: pairMatch.note,
        classification: 'unresolved',
        severity: 'low',
        evidenceStrength: 'low',
        recommendedReviewAction: 'Manually disambiguate rule identity before treating as add/remove.',
      }),
    );
    unresolvedComparisons.push({
      id: driftFindingId('unresolved-comparison', pairMatch.previousId, pairMatch.currentId ?? ''),
      reason: pairMatch.note,
      relatedIds: [pairMatch.previousId, pairMatch.currentId].filter(Boolean) as string[],
    });
  }

  let changedRuleCount = 0;
  for (const match of matching.matches) {
    const prev = prevRules.get(match.previousId)!;
    const cur = curRules.get(match.currentId!)!;
    const cond = compareRuleConditions(prev, cur);
    const outcomes = compareOutcomes(prev, cur);
    const categoryChange = prev.category !== cur.category;

    if (cond.result === 'equivalent' && !outcomes.changed && !categoryChange) {
      // Check evidence staleness / hash-only line shifts
      const evCmp = compareEvidence(prev, cur, prevEv, curEv);
      if (evCmp.note?.includes('hash')) {
        // non-semantic
        continue;
      }
      continue;
    }

    changedRuleCount += 1;
    const category = mapChangeCategory(prev, cur, cond.result, outcomes.changed);
    const classification = mapConditionToClassification(cond.result, outcomes.changed);
    const severity = severityFor(classification, prev.category);

    findings.push(
      finding({
        category,
        baseline,
        candidate,
        featureId: cur.featureIds[0] ?? prev.featureIds[0],
        ruleIdPrevious: prev.id,
        ruleIdCurrent: cur.id,
        previousEvidence: compareEvidence(prev, cur, prevEv, curEv),
        explanation: buildChangeExplanation(prev, cur, cond.note, outcomes.note),
        classification,
        severity,
        evidenceStrength: match.kind === 'exact-id' ? 'high' : 'medium',
        recommendedReviewAction: reviewActionFor(classification, category),
        analysisLimitations: [
          'Static comparison only; runtime behavior is not executed.',
          ...(prev.analysisLimitations ?? []).slice(0, 2),
        ],
      }),
    );
  }

  for (const id of matching.addedCurrentIds) {
    const cur = curRules.get(id)!;
    findings.push(
      finding({
        category: 'new-observed-business-rule',
        baseline,
        candidate,
        featureId: cur.featureIds[0],
        ruleIdCurrent: cur.id,
        currentEvidence: evidenceSide(cur, curEv, 'current'),
        explanation: `New observed rule: ${cur.description}`,
        classification: 'confirmed-static-change',
        severity: 'info',
        evidenceStrength: 'high',
        recommendedReviewAction: 'Review whether documentation/features should reference the new observation.',
      }),
    );
  }

  for (const id of matching.removedPreviousIds) {
    if (!allowRemovalClaims) {
      unresolvedComparisons.push({
        id: `unresolved:removal:${id}`,
        reason: `Rule ${id} absent from candidate, but removal claims are suppressed due to incomplete/incompatible analysis scope.`,
        relatedIds: [id],
      });
      findings.push(
        finding({
          category: 'unresolved-comparison',
          baseline,
          candidate,
          ruleIdPrevious: id,
          explanation:
            'Previous rule has no match in candidate, but candidate analysis may be incomplete — not reported as removed behavior.',
          classification: 'unresolved',
          severity: 'medium',
          evidenceStrength: 'low',
          recommendedReviewAction: 'Confirm analyzer scope/config before treating as removal.',
        }),
      );
      continue;
    }
    const prev = prevRules.get(id)!;
    findings.push(
      finding({
        category: 'removed-observed-business-rule',
        baseline,
        candidate,
        featureId: prev.featureIds[0],
        ruleIdPrevious: prev.id,
        previousEvidence: evidenceSide(prev, prevEv, 'previous'),
        explanation: `Previously observed rule no longer present: ${prev.description}`,
        classification: 'confirmed-static-change',
        severity: 'medium',
        evidenceStrength: 'medium',
        recommendedReviewAction: 'Confirm the implementation path was removed or ownership/identity changed.',
      }),
    );
  }

  // Feature association / feature impacts
  const featureImpacts = compareFeatures(baseline.features, candidate.features);
  for (const impact of featureImpacts) {
    if (impact.impactKind === 'unchanged' || impact.impactKind === 'unresolved') continue;
    findings.push(
      finding({
        category: 'changed-feature-association',
        baseline,
        candidate,
        featureId: impact.featureId,
        explanation: impact.note ?? `Feature impact: ${impact.impactKind}`,
        classification:
          impact.impactKind === 'changed-rule-set' || impact.impactKind === 'changed-scope'
            ? 'confirmed-static-change'
            : 'confirmed-static-change',
        severity: 'low',
        evidenceStrength: 'medium',
        recommendedReviewAction: 'Review feature documentation against current discovery output.',
      }),
    );
  }

  // Test association changes
  findings.push(...compareTestAssociations(baseline, candidate));

  // Requirement association store churn (optional; never mutates approved text)
  findings.push(
    ...compareRequirementAssociations(
      pair.baselineAssociations ?? [],
      pair.candidateAssociations ?? [],
      baseline,
      candidate,
    ),
  );

  // Requirement-linked rule/feature/test id churn on approved records
  findings.push(...compareRequirementLinks(baseline, candidate));

  // Stale evidence in candidate
  for (const ev of candidate.evidence) {
    if (ev.freshness === 'stale') {
      findings.push(
        finding({
          category: 'stale-evidence-reference',
          baseline,
          candidate,
          explanation: `Evidence ${ev.id} is marked stale${ev.file ? ` (${ev.file})` : ''}.`,
          classification: 'confirmed-static-change',
          severity: 'medium',
          evidenceStrength: 'high',
          recommendedReviewAction: 'Refresh associations or mark related requirement links unresolved.',
          analysisLimitations: ['Staleness is provenance metadata; not a runtime failure.'],
        }),
      );
    }
  }

  // Requirement impacts — never edit requirements
  const requirementImpacts = assessRequirementImpacts(
    baseline.requirements,
    candidate,
    findings,
  );
  for (const impact of requirementImpacts) {
    if (impact.impactKind === 'unchanged-association') continue;
    findings.push(
      finding({
        category:
          impact.impactKind === 'confirmed-contradiction'
            ? 'confirmed-static-contradiction'
            : impact.impactKind === 'missing-evidence'
              ? 'missing-implementation-evidence'
              : 'potential-requirement-divergence',
        baseline,
        candidate,
        requirementId: impact.requirementId,
        requirementRevision: impact.requirementRevision,
        explanation: impact.note ?? `Requirement impact: ${impact.impactKind}`,
        classification:
          impact.impactKind === 'confirmed-contradiction'
            ? 'contradictory-within-supported-semantics'
            : impact.impactKind === 'potential-divergence'
              ? 'potential-requirement-violation'
              : 'unresolved',
        severity: impact.impactKind === 'confirmed-contradiction' ? 'high' : 'medium',
        evidenceStrength: impact.impactKind === 'confirmed-contradiction' ? 'medium' : 'low',
        recommendedReviewAction:
          'Human review required. Approved requirement text was not modified by drift detection.',
      }),
    );
  }

  const sortedFindings = dedupeFindings(findings).sort((a, b) => a.id.localeCompare(b.id));

  const analysisCoverage: AnalysisCoverage = {
    baselineRuleCount: baseline.businessRules.length,
    candidateRuleCount: candidate.businessRules.length,
    matchedRuleCount: matching.matches.length,
    addedRuleCount: matching.addedCurrentIds.length,
    removedRuleCount: allowRemovalClaims ? matching.removedPreviousIds.length : 0,
    changedRuleCount,
    unresolvedMatchCount: matching.ambiguousPairs.length + unresolvedComparisons.length,
    requirementCountCompared: candidate.requirements.filter((r) => r.status === 'approved').length,
    featureCountCompared: Math.max(baseline.features.length, candidate.features.length),
  };

  return {
    schemaVersion: '1.0.0',
    comparability: compatibility.comparability,
    baselineIdentity: baseline.identity,
    candidateIdentity: candidate.identity,
    compatibilityNotes: compatibility.notes,
    findings: sortedFindings,
    analysisCoverage,
    unresolvedComparisons: unresolvedComparisons.sort((a, b) => a.id.localeCompare(b.id)),
    requirementImpacts: requirementImpacts.sort((a, b) =>
      a.requirementId.localeCompare(b.requirementId),
    ),
    featureImpacts: featureImpacts.sort((a, b) => a.featureId.localeCompare(b.featureId)),
    analysisLimitations: [
      'Drift detection is static and deterministic; it does not execute the application.',
      'Approved requirements are never mutated by this engine.',
      'Evidence strength is not a calibrated probability.',
      'Formatting, comments, and line shifts alone are not semantic drift.',
      'Guard polarity and opaque conditions may yield unresolved comparisons.',
      ...(compatibility.comparability === 'partially-comparable'
        ? ['Snapshots are only partially comparable; some removal/add claims may be unresolved.']
        : []),
    ],
    mutatesApprovedRequirements: false,
  };
}

function emptyIncompatibleReport(
  baseline: DocumentationSnapshot,
  candidate: DocumentationSnapshot,
  notes: readonly string[],
  unresolved: readonly UnresolvedComparison[],
): DriftReport {
  return {
    schemaVersion: '1.0.0',
    comparability: 'incompatible',
    baselineIdentity: baseline.identity,
    candidateIdentity: candidate.identity,
    compatibilityNotes: notes,
    findings: [
      finding({
        category: 'unresolved-comparison',
        baseline,
        candidate,
        explanation: 'Snapshots are incompatible for drift comparison.',
        classification: 'unresolved',
        severity: 'high',
        evidenceStrength: 'unknown',
        recommendedReviewAction: 'Align project identity / schema / analyzer scope before comparing.',
      }),
    ],
    analysisCoverage: {
      baselineRuleCount: baseline.businessRules.length,
      candidateRuleCount: candidate.businessRules.length,
      matchedRuleCount: 0,
      addedRuleCount: 0,
      removedRuleCount: 0,
      changedRuleCount: 0,
      unresolvedMatchCount: unresolved.length + 1,
      requirementCountCompared: 0,
      featureCountCompared: 0,
    },
    unresolvedComparisons: unresolved,
    requirementImpacts: [],
    featureImpacts: [],
    analysisLimitations: [
      'Incompatible snapshots: fail closed — no removed-behavior claims emitted as confirmed.',
    ],
    mutatesApprovedRequirements: false,
  };
}

function mapChangeCategory(
  prev: BusinessRuleRecord,
  cur: BusinessRuleRecord,
  cond: ReturnType<typeof compareRuleConditions>['result'],
  outcomeChanged: boolean,
): DriftCategory {
  if (prev.category !== cur.category) {
    if (cur.category === 'authorization') return 'changed-authorization-metadata';
    if (cur.category === 'ownership') return 'changed-ownership-condition';
    if (cur.category === 'state-transition') return 'changed-state-transition';
    if (cur.category === 'validation') return 'changed-validation-constraint';
    if (cur.category === 'workflow-prerequisite') return 'changed-workflow-prerequisite';
    if (cur.category === 'persistence-constraint') return 'changed-persistence-observation';
    if (cur.category === 'calculation') return 'changed-calculation';
    if (cur.category === 'side-effect') return 'changed-side-effect-observation';
  }
  if (outcomeChanged && cond === 'equivalent') return 'changed-outcome';
  if (cond !== 'equivalent' && cond !== 'unresolved') return 'changed-condition';
  if (cond === 'unresolved') return 'unresolved-comparison';
  return 'changed-condition';
}

function mapConditionToClassification(
  result: ReturnType<typeof compareRuleConditions>['result'],
  outcomeChanged: boolean,
): DriftClassification {
  switch (result) {
    case 'equivalent':
      return outcomeChanged ? 'confirmed-static-change' : 'equivalent-within-supported-semantics';
    case 'strengthened':
      return 'strengthened';
    case 'weakened':
      return 'weakened';
    case 'contradictory':
      return 'contradictory-within-supported-semantics';
    case 'changed-not-directionally-comparable':
      return 'changed-not-directionally-comparable';
    case 'unresolved':
    default:
      return 'unresolved';
  }
}

function severityFor(classification: DriftClassification, category: string): DriftSeverity {
  if (classification === 'contradictory-within-supported-semantics') return 'high';
  if (classification === 'weakened' && /authorization|ownership|state-transition/.test(category)) {
    return 'high';
  }
  if (classification === 'weakened') return 'medium';
  if (classification === 'strengthened') return 'low';
  if (classification === 'unresolved') return 'low';
  return 'medium';
}

function reviewActionFor(classification: DriftClassification, category: DriftCategory): string {
  if (classification === 'contradictory-within-supported-semantics') {
    return 'Confirm whether the static contradiction affects an approved requirement; do not auto-edit requirements.';
  }
  if (category === 'potential-requirement-divergence') {
    return 'Review approved requirement against current evidence; satisfaction remains unverified.';
  }
  return 'Review the static change and update documentation or create a requirement revision if needed.';
}

function buildChangeExplanation(
  prev: BusinessRuleRecord,
  cur: BusinessRuleRecord,
  condNote: string,
  outcomeNote: string,
): string {
  return [
    `Matched rule change (${prev.id} → ${cur.id}).`,
    `Category: ${prev.category} → ${cur.category}.`,
    condNote,
    outcomeNote,
  ].join(' ');
}

function compareEvidence(
  prev: BusinessRuleRecord,
  cur: BusinessRuleRecord,
  prevEv: Map<string, EvidenceReference>,
  curEv: Map<string, EvidenceReference>,
): EvidenceComparison {
  const previousContentHashes = prev.evidenceIds
    .map((id) => prevEv.get(id)?.contentHash)
    .filter((h): h is string => Boolean(h));
  const currentContentHashes = cur.evidenceIds
    .map((id) => curEv.get(id)?.contentHash)
    .filter((h): h is string => Boolean(h));
  const sameHash =
    previousContentHashes.length > 0 &&
    previousContentHashes.every((h) => currentContentHashes.includes(h));
  return {
    previousEvidenceIds: [...prev.evidenceIds],
    currentEvidenceIds: [...cur.evidenceIds],
    previousContentHashes,
    currentContentHashes,
    note: sameHash
      ? 'Evidence content hashes overlap (line shifts alone are non-semantic).'
      : 'Evidence content hashes differ or are incomplete.',
  };
}

function evidenceSide(
  rule: BusinessRuleRecord,
  byId: Map<string, EvidenceReference>,
  side: 'previous' | 'current',
): EvidenceComparison {
  const hashes = rule.evidenceIds
    .map((id) => byId.get(id)?.contentHash)
    .filter((h): h is string => Boolean(h));
  return side === 'previous'
    ? {
        previousEvidenceIds: [...rule.evidenceIds],
        currentEvidenceIds: [],
        previousContentHashes: hashes,
        currentContentHashes: [],
      }
    : {
        previousEvidenceIds: [],
        currentEvidenceIds: [...rule.evidenceIds],
        previousContentHashes: [],
        currentContentHashes: hashes,
      };
}

function compareFeatures(
  previous: readonly FeatureRecord[],
  current: readonly FeatureRecord[],
): FeatureImpact[] {
  const prev = new Map(previous.map((f) => [f.id, f]));
  const cur = new Map(current.map((f) => [f.id, f]));
  const impacts: FeatureImpact[] = [];
  for (const [id, f] of cur) {
    const p = prev.get(id);
    if (!p) {
      impacts.push({ featureId: id, impactKind: 'new-feature', note: `New feature ${f.name}` });
      continue;
    }
    const scopeChanged =
      (p.scope ?? '') !== (f.scope ?? '') ||
      JSON.stringify([...(p.apiOperations ?? [])].sort()) !==
        JSON.stringify([...(f.apiOperations ?? [])].sort());
    const rulesChanged =
      JSON.stringify([...p.businessRuleIds].sort()) !== JSON.stringify([...f.businessRuleIds].sort());
    if (scopeChanged) {
      impacts.push({ featureId: id, impactKind: 'changed-scope', note: 'Feature scope/API ops changed.' });
    } else if (rulesChanged) {
      impacts.push({
        featureId: id,
        impactKind: 'changed-rule-set',
        note: 'Feature associated rule set changed.',
      });
    } else {
      impacts.push({ featureId: id, impactKind: 'unchanged' });
    }
  }
  for (const [id, f] of prev) {
    if (!cur.has(id)) {
      impacts.push({ featureId: id, impactKind: 'removed-feature', note: `Removed feature ${f.name}` });
    }
  }
  return impacts;
}

function compareTestAssociations(
  baseline: DocumentationSnapshot,
  candidate: DocumentationSnapshot,
): DriftFinding[] {
  const findings: DriftFinding[] = [];
  const prev = new Map(baseline.tests.map((t) => [t.id, t]));
  const cur = new Map(candidate.tests.map((t) => [t.id, t]));
  for (const [id, t] of cur) {
    const p = prev.get(id);
    if (!p) continue;
    const prevReq = JSON.stringify([...p.requirementIds].sort());
    const curReq = JSON.stringify([...t.requirementIds].sort());
    if (prevReq !== curReq) {
      findings.push(
        finding({
          category: 'changed-test-association',
          baseline,
          candidate,
          explanation: `Test ${id} requirement associations changed.`,
          classification: 'confirmed-static-change',
          severity: 'low',
          evidenceStrength: 'medium',
          recommendedReviewAction:
            'Test association changes do not prove acceptance-criteria coverage.',
        }),
      );
    }
  }
  return findings;
}

function compareRequirementAssociations(
  previous: readonly RequirementAssociationRecord[],
  current: readonly RequirementAssociationRecord[],
  baseline: DocumentationSnapshot,
  candidate: DocumentationSnapshot,
): DriftFinding[] {
  if (previous.length === 0 && current.length === 0) return [];
  const findings: DriftFinding[] = [];
  const prevById = new Map(previous.map((a) => [a.id, a]));
  const curById = new Map(current.map((a) => [a.id, a]));
  for (const [id, cur] of curById) {
    const prev = prevById.get(id);
    if (!prev) {
      findings.push(
        finding({
          category: 'potential-requirement-divergence',
          baseline,
          candidate,
          requirementId: cur.requirementId,
          explanation: `New requirement association ${id} (${cur.kind} → ${cur.targetId}).`,
          classification: 'confirmed-static-change',
          severity: 'info',
          evidenceStrength: 'medium',
          recommendedReviewAction:
            'Review new association; drift does not approve or satisfy the requirement.',
        }),
      );
      continue;
    }
    if (prev.reviewStatus !== cur.reviewStatus || prev.targetId !== cur.targetId) {
      findings.push(
        finding({
          category: 'potential-requirement-divergence',
          baseline,
          candidate,
          requirementId: cur.requirementId,
          explanation: `Requirement association ${id} changed (${prev.reviewStatus}/${prev.targetId} → ${cur.reviewStatus}/${cur.targetId}).`,
          classification:
            cur.reviewStatus === 'stale' || cur.reviewStatus === 'rejected'
              ? 'potential-requirement-violation'
              : 'confirmed-static-change',
          severity: cur.reviewStatus === 'stale' ? 'medium' : 'low',
          evidenceStrength: 'medium',
          recommendedReviewAction:
            'Human review required. Approved requirement text was not modified by drift detection.',
        }),
      );
    }
  }
  for (const [id, prev] of prevById) {
    if (!curById.has(id)) {
      findings.push(
        finding({
          category: 'missing-implementation-evidence',
          baseline,
          candidate,
          requirementId: prev.requirementId,
          explanation: `Previous requirement association ${id} is absent from candidate store.`,
          classification: 'unresolved',
          severity: 'medium',
          evidenceStrength: 'low',
          recommendedReviewAction:
            'Confirm whether the association was intentionally removed or failed to migrate.',
        }),
      );
    }
  }
  return findings;
}

function compareRequirementLinks(
  baseline: DocumentationSnapshot,
  candidate: DocumentationSnapshot,
): DriftFinding[] {
  const findings: DriftFinding[] = [];
  const prev = new Map(baseline.requirements.map((r) => [r.id, r]));
  for (const cur of candidate.requirements) {
    const p = prev.get(cur.id);
    if (!p) continue;
    if (p.status === 'approved' && cur.status === 'approved' && p.statement !== cur.statement) {
      // Should not happen under lifecycle immutability; flag as unresolved if it does
      findings.push(
        finding({
          category: 'unresolved-comparison',
          baseline,
          candidate,
          requirementId: cur.id,
          requirementRevision: cur.revision,
          explanation: 'Approved requirement statement differs across snapshots unexpectedly.',
          classification: 'unresolved',
          severity: 'critical',
          evidenceStrength: 'high',
          recommendedReviewAction:
            'Investigate persistence/lifecycle integrity; drift must not rewrite approved text.',
        }),
      );
      continue;
    }
    const linkChanged =
      JSON.stringify([...p.businessRuleIds].sort()) !==
        JSON.stringify([...cur.businessRuleIds].sort()) ||
      JSON.stringify([...p.featureIds].sort()) !== JSON.stringify([...cur.featureIds].sort()) ||
      JSON.stringify([...p.testIds].sort()) !== JSON.stringify([...cur.testIds].sort());
    if (linkChanged) {
      findings.push(
        finding({
          category: 'potential-requirement-divergence',
          baseline,
          candidate,
          requirementId: cur.id,
          requirementRevision: cur.revision,
          explanation: `Approved requirement ${cur.id} linked rules/features/tests changed without statement edit.`,
          classification: 'confirmed-static-change',
          severity: 'medium',
          evidenceStrength: 'medium',
          recommendedReviewAction:
            'Review link churn; satisfaction and verification remain unverified.',
        }),
      );
    }
  }
  return findings;
}

function assessRequirementImpacts(
  requirements: readonly ApprovedRequirement[],
  candidate: DocumentationSnapshot,
  findings: readonly DriftFinding[],
): RequirementImpact[] {
  const impacts: RequirementImpact[] = [];
  for (const req of requirements) {
    if (req.status !== 'approved' && req.status !== 'superseded') continue;

    const relatedFindings = findings.filter(
      (f) =>
        (f.featureId && req.featureIds.includes(f.featureId)) ||
        (f.ruleIdCurrent && req.businessRuleIds.includes(f.ruleIdCurrent)) ||
        (f.ruleIdPrevious && req.businessRuleIds.includes(f.ruleIdPrevious)),
    );

    const contradiction = relatedFindings.find(
      (f) => f.classification === 'contradictory-within-supported-semantics',
    );
    const weakened = relatedFindings.find((f) => f.classification === 'weakened');
    const removed = relatedFindings.find((f) => f.category === 'removed-observed-business-rule');
    const stale = candidate.evidence.some(
      (e) => e.freshness === 'stale' && req.businessRuleIds.some((rid) => {
        const rule = candidate.businessRules.find((r) => r.id === rid);
        return rule?.evidenceIds.includes(e.id);
      }),
    );

    if (contradiction) {
      impacts.push({
        requirementId: req.id,
        requirementRevision: req.revision,
        impactKind: 'confirmed-contradiction',
        associationIds: [],
        note: `Static contradiction related to requirement ${req.id}: ${contradiction.explanation}`,
      });
      continue;
    }
    if (weakened || removed) {
      impacts.push({
        requirementId: req.id,
        requirementRevision: req.revision,
        impactKind: 'potential-divergence',
        associationIds: [],
        note: `Potential divergence for ${req.id} (weakened/removed related observation). Satisfaction remains unverified.`,
      });
      continue;
    }
    if (stale) {
      impacts.push({
        requirementId: req.id,
        requirementRevision: req.revision,
        impactKind: 'stale-association',
        associationIds: [],
        note: `Stale evidence linked to requirement ${req.id}.`,
      });
      continue;
    }
    if (req.businessRuleIds.length === 0 && req.featureIds.length === 0) {
      impacts.push({
        requirementId: req.id,
        requirementRevision: req.revision,
        impactKind: 'missing-evidence',
        associationIds: [],
        note: 'Approved requirement has no linked rules/features in snapshot.',
      });
      continue;
    }
    impacts.push({
      requirementId: req.id,
      requirementRevision: req.revision,
      impactKind: 'unchanged-association',
      associationIds: [],
    });
  }
  return impacts;
}

function finding(input: {
  readonly category: DriftCategory;
  readonly baseline: DocumentationSnapshot;
  readonly candidate: DocumentationSnapshot;
  readonly featureId?: string;
  readonly ruleIdPrevious?: string;
  readonly ruleIdCurrent?: string;
  readonly requirementId?: string;
  readonly requirementRevision?: number;
  readonly previousEvidence?: EvidenceComparison;
  readonly currentEvidence?: EvidenceComparison;
  readonly explanation: string;
  readonly classification: DriftClassification;
  readonly severity: DriftSeverity;
  readonly evidenceStrength: DriftEvidenceStrength;
  readonly recommendedReviewAction: string;
  readonly analysisLimitations?: readonly string[];
}): DriftFinding {
  return {
    id: driftFindingId(
      input.category,
      input.ruleIdPrevious ?? '',
      input.ruleIdCurrent ?? '',
      input.requirementId ?? '',
      input.featureId ?? '',
      input.explanation,
    ),
    category: input.category,
    previousSourceSnapshotId: input.baseline.identity.sourceSnapshotId,
    currentSourceSnapshotId: input.candidate.identity.sourceSnapshotId,
    featureId: input.featureId,
    ruleIdPrevious: input.ruleIdPrevious,
    ruleIdCurrent: input.ruleIdCurrent,
    requirementId: input.requirementId,
    requirementRevision: input.requirementRevision,
    previousEvidence: input.previousEvidence,
    currentEvidence: input.currentEvidence,
    explanation: input.explanation,
    classification: input.classification,
    severity: input.severity,
    evidenceStrength: input.evidenceStrength,
    analysisLimitations: [...(input.analysisLimitations ?? [])],
    recommendedReviewAction: input.recommendedReviewAction,
  };
}

function driftFindingId(...parts: string[]): string {
  const key = ['drift', ...parts].join('\0');
  return `drift:${createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16)}`;
}

function indexEvidence(evidence: readonly EvidenceReference[]): Map<string, EvidenceReference> {
  return new Map(evidence.map((e) => [e.id, e]));
}

function dedupeFindings(findings: readonly DriftFinding[]): DriftFinding[] {
  const map = new Map<string, DriftFinding>();
  for (const f of findings) map.set(f.id, f);
  return [...map.values()];
}

export function renderDriftReportMarkdown(report: DriftReport): string {
  const lines: string[] = [
    '# Documentation Drift Report',
    '',
    `- **Comparability:** ${report.comparability}`,
    `- **Baseline snapshot:** \`${report.baselineIdentity.sourceSnapshotId}\``,
    `- **Candidate snapshot:** \`${report.candidateIdentity.sourceSnapshotId}\``,
    `- **Findings:** ${report.findings.length}`,
    `- **Mutates approved requirements:** ${report.mutatesApprovedRequirements}`,
    '',
    '> Severity is separate from evidence strength. Drift never auto-edits approved requirements.',
    '',
    '## Compatibility notes',
    '',
  ];
  for (const n of report.compatibilityNotes) lines.push(`- ${n}`);
  if (report.compatibilityNotes.length === 0) lines.push('- _(none)_');
  lines.push('', '## Coverage', '');
  const c = report.analysisCoverage;
  lines.push(`- Matched rules: ${c.matchedRuleCount}`);
  lines.push(`- Added: ${c.addedRuleCount}; Removed: ${c.removedRuleCount}; Changed: ${c.changedRuleCount}`);
  lines.push(`- Unresolved matches: ${c.unresolvedMatchCount}`);
  lines.push('', '## Findings', '');
  for (const f of report.findings) {
    lines.push(`### ${f.id}`);
    lines.push('');
    lines.push(`- **Category:** ${f.category}`);
    lines.push(`- **Classification:** ${f.classification}`);
    lines.push(`- **Severity:** ${f.severity}`);
    lines.push(`- **Evidence strength:** ${f.evidenceStrength}`);
    if (f.featureId) lines.push(`- **Feature:** \`${f.featureId}\``);
    if (f.requirementId) {
      lines.push(`- **Requirement:** \`${f.requirementId}\` rev ${f.requirementRevision ?? '?'}`);
    }
    lines.push(`- **Explanation:** ${f.explanation}`);
    lines.push(`- **Recommended review:** ${f.recommendedReviewAction}`);
    lines.push('');
  }
  lines.push('## Analysis limitations', '');
  for (const lim of report.analysisLimitations) lines.push(`- ${lim}`);
  lines.push('');
  return lines.join('\n');
}
