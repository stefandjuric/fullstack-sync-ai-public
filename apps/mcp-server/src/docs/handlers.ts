import {
  detectDocumentationDrift,
  isBusinessOrientedRelevance,
  isTechnicalRelevance,
  projectFeatureContext,
  type BusinessRuleRecord,
  type DriftReport,
  type FeatureRecord,
  type RequirementAssociationRecord,
} from '@fssync/docs';
import { DocumentationToolError } from './errors.js';
import {
  loadDocumentationBundle,
  loadOptionalBaseline,
  loadOptionalDriftReport,
  type LoadedDocumentation,
  type ResolveDocsPathsInput,
} from './load.js';
import { packDocumentationPayload } from './pack.js';

export interface DocsToolCommonInput extends ResolveDocsPathsInput {
  readonly characterBudget?: number;
}

function pack(
  payload: Record<string, unknown>,
  characterBudget: number | undefined,
  shrinkableArrays: readonly string[],
): Record<string, unknown> {
  return packDocumentationPayload(payload, {
    characterBudget,
    shrinkableArrays,
    requiredKeys: ['ok', 'status', 'identity', 'diagnostics', 'freshness', 'analysisLimitations'],
  }).payload;
}

function identityOf(loaded: LoadedDocumentation): Record<string, unknown> {
  return {
    projectId: loaded.snapshot.identity.projectId,
    projectName: loaded.snapshot.identity.projectName,
    sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
    sourceSnapshotContentHash: loaded.snapshot.identity.sourceSnapshotContentHash,
    documentationRevision: loaded.snapshot.documentationRevision,
    schemaVersion: loaded.snapshot.schemaVersion,
    graphSchemaVersion: loaded.snapshot.identity.graphSchemaVersion,
    analyzerVersions: loaded.snapshot.identity.analyzerVersions,
    artifactPath: loaded.artifactPath,
  };
}

function featureSummary(feature: FeatureRecord, snapshotRules: readonly BusinessRuleRecord[]) {
  const rules = snapshotRules.filter((r) => feature.businessRuleIds.includes(r.id));
  const businessOrientedCount = rules.filter(
    (r) => r.relevance && isBusinessOrientedRelevance(r.relevance),
  ).length;
  const technicalCount = rules.filter((r) => r.relevance && isTechnicalRelevance(r.relevance)).length;
  const apiOperations = feature.apiOperations ?? [];
  // Compact inventory: omit empty/redundant fields to improve pack density under budgets.
  return {
    id: feature.id,
    name: feature.name,
    candidateStatus: feature.candidateStatus ?? 'discovered-candidate',
    featureKind: feature.featureKind,
    ...(feature.parentFeatureId ? { parentFeatureId: feature.parentFeatureId } : {}),
    ...(feature.domain ? { domain: feature.domain } : {}),
    ...(apiOperations.length > 0 ? { apiOperations } : {}),
    businessOrientedObservationCount: businessOrientedCount,
    technicalObservationCount: technicalCount,
    requirementAssociationCount: feature.requirementIds.length,
    humanApprovedBoundary: feature.candidateStatus === 'human-defined',
  };
}

