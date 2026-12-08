export {
  CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  DEFAULT_ASSOCIATIONS_RELATIVE_PATH,
  DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  DEFAULT_LIFECYCLE_MANIFEST_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
  OPTIONAL_EXECUTION_RELATIVE_PATH,
  OPTIONAL_GAP_RELATIVE_PATH,
  OPTIONAL_GENERATION_RELATIVE_PATH,
  OPTIONAL_IMPACT_RELATIVE_PATH,
  OPTIONAL_PLAN_RELATIVE_PATH,
  isPathInsideRoot,
  resolveContainedPath,
  resolveUnderProject,
  toProjectRelative,
} from './paths.js';

export type {
  ArtifactAvailability,
  ArtifactKind,
  ArtifactStatusEntry,
  IntelligenceStage,
  LifecycleManifest,
  LifecycleRefreshMetrics,
  LifecycleRefreshResult,
  LifecycleStatusReport,
} from './types.js';

export {
  ARTIFACT_AVAILABILITY_STATES,
  ARTIFACT_KINDS,
  INTELLIGENCE_STAGES,
} from './types.js';

export {
  deriveProjectId,
  inspectLifecycleStatus,
  renderLifecycleStatusConsole,
} from './status.js';
export type { InspectLifecycleStatusOptions } from './status.js';

export {
  refreshLifecycleArtifacts,
  renderLifecycleRefreshConsole,
} from './refresh.js';
export type { RefreshLifecycleOptions } from './refresh.js';

export {
  INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
  assessIncrementalCapabilities,
  executeIncrementalRefreshExperiment,
  planIncrementalRefresh,
} from './incremental-analysis.js';
export type {
  AnalyzerCapabilityEntry,
  ExecuteIncrementalRefreshOptions,
  IncrementalCapabilityAudit,
  IncrementalInvalidationPlan,
  IncrementalRefreshExecutionResult,
  IncrementalRefreshScope,
  PlanIncrementalRefreshOptions,
} from './incremental-analysis.js';
