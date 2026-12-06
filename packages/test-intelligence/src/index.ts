export {
  COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
} from './schema-version.js';

export type {
  AssertionAnalysisClassification,
  AssertionCategory,
  AssertionPolarity,
  ConfidenceLevel,
  EvidenceReference,
  ParameterizedTestMetadata,
  SourceSpanRef,
  TestAnalysisCompleteness,
  TestAnalysisConfiguration,
  TestAnalysisCoverage,
  TestAnalysisDiagnostic,
  TestAssertionRecord,
  TestAssociationClassification,
  TestAssociationRecord,
  TestAssociationReviewStatus,
  TestCaseRecord,
  TestCoverageFacet,
  TestDiagnosticSeverity,
  TestDiscoveryStatus,
  TestEvidenceReference,
  TestExecutionReference,
  TestExecutionStatus,
  TestFrameworkId,
  TestFrameworkReference,
  TestFrameworkSupportMatrixEntry,
  TestFrameworkSupportStatus,
  TestIntelligenceArtifact,
  TestIntelligenceCompatibility,
  TestIntelligenceExecutionMetadata,
  TestIntelligenceSnapshot,
  TestIntelligenceSnapshotIdentity,
  TestIntelligenceSummary,
  TestInvocationKind,
  TestInvocationObservation,
  TestLevel,
  TestLifecycleKind,
  TestLifecycleObservation,
  TestRiskDimension,
  TestScenarioOrigin,
  TestScenarioRecord,
  TestScenarioReviewStatus,
  TestStaticModifiers,
  TestSubjectKind,
  TestSubjectReference,
  TestSuiteRecord,
} from './types.js';

export {
  ASSERTION_ANALYSIS_CLASSIFICATIONS,
  ASSERTION_CATEGORIES,
  ASSERTION_POLARITIES,
  TEST_ASSOCIATION_CLASSIFICATIONS,
  TEST_ASSOCIATION_REVIEW_STATUSES,
  TEST_COVERAGE_FACETS,
  TEST_DIAGNOSTIC_SEVERITIES,
  TEST_DISCOVERY_STATUSES,
  TEST_EXECUTION_STATUSES,
  TEST_FRAMEWORK_IDS,
  TEST_FRAMEWORK_SUPPORT_STATUSES,
  TEST_INVOCATION_KINDS,
  TEST_LEVELS,
  TEST_LIFECYCLE_KINDS,
  TEST_RISK_DIMENSIONS,
  TEST_SCENARIO_ORIGINS,
  TEST_SCENARIO_REVIEW_STATUSES,
  TEST_SUBJECT_KINDS,
} from './types.js';

export {
  docsCompatibleTestId,
  testAssertionLogicalId,
  testAssociationLogicalId,
  testCaseLogicalId,
  testCaseLogicalKey,
  testEvidenceLinkLogicalId,
  testExecutionLogicalId,
  testScenarioLogicalId,
  testSubjectLogicalId,
  testSuiteLogicalId,
} from './identity.js';

export {
  TestIntelligenceValidationError,
  validateTestIntelligenceArtifact,
  validateTestIntelligenceSnapshot,
} from './validate.js';
export type { ValidateTestIntelligenceOptions } from './validate.js';

export {
  createTempTestIntelligenceRoot,
  loadTestIntelligenceArtifactFile,
  parseTestIntelligenceArtifact,
  serializeTestIntelligenceArtifact,
  serializeTestIntelligenceSnapshot,
  writeTestIntelligenceArtifactFile,
} from './persist.js';

export {
  buildFoundationTestIntelligenceArtifact,
  buildFoundationTestIntelligenceSnapshot,
  FIXTURE_PROJECT_ID,
  FIXTURE_SOURCE_SNAPSHOT_CONTENT_HASH,
  FIXTURE_SOURCE_SNAPSHOT_ID,
} from './fixture.js';

export { toDocsTestReference } from './to-docs-test-reference.js';

export { F10_2_FRAMEWORK_SUPPORT_MATRIX } from './framework-support.js';

export {
  buildSnapshotFromObservations,
  discoverTestsToIntelligence,
} from './discover.js';
export type { DiscoverTestsOptions, DiscoverTestsResult } from './discover.js';

export {
  normalizeObservationsToArtifact,
  normalizeObservationsToSnapshot,
} from './normalize.js';
export type { NormalizeDiscoveryInput } from './normalize.js';

