/**
 * @fssync/intelligence — passive intelligence provider contracts and SARIF importer.
 *
 * Dependency direction (no cycles):
 *   @fssync/intelligence → @fssync/docs → @fssync/core
 *   @fssync/intelligence → @fssync/core (redaction)
 *
 * Does not own Living Documentation, Test Intelligence, dependency graph mutation,
 * MCP tools, or scanner execution. No public plugin SDK.
 */

export {
  DEFAULT_IMPORT_LIMITS,
  mergeImportLimits,
  type ImportLimits,
} from './limits.js';

export {
  assessProviderReadiness,
  SARIF_PROVIDER_CAPABILITY,
} from './readiness.js';

export {
  importSarifArtifact,
  importSarifArtifactDeterministic,
} from './sarif/import-sarif.js';

export { correlateLocation } from './sarif/correlate.js';

export {
  abortSarifPersistAfterTempWrite,
  loadSarifImportSnapshot,
  persistSarifImportSnapshot,
  sarifArtifactDir,
  sarifCurrentPath,
} from './persist.js';

export {
  formatSarifProjectionReport,
  projectSarifFindings,
} from './project.js';

export {
  isSarifImportSnapshot,
  validateSarifImportSnapshot,
} from './validate.js';

export {
  ANALYSIS_COMPLETENESS,
  ARTIFACT_AVAILABILITY,
  CLAIM_CLASSES,
  CORRELATION_OUTCOMES,
  FRESHNESS_STATES,
  INTELLIGENCE_SCHEMA_VERSION,
  LIFECYCLE_STAGES,
  PROVIDER_KINDS,
  PROVIDER_READINESS_FLAGS,
  SARIF_PROVIDER_ID,
  SARIF_PROVIDER_VERSION,
  type AnalysisCompleteness,
  type ArtifactAvailability,
  type ClaimClass,
  type CorrelationOutcome,
  type EntityCorrelationResult,
  type ExternalAnalysisRun,
  type FreshnessState,
  type LoadSarifResult,
  type NormalizedFinding,
  type NormalizedSeverity,
  type ProducerSeverity,
  type ProviderCapability,
  type ProviderDiagnostic,
  type ProviderIdentity,
  type ProviderInputArtifact,
  type ProviderKind,
  type ProviderReadiness,
  type ProviderReadinessFlag,
  type ResolvedSourceLocation,
  type ResultKind,
  type SarifFindingProjection,
  type SarifImportRequest,
  type SarifImportSnapshot,
  type SarifProjection,
  type SarifRule,
  type SarifTool,
  type SourceInventory,
  type SourceSpan,
  type SymbolSpanRef,
} from './types.js';
