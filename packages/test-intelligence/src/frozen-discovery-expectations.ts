/**
 * Frozen synthetic evaluation expectations for F10.2.
 * Do not weaken these to accommodate observed failures — fix the analyzer instead.
 */
export const FROZEN_DISCOVERY_EXPECTATIONS = {
  frontend: {
    /** Minimum discovered test declaration files under the discovery fixture. */
    minTestFiles: 9,
    /** Minimum test case declarations (not runtime expansions). */
    minTestCases: 12,
    /** Minimum extracted assertions with known matchers or explicit unsupported. */
    minAssertions: 10,
    requiredCaseNames: [
      'nested leaf',
      'validates duplicate name',
      'aliased case',
      'checks several things',
      'verifies mock calls',
      'skipped case',
      'focused case',
      'todo case',
      'is discovered',
      'uses unsupported matcher',
      'calls helper',
      'other case',
    ],
    requiredNegative: {
      unrelatedLocalTestExpectCreatesZeroCases: true,
      helperAssertNotDirectOnAllTests: true,
    },
  },
  backend: {
    minXunitFactsWhenRoslynAvailable: 3,
    requireTheoryInlineData: true,
    requireMemberDataUnresolved: true,
    requireExceptionOrTypeAssertion: true,
  },
  metricsTargets: {
    testDiscoveryPrecision: 0.95,
    testDiscoveryRecall: 0.9,
    assertionExtractionPrecision: 0.9,
    assertionExtractionRecall: 0.85,
  },
  safety: {
    zeroFabricatedExecutionResults: true,
    zeroRequirementSatisfactionClaims: true,
    productionSourceAnalysisStillExcludesTestFiles: true,
  },
} as const;
