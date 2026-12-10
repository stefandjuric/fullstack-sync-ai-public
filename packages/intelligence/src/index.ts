/**
 * @fssync/intelligence — passive intelligence provider contracts, SARIF importer,
 * and SAP CAP CSN passive importer.
 *
 * Dependency direction (no cycles):
 *   @fssync/intelligence → @fssync/docs → @fssync/core
 *   @fssync/intelligence → @fssync/core (redaction)
 *
 * Does not own Living Documentation, Test Intelligence, dependency graph mutation,
 * MCP tools, or scanner execution. No public plugin SDK. Does not invoke cds.
 */

export {
  DEFAULT_IMPORT_LIMITS,
  mergeImportLimits,
  type ImportLimits,
} from './limits.js';

export {
  assessCsnProviderReadiness,
  assessProviderReadiness,
  CSN_PROVIDER_CAPABILITY,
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
  importCsnArtifact,
  importCsnArtifactDeterministic,
} from './csn/import-csn.js';

export {
  abortCsnPersistAfterTempWrite,
  csnArtifactDir,
  csnCurrentPath,
  loadCsnImportSnapshot,
  persistCsnImportSnapshot,
} from './csn/persist.js';

export {
  formatCsnProjectionReport,
  projectCsnModel,
} from './csn/project.js';

export {
  isCsnImportSnapshot,
  validateCsnImportSnapshot,
} from './csn/validate.js';

export {
  annotationAllowed,
  defaultAnnotationAllowlist,
} from './csn/annotations.js';

export {
  CSN_DEFINITION_KINDS,
  CSN_PROVIDER_ID,
  CSN_PROVIDER_VERSION,
  CSN_RELATIONSHIP_TYPES,
  CSN_SCHEMA_VERSION,
  DEFAULT_CSN_ANNOTATION_ALLOWLIST,
  type CsnAnnotationValue,
  type CsnCardinality,
  type CsnCorrelationHooks,
  type CsnDefinition,
  type CsnDefinitionKind,
  type CsnDefinitionProjection,
  type CsnElement,
  type CsnImportLimits,
  type CsnImportRequest,
  type CsnImportSnapshot,
  type CsnModelIdentity,
  type CsnOperation,
  type CsnParameter,
  type CsnProjection,
  type CsnRelationship,
  type CsnRelationshipProjection,
  type CsnRelationshipType,
  type CsnUnsupportedEntry,
  type LoadCsnResult,
} from './csn/types.js';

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