export { FROZEN_DISCOVERY_EXPECTATIONS } from './frozen-discovery-expectations.js';
export { evaluateDiscoveryResults } from './evaluation-metrics.js';
export type { DiscoveryEvaluationReport, MetricFraction } from './evaluation-metrics.js';

export {
  BEHAVIORAL_EVIDENCE_KINDS,
  TEST_RELATIONSHIP_TYPES,
  TEST_SUBJECT_ROLES,
} from './types.js';
export type {
  BehavioralEvidenceKind,
  TestRelationshipType,
  TestSubjectRole,
} from './types.js';

export {
  apiOperationsLooselyEqual,
  canonicalizeRoutePath,
  extractHttpOperationsFromText,
} from './http-route-evidence.js';
export type { ExtractedHttpOperation } from './http-route-evidence.js';

export { associateTestsToIntelligence } from './traceability.js';
export type {
  BoundedTraceabilityProjection,
  TraceabilityAssociationHit,
  TraceabilityGraphEdge,
  TraceabilityGraphNode,
  TraceabilityGraphView,
  TraceabilityInput,
  TraceabilityOptions,
  TraceabilityProjectionBounds,
  TraceabilityResult,
  TraceabilitySourceCatalogEntry,
} from './traceability-types.js';

export {
  getAssociationsForTest,
  getTestsForApiOperation,
  getTestsForBusinessRule,
  getTestsForFeature,
  getTestsForRequirementRevision,
  getTestsForSourceSymbol,
  getUnassignedTests,
  getUnresolvedAssociations,
  projectTraceabilityToDocsTestReferences,
} from './projections.js';

export {
  TRACEABILITY_FIXTURE_ROOT,
  TRACEABILITY_PROJECT_ID,
  TRACEABILITY_SOURCE_SNAPSHOT_HASH,
  TRACEABILITY_SOURCE_SNAPSHOT_ID,
  buildAnalyzerDerivedTraceabilityInput,
  buildPreservedAssociationSeed,
  buildTraceabilityBusinessRules,
  buildTraceabilityEvidence,
  buildTraceabilityFeatures,
  buildTraceabilityGraph,
  buildTraceabilityRequirementAssociations,
  buildTraceabilityRequirements,
  buildTraceabilitySourceCatalog,
} from './traceability-fixture.js';

export { FROZEN_TRACEABILITY_EXPECTATIONS } from './frozen-traceability-expectations.js';
export { evaluateTraceabilityResults } from './traceability-evaluation.js';
export type { TraceabilityEvaluationReport } from './traceability-evaluation.js';

export { TEST_IMPACT_SCHEMA_VERSION } from './impact-types.js';
export {
  IMPACT_COMPATIBILITY_STATES,
  IMPACT_PATH_KINDS,
  SELECTION_CATEGORIES,
  TEST_IMPACT_CLASSIFICATIONS,
  TEST_IMPACT_REASONS,
} from './impact-types.js';
export type {
  AffectedAssertionReference,
  BoundedImpactProjection,
  CanonicalRename,
  ChangedRequirementRevision,
  ImpactAnalysisCoverage,
  ImpactAnalysisDiagnostic,
  ImpactCompatibilityReport,
  ImpactCompatibilityState,
  ImpactPathKind,
  PrecomputedGraphImpact,
  TestImpactChangeInput,
  TestImpactClassification,
  TestImpactExecutionMetrics,
  TestImpactFinding,
  TestImpactOptions,
  TestImpactPath,
  TestImpactReasonCode,
  TestImpactReport,
  TestImpactRequest,
  TestSelectionCategory,
  TestSelectionRecommendation,
} from './impact-types.js';

export { analyzeTestImpact, TEST_IMPACT_NOTE, traceabilityViewToImpactGraph } from './impact.js';
export { assessTestImpactCompatibility } from './impact-compatibility.js';
export {
  projectBroaderVerificationRecommendations,
  projectImpactReasonsForTest,
  projectImpactSummary,
  projectImpactedTests,
  projectImpactedTestsByApiOperation,
  projectImpactedTestsByBusinessRule,
  projectImpactedTestsByFeature,
  projectImpactedTestsByRequirementRevision,
  projectRelevantAssertions,
  projectUnresolvedImpactPaths,
} from './impact-projections.js';
export type { ImpactProjectionBounds } from './impact-projections.js';

