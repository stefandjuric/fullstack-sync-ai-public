export {
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  DOCUMENTATION_SCHEMA_VERSION,
} from './schema-version.js';

export type {
  AnalysisCoverage,
  ApprovedRequirement,
  BusinessRuleCategory,
  BusinessRuleRecord,
  ConditionComparisonResult,
  ConfidenceLevel,
  DocumentationArtifact,
  DocumentationDiagnostic,
  DocumentationExecutionMetadata,
  DocumentationRelationship,
  DocumentationRelationshipKind,
  DocumentationRevisionPair,
  DocumentationSnapshot,
  DocumentationSnapshotIdentity,
  DriftCategory,
  DriftCategoryHint,
  DriftClassification,
  DriftEvidenceStrength,
  DriftFinding,
  DriftReport,
  DriftSeverity,
  EvidenceComparison,
  EvidenceDirectness,
  EvidenceFreshness,
  EvidenceKind,
  EvidenceReference,
  AssociationReviewStatus,
  FeatureCandidateStatus,
  FeatureContextProjection,
  FeatureDiscoveryAnchor,
  FeatureImpact,
  FeatureKind,
  FeatureMembershipKind,
  FeatureRecord,
  HumanDefinedFeatureInput,
  ObservationClassification,
  ObservationInventoryReconciliation,
  ObservationRelevanceKind,
  RelationshipOrigin,
  RequirementAssociationKind,
  RequirementAssociationOrigin,
  RequirementAssociationRecord,
  RequirementApprovalProvenance,
  RequirementImpact,
  RequirementStatus,
  RuleFeatureAssociation,
  SnapshotComparability,
  SourceSpanRef,
  StructuredCondition,
  TestReference,
  TraceabilityReport,
  TraceabilityRequirementReport,
  UnresolvedComparison,
} from './types.js';

export {
  ASSOCIATION_REVIEW_STATUSES,
  BUSINESS_RULE_CATEGORIES,
  CONDITION_COMPARISON_RESULTS,
  CONFIDENCE_LEVELS,
  DRIFT_CATEGORIES,
  DRIFT_CATEGORY_HINTS,
  DRIFT_CLASSIFICATIONS,
  DRIFT_EVIDENCE_STRENGTHS,
  DRIFT_SEVERITIES,
  EVIDENCE_DIRECTNESS,
  EVIDENCE_FRESHNESS,
  EVIDENCE_KINDS,
  FEATURE_CANDIDATE_STATUSES,
  FEATURE_KINDS,
  FEATURE_MEMBERSHIP_KINDS,
  OBSERVATION_CLASSIFICATIONS,
  OBSERVATION_RELEVANCE_KINDS,
  RELATIONSHIP_KINDS,
  RELATIONSHIP_ORIGINS,
  REQUIREMENT_ASSOCIATION_KINDS,
  REQUIREMENT_ASSOCIATION_ORIGINS,
  REQUIREMENT_STATUSES,
  SNAPSHOT_COMPARABILITY,
} from './types.js';

export {
  assertExplicitRequirementId,
  businessRuleLogicalId,
  conditionFingerprint,
  evidenceLogicalId,
  featureLogicalId,
  relationshipLogicalId,
  testLogicalId,
} from './identity.js';

export {
  DocumentationValidationError,
  documentationArtifactSchema,
  documentationSnapshotSchema,
  validateDocumentationArtifact,
  validateDocumentationSnapshot,
} from './validate.js';

export {
  createTempDocsRoot,
  loadDocumentationArtifactFile,
  mergeObservationsPreservingRequirements,
  parseDocumentationArtifact,
  serializeDocumentationArtifact,
  writeDocumentationArtifactFile,
} from './persist.js';

export { renderDocumentationMarkdown } from './render-markdown.js';

export {
  FIXTURE_PROJECT_ID,
  FIXTURE_SOURCE_SNAPSHOT_ID,
  buildFoundationFixtureArtifact,
} from './fixture.js';

export {
  extractBusinessRulesToDocumentation,
} from './extract/extract-business-rules.js';
export type {
  ExtractBusinessRulesOptions,
  ExtractBusinessRulesResult,
} from './extract/extract-business-rules.js';