export function handleListFeatures(input: DocsToolCommonInput & {
  readonly featureId?: string;
  readonly nameContains?: string;
  readonly featureGroupId?: string;
  readonly candidateStatus?: 'discovered-candidate' | 'human-defined';
  readonly apiOperation?: string;
  readonly domain?: string;
  readonly scopeContains?: string;
  readonly offset?: number;
  readonly limit?: number;
}): Record<string, unknown> {
  const loaded = loadDocumentationBundle(input);
  let features = [...loaded.snapshot.features];

  if (input.featureId) features = features.filter((f) => f.id === input.featureId);
  if (input.nameContains) {
    const q = input.nameContains.toLowerCase();
    features = features.filter((f) => f.name.toLowerCase().includes(q));
  }
  if (input.featureGroupId) {
    features = features.filter(
      (f) => f.parentFeatureId === input.featureGroupId || f.id === input.featureGroupId,
    );
  }
  if (input.candidateStatus) {
    features = features.filter((f) => (f.candidateStatus ?? 'discovered-candidate') === input.candidateStatus);
  }
  if (input.apiOperation) {
    features = features.filter((f) => (f.apiOperations ?? []).includes(input.apiOperation!));
  }
  if (input.domain) features = features.filter((f) => f.domain === input.domain);
  if (input.scopeContains) {
    const q = input.scopeContains.toLowerCase();
    features = features.filter((f) => (f.scope ?? '').toLowerCase().includes(q));
  }

  // Stable human-oriented order (name, then id). Do not hardcode domain feature priority.
  features.sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const page = features
    .slice(offset, offset + limit)
    .map((f) => featureSummary(f, loaded.snapshot.businessRules));

  // First pack to learn how many inventory rows fit under the budget.
  const probe = pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      total: features.length,
      returned: page.length,
      offset,
      limit,
      nextOffset: offset + page.length,
      hasMore: offset + page.length < features.length,
      truncated: offset + page.length < features.length,
      omittedCount: Math.max(0, features.length - page.length),
      discoveryHints: [],
      features: page,
      diagnostics: [
        {
          code: 'FEATURE_CANDIDATES_NOT_APPROVED',
          severity: 'info',
          message:
            'Discovered feature candidates are not human-approved boundaries unless candidateStatus is human-defined.',
        },
      ],
      analysisLimitations: loaded.snapshot.analysisLimitations,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['features', 'analysisLimitations', 'freshnessNotes', 'diagnostics', 'discoveryHints'],
  );

  const fittedFeatures = Array.isArray(probe.features) ? probe.features : page;
  const fitted = fittedFeatures.length;
  const inventoryRemaining = Math.max(0, features.length - (offset + fitted));
  const truncated = inventoryRemaining > 0 || fitted < page.length;
  const discoveryHints = truncated
    ? [
        'Listing is incomplete under the current characterBudget/limit.',
        'Continue with offset=nextOffset for the next page, or filter with apiOperation / nameContains / featureId.',
      ]
    : [];

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      total: features.length,
      returned: fitted,
      offset,
      limit,
      nextOffset: offset + fitted,
      hasMore: inventoryRemaining > 0,
      truncated,
      omittedCount: inventoryRemaining + Math.max(0, page.length - fitted),
      discoveryHints,
      features: fittedFeatures,
      diagnostics: [
        {
          code: 'FEATURE_CANDIDATES_NOT_APPROVED',
          severity: 'info',
          message:
            'Discovered feature candidates are not human-approved boundaries unless candidateStatus is human-defined.',
        },
      ],
      analysisLimitations: loaded.snapshot.analysisLimitations,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['features', 'analysisLimitations', 'freshnessNotes', 'diagnostics', 'discoveryHints'],
  );
}

