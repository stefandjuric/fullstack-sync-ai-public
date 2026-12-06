import type { TestReference } from '@fssync/docs';
import { toDocsTestReference } from './to-docs-test-reference.js';
import type {
  TestAssociationRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestSubjectReference,
} from './types.js';
import type {
  BoundedTraceabilityProjection,
  TraceabilityAssociationHit,
  TraceabilityProjectionBounds,
} from './traceability-types.js';

function applyBounds<T>(
  items: readonly T[],
  bounds?: TraceabilityProjectionBounds,
): BoundedTraceabilityProjection<T> {
  const offset = Math.max(0, bounds?.offset ?? 0);
  const limit = bounds?.limit;
  const sliced =
    limit === undefined ? items.slice(offset) : items.slice(offset, offset + Math.max(0, limit));
  const omittedCount = Math.max(0, items.length - offset - sliced.length);
  const nextOffset =
    omittedCount > 0 ? offset + sliced.length : null;
  return {
    items: sliced,
    totalCount: items.length,
    omittedCount,
    nextOffset,
  };
}

function hitsFor(
  snapshot: TestIntelligenceSnapshot,
  associations: readonly TestAssociationRecord[],
): TraceabilityAssociationHit[] {
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  return associations.map((association) => ({
    association,
    subject: subjects.get(association.subjectRefId),
    testCaseId: association.testCaseId,
  }));
}

/** Associations for one test case (including rejected/stale when present). */
export function getAssociationsForTest(
  snapshot: TestIntelligenceSnapshot,
  testCaseId: string,
  bounds?: TraceabilityProjectionBounds,
): BoundedTraceabilityProjection<TraceabilityAssociationHit> {
  const associations = snapshot.associations
    .filter((a) => a.testCaseId === testCaseId)
    .sort((a, b) => a.id.localeCompare(b.id));
  return applyBounds(hitsFor(snapshot, associations), bounds);
}

function testsForSubjectPredicate(
  snapshot: TestIntelligenceSnapshot,
  predicate: (subject: TestSubjectReference, association: TestAssociationRecord) => boolean,
  bounds?: TraceabilityProjectionBounds,
): BoundedTraceabilityProjection<{
  readonly testCase: TestCaseRecord;
  readonly associations: readonly TestAssociationRecord[];
}> {
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const byTest = new Map<string, TestAssociationRecord[]>();
  for (const association of snapshot.associations) {
    if (association.classification === 'REJECTED') continue;
    const subject = subjects.get(association.subjectRefId);
    if (!subject) continue;
    if (!predicate(subject, association)) continue;
    const list = byTest.get(association.testCaseId) ?? [];
    list.push(association);
    byTest.set(association.testCaseId, list);
  }
  const items = snapshot.testCases
    .filter((tc) => byTest.has(tc.id))
    .map((testCase) => ({
      testCase,
      associations: (byTest.get(testCase.id) ?? []).sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.testCase.id.localeCompare(b.testCase.id));
  return applyBounds(items, bounds);
}

export function getTestsForSourceSymbol(
  snapshot: TestIntelligenceSnapshot,
  canonicalIdOrGraphNodeId: string,
  bounds?: TraceabilityProjectionBounds,
) {
  return testsForSubjectPredicate(
    snapshot,
    (subject) =>
      subject.canonicalId === canonicalIdOrGraphNodeId ||
      subject.graphNodeId === canonicalIdOrGraphNodeId,
    bounds,
  );
}

export function getTestsForApiOperation(
  snapshot: TestIntelligenceSnapshot,
  apiOperation: string,
  bounds?: TraceabilityProjectionBounds,
) {
  const normalized = apiOperation.startsWith('operation:')
    ? apiOperation.slice('operation:'.length)
    : apiOperation;
  return testsForSubjectPredicate(
    snapshot,
    (subject) =>
      subject.apiOperation === normalized ||
      subject.apiOperation === apiOperation ||
      subject.canonicalId === `operation:${normalized}` ||
      subject.canonicalId === apiOperation,
    bounds,
  );
}

export function getTestsForBusinessRule(
  snapshot: TestIntelligenceSnapshot,
  businessRuleId: string,
  bounds?: TraceabilityProjectionBounds,
) {
  return testsForSubjectPredicate(
    snapshot,
    (subject, association) =>
      subject.businessRuleId === businessRuleId ||
      subject.canonicalId === businessRuleId ||
      (association.relationshipType === 'related-to-business-rule' &&
        subject.canonicalId === businessRuleId),
    bounds,
  );
}

export function getTestsForFeature(
  snapshot: TestIntelligenceSnapshot,
  featureId: string,
  bounds?: TraceabilityProjectionBounds,
) {
  return testsForSubjectPredicate(
    snapshot,
    (subject, association) =>
      subject.featureId === featureId ||
      subject.canonicalId === featureId ||
      (association.relationshipType === 'related-to-feature' &&
        subject.canonicalId === featureId),
    bounds,
  );
}

export function getTestsForRequirementRevision(
  snapshot: TestIntelligenceSnapshot,
  requirementId: string,
  revision?: number,
  bounds?: TraceabilityProjectionBounds,
) {
  return testsForSubjectPredicate(
    snapshot,
    (subject, association) => {
      if (association.relationshipType !== 'related-to-requirement-revision') return false;
      if (revision !== undefined && association.requirementRevision !== revision) return false;
      return (
        subject.requirementId === requirementId ||
        subject.canonicalId === requirementId ||
        subject.canonicalId.startsWith(`${requirementId}@`)
      );
    },
    bounds,
  );
}

/** Tests with no non-rejected subject associations. */
export function getUnassignedTests(
  snapshot: TestIntelligenceSnapshot,
  bounds?: TraceabilityProjectionBounds,
): BoundedTraceabilityProjection<TestCaseRecord> {
  const assigned = new Set(
    snapshot.associations
      .filter((a) => a.classification !== 'REJECTED')
      .map((a) => a.testCaseId),
  );
  const items = snapshot.testCases
    .filter((tc) => !assigned.has(tc.id) || tc.subjectRefIds.length === 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  return applyBounds(items, bounds);
}

export function getUnresolvedAssociations(
  snapshot: TestIntelligenceSnapshot,
  bounds?: TraceabilityProjectionBounds,
): BoundedTraceabilityProjection<TraceabilityAssociationHit> {
  const associations = snapshot.associations
    .filter(
      (a) =>
        a.classification === 'UNRESOLVED' ||
        a.classification === 'AMBIGUOUS' ||
        a.reviewStatus === 'unresolved' ||
        a.behavioralEvidenceKind === 'unsupported-semantic' ||
        a.behavioralEvidenceKind === 'ambiguous',
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return applyBounds(hitsFor(snapshot, associations), bounds);
}

/**
 * Narrow docs-bridge helper: project validated associations into thin TestReference rows
 * without mutating Living Documentation stores or approved requirements.
 */
export function projectTraceabilityToDocsTestReferences(
  snapshot: TestIntelligenceSnapshot,
): { readonly testReferences: readonly TestReference[] } {
  return {
    testReferences: snapshot.testCases.map((tc) =>
      toDocsTestReference(tc, {
        associations: snapshot.associations,
        subjects: snapshot.subjects,
      }),
    ),
  };
}