export {
  evaluateExtractionAgainstFrozen,
  meetsAccuracyGates,
} from './extract/evaluate.js';
export type {
  ExtractionEvalMetrics,
  FrozenExpectation,
} from './extract/evaluate.js';

export {
  collectBackendRawObservations,
} from './extract/from-backend.js';
export {
  dedupeRuleBundles,
  normalizeBackendObservation,
  normalizeFrontendObservation,
} from './extract/normalize.js';
export type { BackendRawObservation, NormalizedRuleBundle } from './extract/normalize.js';

export {
  discoverFeaturesToDocumentation,
  getFeatureContextProjection,
} from './features/discover-features.js';
export type {
  DiscoverFeaturesOptions,
  FeatureDiscoveryResult,
} from './features/discover-features.js';

export {
  classifyObservationRelevance,
  applyRelevanceToRules,
  isBusinessOrientedRelevance,
  isTechnicalRelevance,
} from './features/relevance.js';

export {
  renderFeatureMarkdown,
  renderAllFeaturesMarkdown,
} from './features/render-feature-markdown.js';

export {
  evaluateFeatureDiscovery,
  meetsFeatureAccuracyGates,
} from './features/evaluate-features.js';
export type {
  FeatureEvalMetrics,
  FrozenAssociationExpectation,
  FrozenFeatureExpectation,
  FrozenFeatureEvalSpec,
} from './features/evaluate-features.js';

export { projectFeatureContext } from './features/feature-context.js';

export {
  addRequirementAssociation,
  approveRequirementRevision,
  createEmptyRequirementStore,
  createRequirementDraft,
  createRequirementRevision,
  defineHumanFeature,
  deprecateRequirement,
  inspectRequirementHistory,
  linkHumanFeatureToCandidate,
  mergeDiscoveryPreservingHumanDecisions,
  RequirementLifecycleError,
  reviewRequirementAssociation,
  supersedeRequirement,
  updateRequirementDraft,
  validateRequirementDraft,
} from './requirements/lifecycle.js';
export type { RequirementStore } from './requirements/lifecycle.js';

export {
  applySuggestionsAsProposed,
  suggestRequirementAssociations,
} from './requirements/suggest.js';
export type { RequirementAssociationSuggestion } from './requirements/suggest.js';

export {
  buildTraceabilityReport,
  renderTraceabilityReportMarkdown,
} from './requirements/traceability.js';

export {
  detectDocumentationDrift,
  renderDriftReportMarkdown,
} from './drift/detect-drift.js';
export {
  assessSnapshotCompatibility,
} from './drift/compatibility.js';
export type { CompatibilityAssessment } from './drift/compatibility.js';
export {
  compareOutcomes,
  compareRuleConditions,
  compareStructuredConditions,
} from './drift/compare-conditions.js';
export {
  matchBusinessRules,
} from './drift/match-rules.js';
export type { RuleMatch, RuleMatchKind } from './drift/match-rules.js';

export {
  DOCUMENTATION_UPDATE_SCHEMA_VERSION,
  INVALIDATION_REASONS,
  DOCUMENTATION_UPDATE_MODES,
  UPDATE_COMPLETENESS,
  ANALYZER_EXECUTION_SCOPES,
  DOCUMENTATION_REGENERATION_KINDS,
  buildSourceInventory,
  detectDocumentationSourceChanges,
  buildAffectedDocumentationScope,
  evidenceIsFresh,
  retargetFreshEvidence,
  verifyReusableRecords,
  mergeIncrementalObservations,
  planDocumentationUpdate,
  executeDocumentationUpdate,
  inventoryFileHashes,
  compareDocumentationSemanticEquivalence,
  assertArtifactUnchanged,
  DocumentationUpdatePersistenceError,
  persistDocumentationUpdate,
  writeInterruptedUpdateTemp,
} from './incremental/index.js';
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
  DetectSourceChangesOptions,
  BuildAffectedScopeOptions,
  EvidenceFreshnessInput,
  EvidenceFreshnessResult,
  AnalysisCompleteness,
  MergeObservationsInput,
  MergeObservationsResult,
  PlanDocumentationUpdateOptions,
  PlanDocumentationUpdateResult,
  ExecuteDocumentationUpdateOptions,
  PersistDocumentationUpdateOptions,
} from './incremental/index.js';