export function handleGetFeatureContext(input: DocsToolCommonInput & {
  readonly featureId?: string;
  readonly featureName?: string;
  readonly view?: 'summary' | 'detailed';
}): Record<string, unknown> {
  const loaded = loadDocumentationBundle(input);
  const view = input.view ?? 'summary';
  const matches = resolveFeatures(loaded.snapshot.features, input.featureId, input.featureName);

  if (matches.length === 0) {
    throw new DocumentationToolError(
      'UNKNOWN_FEATURE',
      `No feature matches featureId=${input.featureId ?? '(none)'} featureName=${input.featureName ?? '(none)'}.`,
    );
  }
  if (matches.length > 1) {
    return pack(
      {
        ok: false,
        status: 'ambiguous',
        code: 'AMBIGUOUS_FEATURE',
        freshness: loaded.freshness,
        identity: identityOf(loaded),
        message: 'Multiple features match; refine featureId or featureName.',
        candidates: matches.slice(0, 20).map((f) => ({
          id: f.id,
          name: f.name,
          candidateStatus: f.candidateStatus,
          apiOperations: f.apiOperations ?? [],
        })),
        diagnostics: [
          {
            code: 'AMBIGUOUS_FEATURE',
            severity: 'error',
            message: 'Refusing to choose an arbitrary feature.',
          },
        ],
        analysisLimitations: loaded.snapshot.analysisLimitations,
      },
      input.characterBudget,
      ['candidates', 'analysisLimitations', 'diagnostics'],
    );
  }

  const feature = matches[0]!;
  const projection = projectFeatureContext(loaded.snapshot, feature.id, view);
  const associations = loaded.associations.filter(
    (a) =>
      a.targetId === feature.id ||
      feature.requirementIds.includes(a.requirementId) ||
      feature.businessRuleIds.includes(a.targetId),
  );

  const rulesById = new Map(loaded.snapshot.businessRules.map((r) => [r.id, r]));
  const businessRules = projection.businessOrientedRuleIds
    .map((id) => rulesById.get(id))
    .filter(Boolean)
    .map((r) => publicRule(r!, loaded));
  const technicalRules =
    view === 'detailed'
      ? projection.technicalObservationIds
          .map((id) => rulesById.get(id))
          .filter(Boolean)
          .map((r) => publicRule(r!, loaded))
      : [];

  const requirements = loaded.snapshot.requirements.filter((r) =>
    projection.requirementIds.includes(r.id),
  );
  const tests = loaded.snapshot.tests.filter((t) => projection.testIds.includes(t.id));
  const evidence = loaded.snapshot.evidence.filter((e) => projection.evidenceIds.includes(e.id));

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      view,
      feature: {
        id: feature.id,
        name: feature.name,
        description: feature.description,
        candidateStatus: feature.candidateStatus,
        featureKind: feature.featureKind,
        parentFeatureId: feature.parentFeatureId,
        domain: feature.domain,
        module: feature.module,
        scope: feature.scope,
        actors: feature.actors,
        entryPoints: feature.entryPoints,
        apiOperations: feature.apiOperations,
        frontendSymbolRefs: feature.frontendSymbolRefs,
        backendSymbolRefs: feature.backendSymbolRefs,
        dtoRefs: feature.dtoRefs,
        persistenceRefs: feature.persistenceRefs,
        sharedDependencyRefs: feature.sharedDependencyRefs,
        discoveryAnchorIds: feature.discoveryAnchorIds,
        discoveryReasons: feature.discoveryReasons,
        exclusions: feature.exclusions,
        humanApprovedBoundary: feature.candidateStatus === 'human-defined',
      },
      graphNodeIds: projection.graphNodeIds,
      apiOperations: projection.apiOperations,
      businessOrientedRules: businessRules,
      technicalObservations: technicalRules,
      requirements: requirements.map(publicRequirement),
      associations: associations.map(publicAssociation),
      tests: tests.map((t) => ({
        id: t.id,
        file: t.file,
        symbolName: t.symbolName,
        coverageClaim: t.coverageClaim,
        requirementIds: t.requirementIds,
      })),
      evidence: evidence.map(publicEvidence),
      unresolvedRelationshipNotes: projection.unresolvedRelationshipNotes,
      omitted: projection.omitted,
      provenanceNotes: projection.provenanceNotes,
      diagnostics: [
        {
          code: 'SHARED_DEPS_NOT_EXCLUSIVE',
          severity: 'info',
          message:
            'Related symbols and shared dependencies are not exclusive feature ownership claims.',
        },
      ],
      analysisLimitations: [
        ...loaded.snapshot.analysisLimitations,
        ...projection.provenanceNotes,
      ],
      freshnessNotes: loaded.freshnessNotes,
      satisfactionClaim: 'unverified',
      verificationClaim: 'unverified',
    },
    input.characterBudget,
    [
      'technicalObservations',
      'businessOrientedRules',
      'evidence',
      'associations',
      'tests',
      'analysisLimitations',
    ],
  );
}

