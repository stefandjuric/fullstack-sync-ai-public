export {
  DEFAULT_EXECUTION_ENGINE_VERSION,
  TEST_EXECUTION_SCHEMA_VERSION,
} from './schema-version.js';

export type {
  ExecutionBudgetUsage,
  ExecutionEnvironmentDescriptor,
  ExecutionEvidenceReference,
  ExecutionFrameworkId,
  ExecutionIsolationCapabilities,
  ExecutionLifecycleState,
  ExecutionMode,
  ExecutionResourceLimits,
  FailureClassificationCode,
  IsolationControlAssessment,
  IsolationControlStatus,
  MutationCandidate,
  MutationEffectivenessSummary,
  MutationExecutionResult,
  MutationOperator,
  MutationOutcome,
  NetworkPolicy,
  ProcessExecutionResult,
  ProposedExecutionChange,
  QualityDimensionObservation,
  QualityRecommendation,
  QualityRecommendationCode,
  RuntimeTestResult,
  StabilityAttemptRecord,
  StabilityClassification,
  StabilityEvaluationResult,
  StructuredRunnerReport,
  TestCompilationDiagnostic,
  TestCompilationResult,
  TestExecutionAttempt,
  TestExecutionAuthorization,
  TestExecutionRequest,
  TestExecutionRun,
  TestFailureClassification,
  TestOutcome,
  TestQualityReport,
  WorkspaceFileManifestEntry,
  ExecutionDiagnostic,
} from './types.js';

export {
  DEFAULT_EXECUTION_RESOURCE_LIMITS,
  EXECUTION_FRAMEWORKS,
  EXECUTION_LIFECYCLE_STATES,
  EXECUTION_MODES,
  FAILURE_CLASSIFICATIONS,
  ISOLATION_CONTROL_STATUSES,
  MUTATION_OPERATORS,
  MUTATION_OUTCOMES,
  NETWORK_POLICIES,
  QUALITY_RECOMMENDATIONS,
  STABILITY_CLASSIFICATIONS,
  TEST_OUTCOMES,
} from './types.js';

export {
  createAuthorization,
  ExecutionAuthorizationError,
  isImplicitAuthorizationAttempt,
  validateExecutionAuthorization,
  assertAuthorizationCoversRequest,
} from './authorization.js';

export {
  assessIsolationCapabilities,
  requireIsolationForMode,
  PREFERRED_IMAGES,
} from './isolation.js';

export {
  assessRelativePath,
  detectSymlinkEscape,
  isApplicationSourcePath,
  resolveInsideRoot,
} from './path-safety.js';

export { contentHash, fnv1aHash } from './hash.js';

export {
  applyProposalInWorkspace,
  buildManifestFromDirectory,
  createDisposableWorkspaceRoot,
  prepareDisposableWorkspace,
  verifyOriginalSourceIntegrity,
  WorkspaceError,
} from './workspace.js';

export {
  ALLOWED_EXECUTABLE_KINDS,
  ProcessAdapterError,
  redactSensitiveText,
  resolveAllowlistedExecutable,
  runAllowlistedProcess,
  sanitizeExecutionEnv,
} from './process-adapter.js';

export { ExecutionBudgetError, ExecutionBudgetTracker } from './budgets.js';

export {
  F10_8_RUNNER_CAPABILITY_MATRIX,
  getRunnerCapability,
} from './capability-matrix.js';
export type { CapabilityLevel, RunnerCapabilityRow } from './capability-matrix.js';

export { ingestTrx, ingestVitestJson, mapRuntimeToStaticIds } from './results-ingest.js';

export {
  emptyCompilationNotAttempted,
  validateTypeScriptCompilation,
} from './compilation.js';

export { classifyExecutionFailures } from './failure-classification.js';

export {
  applyMutationInWorkspace,
  applyMutationToContent,
  classifyMutationOutcome,
  selectTypeScriptMutationCandidates,
  summarizeMutationResults,
} from './mutation.js';

export { buildStabilityAttempt, classifyStability } from './stability.js';

export { buildTestQualityReport } from './quality.js';

export {
  discoverQuantityMutations,
  executeAuthorizedTests,
} from './execute.js';

export {
  projectAuthorizationIsolationStatus,
  projectCompilationResults,
  projectEvidenceReferences,
  projectExecutionSummary,
  projectFailureClassifications,
  projectMutationSummary,
  projectQualityFindings,
  projectStabilityObservations,
  projectTestOutcomes,
} from './projections.js';

export {
  createTempExecutionRoot,
  serializeExecutionRun,
  writeExecutionRunFile,
} from './persist.js';

export {
  FROZEN_EXECUTION_EXPECTATIONS,
  evaluateFrozenExecutionScenarios,
} from './execution-evaluation.js';
export type { ExecutionEvaluationReport } from './execution-evaluation.js';

/**
 * Passive report-reader surface also available via `@fssync/test-execution/passive`.
 * Prefer the `/passive` entry from MCP so process-execution modules are not pulled.
 */
export {
  PassiveExecutionReportError,
  loadExecutionRunFile,
  projectPassiveQualityView,
  validatePassiveExecutionRun,
} from './passive.js';