export { FROZEN_IMPACT_EXPECTATIONS } from './frozen-impact-expectations.js';
export { evaluateImpactResults, evaluateImpactScenario } from './impact-evaluation.js';
export type {
  ImpactEvaluationReport,
  ImpactScenarioResult,
  ScenarioEvaluationInput,
} from './impact-evaluation.js';

export { TEST_GAP_SCHEMA_VERSION } from './gap-types.js';
export {
  GAP_COMPATIBILITY_STATES,
  GAP_DERIVATION_METHODS,
  GAP_EVIDENCE_DIMENSIONS,
  GAP_LAYER_KINDS,
  GAP_SCENARIO_AUTHORITIES,
  GAP_SCENARIO_ORIGINS,
  TEST_GAP_CLASSIFICATIONS,
} from './gap-types.js';
export type {
  BoundedGapProjection,
  DerivedGapScenario,
  GapCompatibilityReport,
  GapCompatibilityState,
  GapDerivationMethod,
  GapEvidenceDimension,
  GapLayerKind,
  GapScenarioAuthority,
  GapScenarioOrigin,
  ScenarioAssertionMatch,
  ScenarioDerivationDiagnostic,
  ScenarioEvidenceAssessment,
  TestGapAnalysisCoverage,
  TestGapClassification,
  TestGapExecutionMetrics,
  TestGapFinding,
  TestGapOptions,
  TestGapReport,
  TestGapRequest,
  TestGapScope,
  TestGapSummary,
} from './gap-types.js';

export { analyzeTestGaps, TEST_GAP_NOTE } from './gap.js';
export { assessTestGapCompatibility } from './gap-compatibility.js';
export { deriveGapScenarios, gapScenarioId } from './scenario-derivation.js';
export { assessScenarioEvidence } from './assertion-match.js';
export {
  projectConflictingTestExpectations,
  projectGapAnalysisCompleteness,
  projectGapFindingsForApiOperation,
  projectGapFindingsForBusinessRule,
  projectGapFindingsForFeature,
  projectGapFindingsForRequirementRevision,
  projectGapSummary,
  projectMatchingAssertionEvidence,
  projectPartialScenarioEvidence,
  projectUnresolvedScenarios,
} from './gap-projections.js';
export type { GapProjectionBounds } from './gap-projections.js';

export {
  buildGapBusinessRules,
  buildGapEvaluationFixture,
  buildGapFeatures,
  buildGapRequirements,
  GAP_PROJECT_ID,
  GAP_SOURCE_SNAPSHOT_HASH,
  GAP_SOURCE_SNAPSHOT_ID,
} from './gap-fixture.js';

export { FROZEN_GAP_EXPECTATIONS } from './frozen-gap-expectations.js';
export type { FrozenGapScenarioId } from './frozen-gap-expectations.js';
export { evaluateGapResults, evaluateGapScenario } from './gap-evaluation.js';
export type { GapEvaluationReport, GapScenarioResult } from './gap-evaluation.js';

export { TEST_PLAN_SCHEMA_VERSION, TEST_PLAN_POLICY_SCHEMA_VERSION } from './plan-types.js';
export {
  TEST_PLAN_ACTIONS,
  TEST_PLAN_PRIORITIES,
  PLAN_COMPATIBILITY_STATES,
  PLAN_FRESHNESS_STATES,
  PLAN_CODE_CHANGE_KINDS,
  GENERATION_READINESS_STATES,
  BUSINESS_CRITICALITY_LEVELS,
  TECHNICAL_IMPACT_LEVELS,
  EVIDENCE_CONFIDENCE_LEVELS,
  SCENARIO_ORIGIN_KINDS,
} from './plan-types.js';
export type {
  TestPlanRequest,
  TestPlan,
  TestPlanItem,
  TestPlanAction,
  TestPlanPriority,
  TestPlanPolicy,
  TestPlanOptions,
  TestPlanScope,
  TestPlanSummary,
  TestPlanCoverage,
  TestPlanDependency,
  TestPlanDiagnostic,
  TestPlanExecutionMetrics,
  TestRiskAssessment,
  TestRiskFactor,
  TestLevelRecommendation,
  TestReuseRecommendation,
  GenerationHandoff,
  GenerationReadinessState,
  PlanCompatibilityReport,
  PlanCompatibilityState,
  BoundedPlanProjection,
  BusinessCriticalityLevel,
  TechnicalImpactLevel,
  EvidenceConfidenceLevel,
  ScenarioOriginKind,
  PlanFreshness,
  PlanCodeChangeKind,
} from './plan-types.js';