export function handleGetBusinessRules(input: DocsToolCommonInput & {
  readonly featureId?: string;
  readonly ruleId?: string;
  readonly apiOperation?: string;
  readonly symbolName?: string;
  readonly layer?: 'frontend' | 'backend' | 'any';
  readonly category?: string;
  readonly relevance?: 'business' | 'technical' | 'any';
  readonly observationClassification?: string;
  readonly associationStatus?: 'assigned' | 'unassigned' | 'any';
  readonly includeTechnical?: boolean;
  readonly offset?: number;
  readonly limit?: number;
}): Record<string, unknown> {
  const loaded = loadDocumentationBundle(input);
  const relevanceMode = input.relevance ?? (input.includeTechnical ? 'any' : 'business');
  let rules = [...loaded.snapshot.businessRules];

  if (input.ruleId) rules = rules.filter((r) => r.id === input.ruleId);
  if (input.featureId) {
    const feature = loaded.snapshot.features.find((f) => f.id === input.featureId);
    if (!feature) {
      throw new DocumentationToolError('UNKNOWN_FEATURE', `Unknown featureId: ${input.featureId}`);
    }
    rules = rules.filter(
      (r) => feature.businessRuleIds.includes(r.id) || r.featureIds.includes(feature.id),
    );
  }
  if (input.category) rules = rules.filter((r) => r.category === input.category);
  if (input.observationClassification) {
    rules = rules.filter((r) => r.observationClassification === input.observationClassification);
  }
  if (relevanceMode === 'business') {
    rules = rules.filter((r) => r.relevance && isBusinessOrientedRelevance(r.relevance));
  } else if (relevanceMode === 'technical') {
    rules = rules.filter((r) => r.relevance && isTechnicalRelevance(r.relevance));
  }

  if (input.associationStatus === 'assigned') {
    rules = rules.filter((r) => r.featureIds.length > 0);
  } else if (input.associationStatus === 'unassigned') {
    rules = rules.filter((r) => r.featureIds.length === 0);
  }

  if (input.apiOperation) {
    const featureIds = new Set(
      loaded.snapshot.features
        .filter((f) => (f.apiOperations ?? []).includes(input.apiOperation!))
        .map((f) => f.id),
    );
    rules = rules.filter((r) => r.featureIds.some((id) => featureIds.has(id)));
  }

  if (input.symbolName || input.layer) {
    rules = rules.filter((r) => {
      const evidence = loaded.snapshot.evidence.filter((e) => r.evidenceIds.includes(e.id));
      if (input.symbolName && !evidence.some((e) => e.symbolName === input.symbolName)) return false;
      if (input.layer === 'frontend') {
        return evidence.some((e) => (e.file ?? '').match(/\.(ts|tsx|js|jsx)$/i));
      }
      if (input.layer === 'backend') {
        return evidence.some((e) => (e.file ?? '').match(/\.cs$/i));
      }
      return true;
    });
  }

  rules.sort((a, b) => a.id.localeCompare(b.id));
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(200, Math.max(1, input.limit ?? 50));
  const page = rules.slice(offset, offset + limit).map((r) => publicRule(r, loaded));

  if (input.ruleId && rules.length === 0) {
    throw new DocumentationToolError('UNKNOWN_RULE', `Unknown ruleId: ${input.ruleId}`);
  }

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      total: rules.length,
      returned: page.length,
      offset,
      limit,
      truncated: offset + page.length < rules.length,
      omittedCount: Math.max(0, rules.length - page.length),
      relevanceDefault: relevanceMode,
      rules: page,
      diagnostics: [
        {
          code: 'OBSERVATIONS_NOT_REQUIREMENTS',
          severity: 'info',
          message:
            'Business-rule observations are not approved requirements. approvalStatus is always not-applicable.',
        },
      ],
      analysisLimitations: loaded.snapshot.analysisLimitations,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['rules', 'analysisLimitations', 'diagnostics'],
  );
}

