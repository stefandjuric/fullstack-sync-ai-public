/**
 * @fssync/intelligence — passive intelligence provider contracts, SARIF importer,
 * SAP CAP CSN passive importer, F14.4 cross-provider correlation, F14.5
 * provider discovery / lifecycle readiness, F14.5.1 OData metadata importer,
 * F14.6 incremental intelligence orchestration, and F15-R2 external MCP
 * foundation (SNAPSHOT SAP CAP docs acquisition; no production MCP tool registry).
 *
 * Dependency direction (no cycles):
 *   @fssync/intelligence → @fssync/docs → @fssync/core
 *   @fssync/intelligence → @fssync/core (redaction)
 *
 * Does not own Living Documentation, Test Intelligence, dependency graph mutation,
 * or scanner execution. No public plugin SDK. Does not invoke cds.
 * External SAP CAP MCP is an optional provisioned executable — not a package dependency.
 * F14.6 does not claim analyzer-level file-scoped incremental execution.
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
  importODataArtifact,
  importODataArtifactDeterministic,
} from './odata/import-odata.js';

export { importODataArtifacts } from './odata/import-multi.js';

export {
  abortODataPersistAfterTempWrite,
  buildODataArtifactInventory,
  deselectODataArtifactsNotIn,
  isODataArtifactInventory,
  loadODataArtifactInventory,
  loadODataImportSnapshot,
  odataArtifactDir,
  odataArtifactIdForPath,
  odataArtifactSnapshotPath,
  odataCurrentPath,
  odataInventoryPath,
  persistODataArtifactInventory,
  persistODataImportSnapshot,
} from './odata/persist.js';

export {
  formatODataProjectionReport,
  projectODataModel,
} from './odata/project.js';

export {
  isODataImportSnapshot,
  validateODataImportSnapshot,
} from './odata/validate.js';

export { scanXmlSecurity } from './odata/security.js';

export {
  DEFAULT_ODATA_IMPORT_LIMITS,
  ODATA_DEFINITION_KINDS,
  ODATA_INVENTORY_PROVIDER_VERSION,
  ODATA_INVENTORY_SCHEMA_VERSION,
  ODATA_METADATA_VERSIONS,
  ODATA_PROVIDER_ID,
  ODATA_PROVIDER_VERSION,
  ODATA_RELATIONSHIP_TYPES,
  ODATA_SCHEMA_VERSION,
  type LoadODataInventoryResult,
  type LoadODataResult,
  type ODataArtifactInventory,
  type ODataArtifactInventoryEntry,
  type ODataDefinition,
  type ODataDefinitionKind,
  type ODataImportLimits,
  type ODataImportRequest,
  type ODataImportSnapshot,
  type ODataMetadataVersion,
  type ODataMultiImportRequest,
  type ODataMultiImportResult,
  type ODataOperation,
  type ODataProjection,
  type ODataRelationship,
  type ODataRelationshipType,
  type ODataUnsupportedEntry,
} from './odata/types.js';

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
  buildCdsSourceIndex,
  findIndexedCandidates,
} from './csn/cds-source-index.js';
export type {
  BuildCdsSourceIndexOptions,
  CdsIndexDeclarationKind,
  CdsIndexedDeclaration,
  CdsSourceIndex,
} from './csn/cds-source-index.js';

export {
  enrichCsnSnapshotLocations,
  verifyDeclarationLocation,
} from './csn/source-location.js';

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
  contributionsFromCdsIndex,
  resolveCsnLineage,
  CSN_LINEAGE_MAX_EDGES,
  CSN_LINEAGE_MAX_INCLUDE_DEPTH,
  CSN_LINEAGE_MAX_PROJECTION_CHAIN,
} from './csn/lineage.js';

export {
  isCsnImportSnapshot,
  validateCsnImportSnapshot,
} from './csn/validate.js';

export {
  annotationAllowed,
  defaultAnnotationAllowlist,
} from './csn/annotations.js';

export {
  correlateProviders,
  correlateProvidersDeterministic,
} from './correlation/engine.js';

export {
  abortCorrelationPersistAfterTempWrite,
  correlationArtifactDir,
  correlationCurrentPath,
  loadCorrelationSnapshot,
  persistCorrelationSnapshot,
} from './correlation/persist.js';

export {
  formatCorrelationProjectionReport,
  projectCorrelation,
} from './correlation/project.js';

export {
  isCorrelationSnapshot,
  validateCorrelationSnapshot,
} from './correlation/validate.js';

export {
  CORRELATION_MATCH_MECHANISMS,
  CORRELATION_PROVIDER_ID,
  CORRELATION_PROVIDER_VERSION,
  CORRELATION_RELATIONSHIP_TYPES,
  CORRELATION_SCHEMA_VERSION,
  DEFAULT_CORRELATION_LIMITS,
  type CorrelateProvidersRequest,
  type CorrelationLimits,
  type CorrelationMatchMechanism,
  type CorrelationProjection,
  type CorrelationRecord,
  type CorrelationRelationshipType,
  type CorrelationSnapshot,
  type CorrelationStatistics,
  type DocumentationTargetRef,
  type HandlerSymbolCandidate,
  type LoadCorrelationResult,
  type OpenApiOperationRef,
  type ProviderSnapshotRef,
  type TestSubjectHint,
} from './correlation/types.js';

export {
  assessProviderLifecycle,
  assessProviderLifecycleDeterministic,
} from './lifecycle/engine.js';

export {
  PROVIDER_READINESS_CATALOG,
  catalogEntry,
} from './lifecycle/catalog.js';

export {
  DEFAULT_DISCOVERY_ROOTS,
  detectArtifactByFilename,
  discoverProviderArtifacts,
  refineConfidenceWithContentHint,
} from './lifecycle/discover.js';

export {
  applyCandidateFingerprintDrift,
  assessCorrelationFreshness,
  loadCsnSnapshotStatus,
  loadODataSnapshotStatus,
  loadSarifSnapshotStatus,
} from './lifecycle/freshness.js';

export { buildProviderLifecyclePlan } from './lifecycle/plan.js';

export {
  buildProviderReadinessRecords,
  staticCatalogProjection,
} from './lifecycle/readiness.js';

export {
  abortLifecyclePersistAfterTempWrite,
  lifecycleArtifactDir,
  lifecycleCurrentPath,
  loadProviderLifecycleStatus,
  persistProviderLifecycleStatus,
} from './lifecycle/persist.js';

export {
  formatLifecycleProjectionReport,
  projectProviderLifecycle,
} from './lifecycle/project.js';

export {
  isProviderLifecycleStatus,
  validateProviderLifecycleStatus,
} from './lifecycle/validate.js';

export {
  ARTIFACT_CANDIDATE_KINDS,
  CANDIDATE_ORIGINS,
  CONFIGURATION_STATUSES,
  DEFAULT_DISCOVERY_LIMITS,
  DETECTION_CONFIDENCES,
  IMPLEMENTATION_STATUSES,
  LIFECYCLE_ARTIFACT_ID,
  LIFECYCLE_ARTIFACT_VERSION,
  LIFECYCLE_PLAN_ACTIONS,
  LIFECYCLE_PROVIDER_IDS,
  LIFECYCLE_SCHEMA_VERSION,
  PROVIDER_LIFECYCLE_STATES,
  STAGE_SIGNAL_STATUSES,
  type ArtifactCandidate,
  type ArtifactCandidateKind,
  type AssessProviderLifecycleRequest,
  type ConfigurationStatus,
  type CorrelationFreshnessStatus,
  type DetectionConfidence,
  type DiscoveryLimits,
  type DiscoveryStats,
  type ImplementationStatus,
  type LifecyclePlanAction,
  type LifecycleProviderId,
  type LoadLifecycleResult,
  type ProviderLifecycleConfig,
  type ProviderLifecyclePlan,
  type ProviderLifecycleProjection,
  type ProviderLifecycleState,
  type ProviderLifecycleStatus,
  type ProviderReadinessRecord,
  type ProviderSnapshotStatus,
  type StageSignalStatus,
} from './lifecycle/types.js';

export {
  refreshIncrementalIntelligence,
  refreshIncrementalIntelligenceDeterministic,
} from './orchestration/execute.js';

export {
  resolveODataArtifacts,
  resolveProviderArtifact,
} from './orchestration/resolve-candidates.js';

export {
  EXECUTABLE_PASSIVE_PROVIDERS,
  PROVIDER_ORCHESTRATION_DEPENDENCIES,
  dependenciesFor,
  isExecutablePassiveProvider,
} from './orchestration/dependencies.js';

export {
  formatIncrementalRefreshReport,
  projectIncrementalRefresh,
} from './orchestration/project.js';

export {
  isIncrementalRefreshResult,
  validateIncrementalRefreshResult,
} from './orchestration/validate.js';

export {
  GENERATION_CONSISTENCY,
  ORCHESTRATION_ARTIFACT_ID,
  ORCHESTRATION_ARTIFACT_VERSION,
  ORCHESTRATION_SCHEMA_VERSION,
  REFRESH_ACTIONS,
  REFRESH_EXECUTION_STATUSES,
  type GenerationConsistency,
  type IncrementalRefreshProjection,
  type IncrementalRefreshRequest,
  type IncrementalRefreshResult,
  type ProviderDependencyEdge,
  type ProviderRefreshActionResult,
  type RefreshAction,
  type RefreshExecutionStatus,
  type RefreshInvocationCounts,
} from './orchestration/types.js';

export {
  CSN_DEFINITION_KINDS,
  CSN_ELEMENT_ORIGIN_KINDS,
  CSN_LINEAGE_KINDS,
  CSN_LINEAGE_RESOLUTIONS,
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
  type CsnElementOrigin,
  type CsnElementOriginKind,
  type CsnImportLimits,
  type CsnImportRequest,
  type CsnImportSnapshot,
  type CsnLineageEdge,
  type CsnLineageEdgeProjection,
  type CsnLineageKind,
  type CsnLineageResolution,
  type CsnModelIdentity,
  type CsnOperation,
  type CsnParameter,
  type CsnProjection,
  type CsnProjectionColumn,
  type CsnRelationship,
  type CsnRelationshipProjection,
  type CsnRelationshipType,
  type CsnUnsupportedEntry,
  type LoadCsnResult,
} from './csn/types.js';

export type {
  SourceLocationEnrichment,
  VerifyDeclarationLocationRequest,
  VerifyDeclarationLocationResult,
} from './csn/source-location.js';

export * from './external-mcp/index.js';

export {
  ANALYSIS_COMPLETENESS,
  ARTIFACT_AVAILABILITY,
  CLAIM_CLASSES,
  CORRELATION_OUTCOMES,
  FRESHNESS_STATES,
  INTELLIGENCE_SCHEMA_VERSION,
  LIFECYCLE_STAGES,
  LOCATION_CONFIDENCE,
  LOCATION_FRESHNESS,
  LOCATION_ORIGINS,
  PROVIDER_KINDS,
  PROVIDER_READINESS_FLAGS,
  SPAN_COMPLETENESS,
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
  type LocationConfidence,
  type LocationFreshness,
  type LocationOrigin,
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
  type SourceLocationCandidate,
  type ResultKind,
  type SarifFindingProjection,
  type SarifImportRequest,
  type SarifImportSnapshot,
  type SarifProjection,
  type SarifRule,
  type SarifTool,
  type SourceInventory,
  type SourceSpan,
  type SpanCompleteness,
  type SymbolSpanRef,
} from './types.js';
export * from './cap-handlers/index.js';
