export {
  DOCUMENTATION_UPDATE_SCHEMA_VERSION,
  INVALIDATION_REASONS,
  DOCUMENTATION_UPDATE_MODES,
  UPDATE_COMPLETENESS,
  ANALYZER_EXECUTION_SCOPES,
  DOCUMENTATION_REGENERATION_KINDS,
} from './types.js';
export type {
  AnalyzerExecutionScope,
  AffectedDocumentationScope,
  DocumentationChangeSet,
  DocumentationRegenerationKind,
  DocumentationUpdateMode,
  DocumentationUpdatePlan,
  DocumentationUpdateResult,
  IncrementalEquivalenceReport,
  InvalidationReason,
  ReusedRecord,
  SourceFileFingerprint,
  SourceInventory,
  UpdateCompleteness,
  UpdateDiagnostic,
  UpdateExecutionMetrics,
  RenamedSourceFile,
} from './types.js';

export {
  buildSourceInventory,
  detectDocumentationSourceChanges,
} from './change-detection.js';
export type { DetectSourceChangesOptions } from './change-detection.js';

export { buildAffectedDocumentationScope } from './impact.js';
export type { BuildAffectedScopeOptions } from './impact.js';

export {
  evidenceIsFresh,
  retargetFreshEvidence,
  verifyReusableRecords,
} from './freshness.js';
export type { EvidenceFreshnessInput, EvidenceFreshnessResult } from './freshness.js';

export { mergeIncrementalObservations } from './merge-observations.js';
export type {
  AnalysisCompleteness,
  MergeObservationsInput,
  MergeObservationsResult,
} from './merge-observations.js';

export { planDocumentationUpdate } from './plan.js';
export type {
  PlanDocumentationUpdateOptions,
  PlanDocumentationUpdateResult,
} from './plan.js';

export {
  executeDocumentationUpdate,
  inventoryFileHashes,
} from './execute.js';
export type { ExecuteDocumentationUpdateOptions } from './execute.js';

export { compareDocumentationSemanticEquivalence } from './equivalence.js';

export {
  assertArtifactUnchanged,
  DocumentationUpdatePersistenceError,
  persistDocumentationUpdate,
  serializeDocumentationArtifact,
  writeInterruptedUpdateTemp,
} from './persist-update.js';
export type { PersistDocumentationUpdateOptions } from './persist-update.js';