export function handleGetRequirements(input: DocsToolCommonInput & {
  readonly requirementId?: string;
  readonly revision?: number;
  readonly featureId?: string;
  readonly status?: string;
  readonly associationReviewStatus?: string;
  readonly includeRejectedAssociations?: boolean;
  readonly offset?: number;
  readonly limit?: number;
}): Record<string, unknown> {
  const loaded = loadDocumentationBundle(input);
  let requirements = [...loaded.snapshot.requirements];

  if (input.requirementId) requirements = requirements.filter((r) => r.id === input.requirementId);
  if (input.revision !== undefined) {
    requirements = requirements.filter((r) => r.revision === input.revision);
  }
  if (input.status) requirements = requirements.filter((r) => r.status === input.status);
  if (input.featureId) {
    requirements = requirements.filter((r) => r.featureIds.includes(input.featureId!));
  }

  requirements.sort((a, b) => a.id.localeCompare(b.id) || a.revision - b.revision);

  if (input.requirementId && requirements.length === 0) {
    throw new DocumentationToolError(
      'UNKNOWN_REQUIREMENT',
      `Unknown requirementId: ${input.requirementId}`,
    );
  }

  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const page = requirements.slice(offset, offset + limit).map((req) => {
    let associations = loaded.associations.filter((a) => a.requirementId === req.id);
    if (input.associationReviewStatus) {
      associations = associations.filter((a) => a.reviewStatus === input.associationReviewStatus);
    }
    if (!input.includeRejectedAssociations) {
      associations = associations.filter((a) => a.reviewStatus !== 'rejected');
    }
    const evidenceIds = associations.flatMap((a) => a.evidenceIds ?? []);
    const evidence = loaded.snapshot.evidence.filter((e) => evidenceIds.includes(e.id));
    return {
      ...publicRequirement(req),
      associations: associations.map(publicAssociation),
      staleEvidenceIds: evidence.filter((e) => e.freshness === 'stale').map((e) => e.id),
      unresolvedEvidenceIds: evidence.filter((e) => e.freshness === 'unknown').map((e) => e.id),
      satisfactionClaim: 'unverified' as const,
      verificationClaim: 'unverified' as const,
      completeTestCoverageClaim: false,
    };
  });

  return pack(
    {
      ok: true,
      status: requirements.length === 0 ? 'empty' : 'ok',
      empty: requirements.length === 0,
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      total: requirements.length,
      returned: page.length,
      offset,
      limit,
      truncated: offset + page.length < requirements.length,
      omittedCount: Math.max(0, requirements.length - page.length),
      requirements: page,
      diagnostics: [
        {
          code: 'NO_SATISFACTION_CLAIM',
          severity: 'info',
          message:
            'Requirement associations never prove satisfaction or complete test coverage. MCP cannot approve or mutate requirements.',
        },
      ],
      analysisLimitations: loaded.snapshot.analysisLimitations,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['requirements', 'diagnostics', 'analysisLimitations'],
  );
}

export function handleDetectDocumentationDrift(input: DocsToolCommonInput & {
  readonly baselineDocumentationPath?: string;
  readonly view?: 'summary' | 'detailed';
  readonly featureId?: string;
  readonly requirementId?: string;
  readonly ruleId?: string;
  readonly severity?: string;
  readonly classification?: string;
  readonly offset?: number;
  readonly limit?: number;
}): Record<string, unknown> {
  const loaded = loadDocumentationBundle(input);
  const baseline = loadOptionalBaseline(loaded.projectPath, input.baselineDocumentationPath);
  if (!baseline) {
    throw new DocumentationToolError(
      'DOCUMENTATION_UNAVAILABLE',
      `Baseline documentation not found. Provide baselineDocumentationPath or place a comparable snapshot at .fssync/documentation/baseline.json. detect_documentation_drift does not regenerate snapshots or run full-project analysis.`,
    );
  }

  const report: DriftReport = detectDocumentationDrift({
    baseline,
    candidate: loaded.snapshot,
    baselineAssociations: undefined,
    candidateAssociations: loaded.associations,
  });

  if (report.comparability === 'incompatible') {
    return pack(
      {
        ok: false,
        status: 'incompatible',
        code: 'INCOMPATIBLE_SNAPSHOTS',
        freshness: loaded.freshness,
        identity: identityOf(loaded),
        baselineIdentity: baseline.identity,
        candidateIdentity: loaded.snapshot.identity,
        comparability: report.comparability,
        compatibilityNotes: report.compatibilityNotes,
        unresolvedComparisons: report.unresolvedComparisons,
        mutatesApprovedRequirements: false,
        diagnostics: [
          {
            code: 'INCOMPATIBLE_SNAPSHOTS',
            severity: 'error',
            message: 'Snapshots are incompatible for drift comparison.',
          },
        ],
        analysisLimitations: [
          ...report.analysisLimitations,
          'F9.5 formal precision/recall metrics remain unavailable.',
        ],
      },
      input.characterBudget,
      ['unresolvedComparisons', 'compatibilityNotes', 'analysisLimitations'],
    );
  }

  let findings = [...report.findings];
  if (input.featureId) findings = findings.filter((f) => f.featureId === input.featureId);
  if (input.requirementId) findings = findings.filter((f) => f.requirementId === input.requirementId);
  if (input.ruleId) {
    findings = findings.filter(
      (f) => f.ruleIdPrevious === input.ruleId || f.ruleIdCurrent === input.ruleId,
    );
  }
  if (input.severity) findings = findings.filter((f) => f.severity === input.severity);
  if (input.classification) {
    findings = findings.filter((f) => f.classification === input.classification);
  }

  findings.sort((a, b) => a.id.localeCompare(b.id));
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.min(100, Math.max(1, input.limit ?? 50));
  const view = input.view ?? 'summary';
  const page = findings.slice(offset, offset + limit).map((f) =>
    view === 'summary'
      ? {
          id: f.id,
          category: f.category,
          classification: f.classification,
          severity: f.severity,
          featureId: f.featureId,
          requirementId: f.requirementId,
          explanation: f.explanation,
          evidenceStrength: f.evidenceStrength,
        }
      : f,
  );

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      baselineIdentity: baseline.identity,
      candidateIdentity: loaded.snapshot.identity,
      comparability: report.comparability,
      compatibilityNotes: report.compatibilityNotes,
      analysisCoverage: report.analysisCoverage,
      totals: {
        findings: findings.length,
        byCategory: countBy(findings.map((f) => f.category)),
        byClassification: countBy(findings.map((f) => f.classification)),
        bySeverity: countBy(findings.map((f) => f.severity)),
      },
      findings: page,
      featureImpacts: report.featureImpacts,
      requirementImpacts: report.requirementImpacts,
      unresolvedComparisons: report.unresolvedComparisons,
      returned: page.length,
      offset,
      limit,
      truncated: offset + page.length < findings.length,
      omittedCount: Math.max(0, findings.length - page.length),
      mutatesApprovedRequirements: false,
      diagnostics: [
        {
          code: 'NO_AUTO_FIX',
          severity: 'info',
          message:
            'Drift findings never modify source, approved requirements, or apply fixes. Confirmed static changes are distinct from potential requirement divergence.',
        },
      ],
      analysisLimitations: [
        ...report.analysisLimitations,
        'F9.5 formal precision/recall metrics remain unavailable.',
      ],
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['findings', 'featureImpacts', 'requirementImpacts', 'unresolvedComparisons', 'analysisLimitations'],
  );
}