export { planTests, TEST_PLAN_NOTE } from './plan.js';
export { assessTestPlanCompatibility } from './plan-compatibility.js';
export {
  defaultTestPlanPolicy,
  mergeTestPlanPolicy,
  validateTestPlanPolicy,
} from './plan-policy.js';
export {
  projectPlanSummary,
  projectActionsByPriority,
  projectActionsByTestLevel,
  projectActionsByType,
  projectExistingTestExecutionRecommendations,
  projectExtensionRecommendations,
  projectParameterizedCaseRecommendations,
  projectNewTestRecommendations,
  projectExpectationReviewActions,
  projectInvestigationActions,
  projectGenerationReadyActions,
  projectBlockedGenerationActions,
  projectDeferredAndOmittedActions,
  projectActionsForBusinessRule,
  projectActionsForFeature,
  projectActionsForApiOperation,
  projectActionsForRequirementRevision,
  projectTestLevelRecommendations,
} from './plan-projections.js';
export type { PlanProjectionBounds } from './plan-projections.js';

export {
  buildPlanningEvaluationFixture,
  PLAN_PROJECT_ID,
  PLAN_SOURCE_SNAPSHOT_ID,
  PLAN_SOURCE_SNAPSHOT_HASH,
  PLAN_DOCS_SNAPSHOT_ID,
} from './plan-fixture.js';

export { FROZEN_PLANNING_EXPECTATIONS } from './frozen-planning-expectations.js';
export type { FrozenPlanningScenarioId } from './frozen-planning-expectations.js';
export { evaluatePlanningResults, evaluatePlanningScenario } from './plan-evaluation.js';
export type {
  PlanningEvaluationReport,
  PlanningScenarioResult,
} from './plan-evaluation.js';

export { TEST_GENERATION_SCHEMA_VERSION } from './generation-types.js';
export {
  TEST_GENERATION_MODES,
  TEST_GENERATION_STATUSES,
  TEST_GENERATION_PROPOSAL_OPERATIONS,
  TEST_GENERATION_LIFECYCLE_STATES,
  GENERATION_COMPATIBILITY_STATES,
  GENERATING_PLAN_ACTIONS,
  isGeneratingPlanAction,
} from './generation-types.js';
export type {
  TestGenerationRequest,
  TestGenerationResult,
  TestGenerationProposal,
  TestGenerationMode,
  TestGenerationStatus,
  TestGenerationItemResult,
  TestGenerationSummary,
  TestGenerationCoverage,
  GenerationSemantics,
  AgentGenerationPackage,
  ProposedFileChange,
  StaticValidationResult,
  FrameworkGenerationCapability,
  BoundedGenerationProjection,
  GeneratingPlanAction,
} from './generation-types.js';

export { generateTests, TEST_GENERATION_NOTE, DEFAULT_GENERATOR_VERSION } from './generation.js';
export { assessTestGenerationCompatibility } from './generation-compatibility.js';
export {
  F10_7_FRAMEWORK_GENERATION_CAPABILITIES,
  getFrameworkGenerationCapability,
} from './generation-capability.js';
export {
  projectGenerationSummary,
  projectDeterministicProposals,
  projectAgentAssistedPackages,
  projectBlockedGenerationItems,
  projectProposedFileChanges,
  projectRequiredAssertions,
  projectStaticValidationFindings,
  projectFrameworkCapabilityMatrix,
  projectOmittedContextAndUnresolved,
} from './generation-projections.js';
export type { GenerationProjectionBounds } from './generation-projections.js';

export {
  buildGenerationScenarioRequest,
  GEN_PROJECT_ID,
  GEN_SOURCE_SNAPSHOT_ID,
  GEN_DOCS_SNAPSHOT_ID,
} from './generation-fixture.js';
export type { GenScenarioId } from './generation-fixture.js';

export { FROZEN_GENERATION_EXPECTATIONS } from './frozen-generation-expectations.js';
export type { FrozenGenerationScenarioId } from './frozen-generation-expectations.js';
export {
  evaluateGenerationResults,
  evaluateGenerationScenario,
  runAllFrozenGenerationScenarios,
} from './generation-evaluation.js';
export type {
  GenerationEvaluationReport,
  GenerationScenarioResult,
} from './generation-evaluation.js';
