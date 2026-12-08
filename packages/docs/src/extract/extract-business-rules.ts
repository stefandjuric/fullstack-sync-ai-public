import path from 'node:path';
import { analyzeAspNetCore, type AspNetUnifiedAnalysis } from '@fssync/core';
import {
  extractFrontendRuleObservations,
  type FrontendRuleObservation,
} from '@fssync/react-analyzer';
import {
  DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
} from '../schema-version.js';
import { mergeObservationsPreservingRequirements } from '../persist.js';
import { validateDocumentationArtifact } from '../validate.js';
import type {
  ApprovedRequirement,
  DocumentationArtifact,
  DocumentationSnapshot,
} from '../types.js';
import { applyRelevanceToRules } from '../features/relevance.js';
import { collectBackendRawObservations } from './from-backend.js';
import {
  dedupeRuleBundles,
  normalizeBackendObservation,
  normalizeFrontendObservation,
} from './normalize.js';

export interface ExtractBusinessRulesOptions {
  readonly projectRoot: string;
  readonly sourceSnapshotId: string;
  readonly projectId?: string;
  readonly projectName?: string;
  readonly frontendRoot?: string;
  readonly frontendTsconfig?: string;
  readonly backendRoot?: string;
  readonly csharpAnalyzer?: 'auto' | 'roslyn' | 'static-subset';
  /** Existing approved requirements to preserve across extraction. */
  readonly approvedRequirements?: readonly ApprovedRequirement[];
  readonly documentationRevision?: number;
}

export interface ExtractBusinessRulesResult {
  readonly artifact: DocumentationArtifact;
  readonly frontendObservationCount: number;
  readonly backendObservationCount: number;
  readonly ruleCount: number;
  readonly backendAnalysisMode: AspNetUnifiedAnalysis['analyzerMode'] | 'skipped';
}

/**
 * Run frontend + backend analyzers and normalize into a validated documentation artifact.
 * Never marks observations as approved requirements.
 */
export function extractBusinessRulesToDocumentation(
  options: ExtractBusinessRulesOptions,
): ExtractBusinessRulesResult {
  const projectRoot = path.resolve(options.projectRoot);
  const sourceSnapshotId = options.sourceSnapshotId;
  const bundles = [];

  let frontendObservationCount = 0;
  let feObservations: readonly FrontendRuleObservation[] = [];
  if (options.frontendRoot) {
    const feRoot = path.resolve(projectRoot, options.frontendRoot);
    const fe = extractFrontendRuleObservations({
      projectRoot,
      frontendRoot: feRoot,
      tsconfigPath: options.frontendTsconfig
        ? path.resolve(projectRoot, options.frontendTsconfig)
        : path.join(feRoot, 'tsconfig.json'),
    });
    feObservations = fe.observations;
    frontendObservationCount = fe.observations.length;
    for (const obs of fe.observations) {
      bundles.push(normalizeFrontendObservation(obs, sourceSnapshotId));
    }
  }

  let backendObservationCount = 0;
  let backendAnalysisMode: ExtractBusinessRulesResult['backendAnalysisMode'] = 'skipped';
  if (options.backendRoot) {
    const backendRoot = path.isAbsolute(options.backendRoot)
      ? options.backendRoot
      : path.join(projectRoot, options.backendRoot);
    const analysis = analyzeAspNetCore({
      projectRoot,
      backendRoot,
      csharpAnalyzer: options.csharpAnalyzer ?? 'auto',
    });
    backendAnalysisMode = analysis.analyzerMode;
    const raw = collectBackendRawObservations(analysis);
    backendObservationCount = raw.length;
    for (const obs of raw) {
      bundles.push(normalizeBackendObservation(obs, sourceSnapshotId));
    }
  }

  const merged = dedupeRuleBundles(bundles);

  // Observed rules must keep evidence; filter any accidental empty evidence on observed
  const filteredRules = merged.rules.filter((r) => {
    if (r.observationClassification === 'observed' && r.evidenceIds.length === 0) return false;
    return true;
  });
  const rules = applyRelevanceToRules(filteredRules, merged.evidence);

  let snapshot: DocumentationSnapshot = {
    schemaVersion: DOCUMENTATION_SCHEMA_VERSION,
    identity: {
      projectId: options.projectId ?? `proj:${path.basename(projectRoot)}`,
      projectName: options.projectName ?? path.basename(projectRoot),
      sourceSnapshotId,
      graphSchemaVersion: COMPATIBLE_GRAPH_SCHEMA_VERSION,
      sourceChunkSchemaVersion: '1.0.0',
      analyzerVersions: {
        'docs-extract': 'f9.2',
        backend: backendAnalysisMode,
      },
    },
    documentationRevision: options.documentationRevision ?? 1,
    createdAt: '1970-01-01T00:00:00.000Z', // deterministic placeholder; execution metadata holds wall clock
    features: [],
    businessRules: rules,
    requirements: [...(options.approvedRequirements ?? [])],
    evidence: merged.evidence,
    tests: [],
    relationships: merged.relationships,
    diagnostics: [],
    unresolvedNotes: [
      ...feObservations
        .filter((o) => o.kind === 'unresolved-comment-claim')
        .map((o) => `Unresolved comment claim in ${o.file}: ${o.conditionText}`),
    ],
    analysisLimitations: [
      'F9.2 extraction produces observations only; nothing is auto-approved.',
      'UI restrictions do not establish backend enforcement.',
      'Declared DTO/EF/auth metadata may lack confirmed enforcement wiring.',
      'Named authorization policies are not expanded unless definitions are analyzed.',
      'Static analysis does not prove runtime security, persistence success, or test passage.',
    ],
  };

  if (options.approvedRequirements && options.approvedRequirements.length > 0) {
    snapshot = mergeObservationsPreservingRequirements(
      snapshot,
      options.approvedRequirements,
    );
  }

  const artifact = validateDocumentationArtifact({
    snapshot,
    execution: {
      generator: '@fssync/docs/extractBusinessRulesToDocumentation',
      // wall-clock intentionally omitted from deterministic document content
    },
  });

  return {
    artifact,
    frontendObservationCount,
    backendObservationCount,
    ruleCount: artifact.snapshot.businessRules.length,
    backendAnalysisMode,
  };
}