export function handleGetDocumentationStatus(input: DocsToolCommonInput & {
  readonly driftReportPath?: string;
}): Record<string, unknown> {
  let loaded: LoadedDocumentation;
  try {
    loaded = loadDocumentationBundle(input);
  } catch (error) {
    if (error instanceof DocumentationToolError && error.code === 'DOCUMENTATION_UNAVAILABLE') {
      return pack(
        {
          ok: true,
          status: 'UNAVAILABLE',
          freshness: 'UNAVAILABLE',
          available: false,
          message: error.message,
          requiredRefresh: true,
          regenerationRequired: true,
          diagnostics: [{ code: error.code, severity: 'warning', message: error.message }],
          analysisLimitations: [
            'Read-only MCP tools do not regenerate documentation. Run: fssync refresh --project <dir>',
          ],
        },
        input.characterBudget,
        ['diagnostics', 'analysisLimitations'],
      );
    }
    throw error;
  }

  const drift = loadOptionalDriftReport(loaded.projectPath, input.driftReportPath);
  const humanDefined = loaded.snapshot.features.filter((f) => f.candidateStatus === 'human-defined').length;
  const discovered = loaded.snapshot.features.length - humanDefined;
  const approvedRequirements = loaded.snapshot.requirements.filter((r) => r.status === 'approved').length;

  return pack(
    {
      ok: true,
      status: loaded.freshness,
      available: true,
      freshness: loaded.freshness,
      identity: identityOf(loaded),
      documentationRevision: loaded.snapshot.documentationRevision,
      schemaVersion: loaded.snapshot.schemaVersion,
      graphSchemaVersion: loaded.snapshot.identity.graphSchemaVersion,
      analyzerVersions: loaded.snapshot.identity.analyzerVersions,
      sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
      sourceSnapshotContentHash: loaded.snapshot.identity.sourceSnapshotContentHash,
      workingTreeInventoryHash: loaded.inventory?.inventoryContentHash,
      lastSuccessfulAnalysis: loaded.artifact.execution ?? null,
      analysisCompleteness:
        loaded.freshness === 'PARTIALLY_ANALYZED'
          ? 'partial'
          : loaded.freshness === 'UNAVAILABLE'
            ? 'unavailable'
            : 'full-or-unknown',
      inventory: {
        featureCount: loaded.snapshot.features.length,
        discoveredFeatureCount: discovered,
        humanDefinedFeatureCount: humanDefined,
        businessRuleCount: loaded.snapshot.businessRules.length,
        unassignedRuleCount: loaded.snapshot.businessRules.filter((r) => r.featureIds.length === 0)
          .length,
        requirementCount: loaded.snapshot.requirements.length,
        approvedRequirementCount: approvedRequirements,
        evidenceCount: loaded.snapshot.evidence.length,
        staleEvidenceCount: loaded.staleEvidenceCount,
        unresolvedObservationCount: loaded.unresolvedObservationCount,
        testCount: loaded.snapshot.tests.length,
        relationshipCount: loaded.snapshot.relationships.length,
        associationCount: loaded.associations.length,
      },
      approvedRequirementsAvailable: approvedRequirements > 0,
      latestDriftReport: drift
        ? {
            available: true,
            path: input.driftReportPath ?? '.fssync/documentation/latest-drift.json',
            findingCount: Array.isArray((drift as { findings?: unknown }).findings)
              ? ((drift as { findings: unknown[] }).findings.length)
              : undefined,
            comparability: (drift as { comparability?: string }).comparability,
          }
        : { available: false },
      requiredRefresh: loaded.freshness === 'STALE' || loaded.freshness === 'INCOMPATIBLE',
      regenerationRequired: loaded.freshness === 'INCOMPATIBLE',
      freshnessNotes: loaded.freshnessNotes,
      diagnostics: [],
      analysisLimitations: [
        ...loaded.snapshot.analysisLimitations,
        'Freshness is verified via content-hash inventory when sourceSnapshotContentHash is present; file existence alone is insufficient.',
        'Read-only MCP calls never persist documentation updates.',
      ],
    },
    input.characterBudget,
    ['freshnessNotes', 'analysisLimitations', 'diagnostics'],
  );
}

