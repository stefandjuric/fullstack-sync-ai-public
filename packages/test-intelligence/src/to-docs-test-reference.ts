import type { TestReference } from '@fssync/docs';
import { docsCompatibleTestId } from './identity.js';
import type { TestAssociationRecord, TestCaseRecord, TestSubjectReference } from './types.js';

/**
 * Projects a TestCaseRecord into the thin Living Documentation TestReference.
 * Always `coverageClaim: 'discovered-only'`. Never claims satisfaction or pass/fail.
 */
export function toDocsTestReference(
  testCase: TestCaseRecord,
  options?: {
    readonly associations?: readonly TestAssociationRecord[];
    readonly subjects?: readonly TestSubjectReference[];
  },
): TestReference {
  const associations = (options?.associations ?? []).filter((a) => a.testCaseId === testCase.id);
  const subjects = options?.subjects ?? [];
  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  const featureIds = new Set<string>();
  const ruleIds = new Set<string>();
  const requirementIds = new Set<string>();

  for (const assoc of associations) {
    if (assoc.classification === 'REJECTED') continue;
    const subject = subjectById.get(assoc.subjectRefId);
    if (!subject) continue;
    if (subject.featureId) featureIds.add(subject.featureId);
    if (subject.businessRuleId) ruleIds.add(subject.businessRuleId);
    if (subject.requirementId) requirementIds.add(subject.requirementId);
    if (subject.kind === 'feature') featureIds.add(subject.canonicalId);
    if (subject.kind === 'business-rule') ruleIds.add(subject.canonicalId);
    if (subject.kind === 'approved-requirement') requirementIds.add(subject.canonicalId);
  }

  return {
    id: docsCompatibleTestId({
      framework: testCase.framework,
      file: testCase.file,
      symbolName: testCase.symbolName,
    }),
    framework: testCase.framework,
    file: testCase.file,
    symbolName: testCase.symbolName,
    featureIds: [...featureIds].sort(),
    ruleIds: [...ruleIds].sort(),
    requirementIds: [...requirementIds].sort(),
    evidenceIds: [...testCase.evidenceIds].sort(),
    confidence: testCase.discoveryStatus === 'observed-static' ? 'medium' : 'low',
    coverageClaim: 'discovered-only',
  };
}
