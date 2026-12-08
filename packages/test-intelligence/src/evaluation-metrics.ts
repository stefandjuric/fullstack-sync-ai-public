import type { FrontendTestFileObservation } from '@fssync/react-analyzer';
import type { RoslynAnalyzerResponse } from '@fssync/core';
import type { TestIntelligenceSnapshot } from './types.js';
import { FROZEN_DISCOVERY_EXPECTATIONS } from './frozen-discovery-expectations.js';

export interface MetricFraction {
  readonly numerator: number;
  readonly denominator: number;
  readonly ratio: number | null;
}

export interface DiscoveryEvaluationReport {
  readonly frontend: {
    readonly filesDiscovered: number;
    readonly testCasesDiscovered: number;
    readonly assertionsDiscovered: number;
    readonly unsupportedAssertions: number;
    readonly helperUnresolvedAssertions: number;
    readonly requiredCaseHits: MetricFraction;
    readonly negativeUnrelatedZeroCases: boolean;
    readonly duplicateNameDistinctIds: boolean;
  };
  readonly backend: {
    readonly roslynAvailable: boolean;
    readonly testCasesDiscovered: number;
    readonly assertionsDiscovered: number;
    readonly parameterizedCount: number;
    readonly memberDataUnresolved: boolean;
  };
  readonly targets: typeof FROZEN_DISCOVERY_EXPECTATIONS.metricsTargets;
  readonly gates: {
    readonly requiredCasesMet: boolean;
    readonly zeroExecutionRefs: boolean;
    readonly zeroSatisfactionClaims: boolean;
  };
}

/**
 * Compute raw evaluation numerators/denominators against frozen expectations.
 * Prefer miss over inventing supported matches.
 */
export function evaluateDiscoveryResults(input: {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly frontendObservations: readonly FrontendTestFileObservation[];
  readonly roslynTests?: RoslynAnalyzerResponse['tests'];
}): DiscoveryEvaluationReport {
  const { snapshot, frontendObservations } = input;
  const required = FROZEN_DISCOVERY_EXPECTATIONS.frontend.requiredCaseNames;
  const names = new Set(snapshot.testCases.map((t) => t.name));
  const requiredHits = required.filter((n) => names.has(n)).length;

  const unrelated = frontendObservations.find((f) => f.file.includes('unrelated-names'));
  const nested = frontendObservations.find((f) => f.file.includes('nested-suites'));
  const dupes = nested?.testCases.filter((t) => t.name === 'validates duplicate name') ?? [];

  const memberDataUnresolved = snapshot.testCases.some(
    (t) =>
      t.parameterized?.unresolvedReason?.toLowerCase().includes('dynamic parameter') ||
      (t.parameterized?.theoryOrEachLabel ?? '').toLowerCase().includes('memberdata'),
  );

  return {
    frontend: {
      filesDiscovered: frontendObservations.length,
      testCasesDiscovered: snapshot.testCases.filter((t) =>
        t.framework === 'vitest' || t.framework === 'jest' || t.framework === 'unknown',
      ).length,
      assertionsDiscovered: snapshot.assertions.filter((a) =>
        snapshot.testCases.some(
          (t) => t.id === a.testCaseId && (t.framework === 'vitest' || t.framework === 'jest'),
        ),
      ).length,
      unsupportedAssertions: snapshot.assertions.filter((a) => a.category === 'unsupported').length,
      helperUnresolvedAssertions: frontendObservations.reduce(
        (n, f) => n + f.assertions.filter((a) => a.ownership === 'helper-unresolved').length,
        0,
      ),
      requiredCaseHits: {
        numerator: requiredHits,
        denominator: required.length,
        ratio: requiredHits / required.length,
      },
      negativeUnrelatedZeroCases: (unrelated?.testCases.length ?? 0) === 0,
      duplicateNameDistinctIds:
        dupes.length === 2 &&
        snapshot.testCases.filter((t) => t.name === 'validates duplicate name').length === 2 &&
        new Set(
          snapshot.testCases.filter((t) => t.name === 'validates duplicate name').map((t) => t.id),
        ).size === 2,
    },
    backend: {
      roslynAvailable: (input.roslynTests?.length ?? 0) > 0,
      testCasesDiscovered: snapshot.testCases.filter((t) =>
        t.framework === 'xunit' || t.framework === 'nunit' || t.framework === 'mstest',
      ).length,
      assertionsDiscovered: snapshot.assertions.filter((a) =>
        snapshot.testCases.some(
          (t) =>
            t.id === a.testCaseId &&
            (t.framework === 'xunit' || t.framework === 'nunit' || t.framework === 'mstest'),
        ),
      ).length,
      parameterizedCount: snapshot.testCases.filter((t) => t.parameterized?.isParameterized).length,
      memberDataUnresolved,
    },
    targets: FROZEN_DISCOVERY_EXPECTATIONS.metricsTargets,
    gates: {
      requiredCasesMet: requiredHits === required.length,
      zeroExecutionRefs: snapshot.executionReferences.length === 0,
      zeroSatisfactionClaims:
        snapshot.associations.every((a) => a.satisfactionClaim === 'unverified') &&
        snapshot.coverage.forbiddenClaims.requirementSatisfied === false,
    },
  };
}