function resolveFeatures(
  features: readonly FeatureRecord[],
  featureId?: string,
  featureName?: string,
): FeatureRecord[] {
  if (featureId) return features.filter((f) => f.id === featureId);
  if (featureName) {
    const exact = features.filter((f) => f.name === featureName);
    if (exact.length > 0) return exact;
    const q = featureName.toLowerCase();
    return features.filter((f) => f.name.toLowerCase().includes(q));
  }
  throw new DocumentationToolError(
    'UNKNOWN_FEATURE',
    'featureId or featureName is required for get_feature_context.',
  );
}

function publicRule(rule: BusinessRuleRecord, loaded: LoadedDocumentation) {
  const evidence = loaded.snapshot.evidence.filter((e) => rule.evidenceIds.includes(e.id));
  return {
    id: rule.id,
    revision: rule.revision,
    category: rule.category,
    description: rule.description,
    condition: rule.condition,
    observedOutcome: rule.observedOutcome,
    rejectionOutcome: rule.rejectionOutcome,
    trigger: rule.trigger,
    actor: rule.actor,
    observationClassification: rule.observationClassification,
    relevance: rule.relevance,
    confidence: rule.confidence,
    featureIds: rule.featureIds,
    evidenceIds: rule.evidenceIds,
    evidence: evidence.map(publicEvidence),
    approvalStatus: rule.approvalStatus,
    analysisLimitations: rule.analysisLimitations ?? [],
  };
}

function publicRequirement(req: {
  id: string;
  revision: number;
  statement: string;
  acceptanceCriteria: readonly string[];
  status: string;
  approval?: unknown;
  featureIds: readonly string[];
  supersedesRequirementId?: string;
  supersededByRequirementId?: string;
  revisionHistoryIds?: readonly string[];
  nonMachineComparableCriteriaIndexes?: readonly number[];
  priority?: string;
}) {
  return {
    id: req.id,
    revision: req.revision,
    statement: req.statement,
    acceptanceCriteria: req.acceptanceCriteria,
    status: req.status,
    approval: req.approval,
    featureIds: req.featureIds,
    supersedesRequirementId: req.supersedesRequirementId,
    supersededByRequirementId: req.supersededByRequirementId,
    revisionHistoryIds: req.revisionHistoryIds,
    nonMachineComparableCriteriaIndexes: req.nonMachineComparableCriteriaIndexes,
    priority: req.priority,
  };
}

function publicAssociation(a: RequirementAssociationRecord) {
  return {
    id: a.id,
    kind: a.kind,
    requirementId: a.requirementId,
    requirementRevision: a.requirementRevision,
    targetId: a.targetId,
    origin: a.origin,
    reviewStatus: a.reviewStatus,
    confidence: a.confidence,
    evidenceIds: a.evidenceIds,
    claimsRequirementSatisfaction: false,
    note: a.note,
  };
}

function publicEvidence(e: {
  id: string;
  kind: string;
  directness: string;
  confidence: string;
  freshness: string;
  graphNodeId?: string;
  sourceChunkId?: string;
  file?: string;
  symbolName?: string;
  span?: unknown;
  contentHash?: string;
  sourceFileHash?: string;
  sourceSnapshotId: string;
  note?: string;
  untrustedSourceData?: true;
  redactedExcerpt?: string;
}) {
  return {
    id: e.id,
    kind: e.kind,
    directness: e.directness,
    confidence: e.confidence,
    freshness: e.freshness,
    graphNodeId: e.graphNodeId,
    sourceChunkId: e.sourceChunkId,
    file: e.file,
    symbolName: e.symbolName,
    span: e.span,
    contentHash: e.contentHash,
    sourceFileHash: e.sourceFileHash,
    sourceSnapshotId: e.sourceSnapshotId,
    note: e.note,
    untrustedSourceData: e.untrustedSourceData ?? true,
    redactedExcerpt: e.redactedExcerpt,
  };
}

function countBy(values: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}
