import { createHash } from 'node:crypto';
import { assessTestGenerationCompatibility } from './generation-compatibility.js';
import {
  F10_7_FRAMEWORK_GENERATION_CAPABILITIES,
  getFrameworkGenerationCapability,
  resolveGenerationFrameworkId,
} from './generation-capability.js';
import { tryDeterministicGeneration } from './generation-deterministic.js';
import { buildAgentGenerationPackage } from './generation-agent.js';
import { contentHash } from './generation-path.js';
import type {
  GenerationSemantics,
  TestGenerationCoverage,
  TestGenerationExecutionMetrics,
  TestGenerationItemResult,
  TestGenerationMode,
  TestGenerationRequest,
  TestGenerationResult,
  TestGenerationStatus,
  TestGenerationSummary,
  StaticValidationFinding,
} from './generation-types.js';
import {
  TEST_GENERATION_MODES,
  TEST_GENERATION_SCHEMA_VERSION,
  TEST_GENERATION_STATUSES,
  isGeneratingPlanAction,
} from './generation-types.js';
import type { TestPlanItem } from './plan-types.js';

export const TEST_GENERATION_NOTE =
  'Hybrid test generation produces reviewable proposals or agent packages from revalidated F10.6 generation-ready handoffs. Deterministic proposals are not compiled or executed. Agent packages are not generated executable tests. Plans do not authorize target-project modifications. Requirement satisfaction remains unverified.';

export const DEFAULT_GENERATOR_VERSION = 'f10.7.0';

/**
 * Evidence-backed hybrid test generation.
 * Revalidates F10.6 readiness, selects DETERMINISTIC | AGENT_ASSISTED | NONE,
 * and never applies patches, executes tests, or calls external AI.
 */
export function generateTests(request: TestGenerationRequest): TestGenerationResult {
  const t0 = now();
  const generatorVersion = request.generatorVersion ?? DEFAULT_GENERATOR_VERSION;
  const compatibility = assessTestGenerationCompatibility(request);

  if (compatibility.state === 'incompatible') {
    return blockedResult(request, compatibility, generatorVersion, [
      {
        code: 'INCOMPATIBLE_INPUT',
        severity: 'error',
        message: compatibility.blockers.join('; ') || 'Incompatible generation inputs',
        category: 'schema',
      },
    ]);
  }

  const tVal = now();
  const planItems = selectPlanItems(request);
  const inputValidationMs = now() - tVal;

  const tCap = now();
  const frameworkCapabilities = F10_7_FRAMEWORK_GENERATION_CAPABILITIES;
  const capabilityAssessmentMs = now() - tCap;

  let deterministicGenerationMs = 0;
  let staticValidationMs = 0;
  let agentContextAssemblyMs = 0;
  let agentContextCharacters = 0;
  let agentContextUtf8Bytes = 0;
  let omittedEvidenceCount = 0;

  const items: TestGenerationItemResult[] = [];
  const diagnostics: StaticValidationFinding[] = [
    ...compatibility.notes.map((n, i) => ({
      code: 'COMPAT_NOTE',
      severity: 'info' as const,
      message: n,
      category: 'schema' as const,
      relatedProposalId: `compat-${i}`,
    })),
  ];

  for (const item of planItems) {
    const result = generateForItem(request, item, {
      onDeterministicMs: (ms) => {
        deterministicGenerationMs += ms;
      },
      onStaticMs: (ms) => {
        staticValidationMs += ms;
      },
      onAgentMs: (ms, pkg) => {
        agentContextAssemblyMs += ms;
        if (pkg) {
          agentContextCharacters += pkg.contextCharacterCount;
          agentContextUtf8Bytes += pkg.contextUtf8Bytes;
          omittedEvidenceCount += pkg.omittedEvidence.length;
        }
      },
    });
    items.push(result);
  }

  const coverage = buildCoverage(items, planItems.length);
  const completeness =
    compatibility.state === 'incomplete'
      ? 'incomplete'
      : coverage.analysisComplete
        ? 'complete'
        : 'partial';

  const summary = buildSummary(request, coverage, completeness, items);
  const result: TestGenerationResult = {
    schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    planIdentity: {
      projectId: request.plan.projectId,
      sourceSnapshotId: request.plan.sourceSnapshotId,
      testIntelligenceSnapshotId: request.plan.testIntelligenceSnapshotId,
    },
    generatorVersion,
    compatibility,
    completeness,
    note: TEST_GENERATION_NOTE,
    frameworkCapabilities,
    items,
    coverage,
    summary,
    diagnostics,
    confidence: completeness === 'complete' ? 'medium' : 'low',
  };

  if (request.options?.includeExecutionMetrics) {
    const metrics: TestGenerationExecutionMetrics = {
      inputValidationMs,
      capabilityAssessmentMs,
      deterministicGenerationMs,
      staticValidationMs,
      agentContextAssemblyMs,
      totalGenerationMs: now() - t0,
      generatedProposalCount: coverage.deterministicProposalCount,
      agentAssistedPackageCount: coverage.agentAssistedPackageCount,
      blockedItemCount: coverage.blockedCount,
      serializedResultBytes: Buffer.byteLength(JSON.stringify(result), 'utf8'),
      agentContextCharacters,
      agentContextUtf8Bytes,
      omittedEvidenceCount,
    };
    return { ...result, executionMetrics: metrics };
  }
  return result;
}

function selectPlanItems(request: TestGenerationRequest): TestPlanItem[] {
  const all = [...request.plan.items, ...request.plan.deferredItems];
  const ids = request.options?.planItemIds;
  if (!ids?.length) return all;
  return all.filter((i) => ids.includes(i.id));
}

function generateForItem(
  request: TestGenerationRequest,
  item: TestPlanItem,
  hooks: {
    onDeterministicMs: (ms: number) => void;
    onStaticMs: (ms: number) => void;
    onAgentMs: (
      ms: number,
      pkg: ReturnType<typeof buildAgentGenerationPackage> | undefined,
    ) => void;
  },
): TestGenerationItemResult {
  const semantics = request.semanticsByPlanItemId?.[item.id];
  const evidence = {
    evidenceIds: item.evidenceIds,
    scenarioIds: item.scenarioIds,
    requirementIds: item.relatedRequirementIds,
    requirementRevision: item.relatedRequirementRevision,
    sourceSymbolIds: item.generation.sourceSymbolIds,
    originalSourceSnapshotIds: item.originalSourceSnapshotIds,
    freshness: item.freshness,
  };

  const base = {
    id: `gen:${item.id}`,
    planItemId: item.id,
    planningAction: item.action,
    handoffSnapshot: item.generation,
    readinessRevalidated: true,
    evidence,
    satisfactionClaim: 'unverified' as const,
    executionStatusClaim: null,
    approvedRequirementMutated: false as const,
    targetApplicationModified: false as const,
    generatedTestExecuted: false as const,
    externalAiInvoked: false as const,
  };

  // Non-generating actions
  if (!isGeneratingPlanAction(item.action)) {
    return {
      ...base,
      mode: 'NONE',
      status: 'NOT_APPLICABLE',
      readinessAccepted: false,
      capabilityNotes: [`Action ${item.action} is non-generating`],
      diagnostics: [],
      reviewRequirements: [],
      limitations: ['Non-generating planning action'],
    };
  }

  // Revalidate readiness — forged ready flag alone is insufficient
  const revalidation = revalidateReadiness(item, semantics, request);
  if (!revalidation.accepted) {
    const status = revalidation.status;
    return {
      ...base,
      mode: 'NONE',
      status,
      readinessAccepted: false,
      capabilityNotes: revalidation.notes,
      diagnostics: revalidation.notes.map((n) => ({
        code: status,
        severity: 'error' as const,
        message: n,
        category: 'schema' as const,
      })),
      reviewRequirements: item.generation.blockingUncertainties,
      limitations: revalidation.notes,
    };
  }

  const frameworkId =
    resolveGenerationFrameworkId(item.generation.framework) ??
    resolveGenerationFrameworkId(semantics?.notes?.find((n) => n.startsWith('framework:'))?.slice(10));
  const capability = getFrameworkGenerationCapability(frameworkId);
  const capabilityNotes = capability
    ? [
        `framework=${capability.frameworkId}`,
        `deterministic=${capability.deterministicGeneration}`,
        `agent=${capability.agentAssistedGeneration}`,
      ]
    : ['Framework capability unknown'];

  // Prefer agent for complex levels / frameworks without deterministic support
  const forceAgent =
    item.testLevel.selectedLevel === 'INTEGRATION' ||
    item.testLevel.selectedLevel === 'END_TO_END' ||
    item.testLevel.selectedLevel === 'UNKNOWN' ||
    capability?.deterministicGeneration === 'unsupported' ||
    frameworkId === 'react-testing-library' ||
    frameworkId === 'nunit' ||
    frameworkId === 'mstest' ||
    semantics?.notes?.some((n) => n.includes('force-agent')) === true;

  const deterministicCapable =
    capability?.deterministicGeneration === 'supported' ||
    capability?.deterministicGeneration === 'partial';

  if (!forceAgent && frameworkId && deterministicCapable && semantics) {
    const tDet = now();
    const det = tryDeterministicGeneration({
      planItemId: item.id,
      action: item.action,
      framework: frameworkId,
      testLevel: item.testLevel.selectedLevel,
      semantics,
      title: item.title,
      scenarioIds: item.scenarioIds,
      evidenceIds: item.evidenceIds,
      characterizationOnly: item.generation.characterizationOnly,
      humanReviewRequired: item.humanReviewRequired || item.generation.humanReviewRequired,
      existingAssertionsToPreserve: item.existingAssertionIds.map((id) => `id:${id}`),
    });
    hooks.onDeterministicMs(now() - tDet);
    hooks.onStaticMs(0);

    if (det.ok) {
      return {
        ...base,
        mode: 'DETERMINISTIC',
        status: det.proposal.status,
        readinessAccepted: true,
        capabilityNotes,
        proposal: det.proposal,
        diagnostics: det.proposal.staticValidation.findings,
        reviewRequirements: det.proposal.reviewRequirements,
        limitations: det.proposal.limitations,
      };
    }

    if (det.reasons.some((r) => r.includes('STALE_INPUT') || r.includes('Duplicate parameter'))) {
      const status: TestGenerationStatus = det.reasons.some((r) => r.includes('STALE_INPUT'))
        ? 'STALE_INPUT'
        : 'BLOCKED';
      return {
        ...base,
        mode: 'NONE',
        status,
        readinessAccepted: true,
        capabilityNotes: [...capabilityNotes, ...det.reasons],
        diagnostics: det.reasons.map((m) => ({
          code: status,
          severity: 'error' as const,
          message: m,
          category: 'structural' as const,
        })),
        reviewRequirements: [],
        limitations: det.reasons,
      };
    }

    const tAgent = now();
    const agentPackage = buildAgentGenerationPackage({
      planItem: item,
      semantics,
      characterBudget: request.options?.characterBudget,
      reasonsForAgentOrBlock: det.reasons,
    });
    hooks.onAgentMs(now() - tAgent, agentPackage);
    return {
      ...base,
      mode: 'AGENT_ASSISTED',
      status: agentPackage.contextComplete ? 'AGENT_CONTEXT_READY' : 'BLOCKED',
      readinessAccepted: true,
      capabilityNotes: [...capabilityNotes, 'Fell back to agent-assisted after deterministic gaps'],
      agentPackage,
      diagnostics: [],
      reviewRequirements: agentPackage.reviewRequirements,
      limitations: agentPackage.missingInformation,
    };
  }

  // Agent-assisted path
  const tAgent = now();
  const reasons = [
    ...(forceAgent ? ['Complex or unsupported deterministic boundary'] : []),
    ...(capability ? [] : ['Unknown framework']),
    ...revalidation.notes.filter((n) => n.includes('incomplete')),
  ];
  const agentPackage = buildAgentGenerationPackage({
    planItem: item,
    semantics,
    characterBudget: request.options?.characterBudget,
    reasonsForAgentOrBlock: reasons,
  });
  hooks.onAgentMs(now() - tAgent, agentPackage);

  // Missing expected outcome / conflict / unresolved → blocked rather than pretending ready
  if (
    item.generation.blockingUncertainties.length > 0 ||
    (item.generation.expectedOutcomes.length === 0 &&
      !semantics?.expectedOutcome &&
      item.action === 'CREATE_NEW_TEST')
  ) {
    return {
      ...base,
      mode: 'AGENT_ASSISTED',
      status: 'BLOCKED',
      readinessAccepted: true,
      capabilityNotes,
      agentPackage: {
        ...agentPackage,
        contextComplete: false,
        missingInformation: [
          ...agentPackage.missingInformation,
          ...(item.generation.expectedOutcomes.length === 0 && !semantics?.expectedOutcome
            ? ['Expected outcome missing']
            : []),
        ],
      },
      diagnostics: [],
      reviewRequirements: agentPackage.reviewRequirements,
      limitations: ['Insufficient semantics for generation-ready agent package'],
    };
  }

  return {
    ...base,
    mode: 'AGENT_ASSISTED',
    status: agentPackage.contextComplete ? 'AGENT_CONTEXT_READY' : 'BLOCKED',
    readinessAccepted: true,
    capabilityNotes,
    agentPackage,
    diagnostics: [],
    reviewRequirements: agentPackage.reviewRequirements,
    limitations: agentPackage.missingInformation,
  };
}

function revalidateReadiness(
  item: TestPlanItem,
  semantics: GenerationSemantics | undefined,
  request: TestGenerationRequest,
): {
  accepted: boolean;
  status: TestGenerationStatus;
  notes: string[];
} {
  const notes: string[] = [];

  if (item.generation.readiness !== 'generation-ready') {
    return {
      accepted: false,
      status: 'BLOCKED',
      notes: [
        `Handoff readiness is ${item.generation.readiness} — generation-ready flag required and revalidated`,
      ],
    };
  }

  // Forged readiness: blocking uncertainties present
  if (item.generation.blockingUncertainties.length > 0) {
    return {
      accepted: false,
      status: 'BLOCKED',
      notes: [
        'Blocking uncertainties present — cannot accept generation-ready claim',
        ...item.generation.blockingUncertainties,
      ],
    };
  }

  // Dependencies on review/investigate
  const depBlocks = request.plan.dependencies.filter(
    (d) =>
      d.fromItemId === item.id &&
      (d.kind === 'review-before-generate' ||
        d.kind === 'investigate-before-plan' ||
        d.kind === 'resolve-parameters-before-extend'),
  );
  if (depBlocks.length > 0) {
    return {
      accepted: false,
      status: 'BLOCKED',
      notes: depBlocks.map((d) => `Unresolved planning dependency ${d.id}: ${d.rationale}`),
    };
  }

  if (item.freshness === 'stale' || item.freshness === 'historical') {
    return {
      accepted: false,
      status: 'STALE_INPUT',
      notes: [
        `Plan item freshness is ${item.freshness} — do not relabel historical evidence as current`,
      ],
    };
  }

  if (semantics?.baseFileContent && semantics.baseFileHash) {
    if (contentHash(semantics.baseFileContent) !== semantics.baseFileHash) {
      return {
        accepted: false,
        status: 'STALE_INPUT',
        notes: ['Base file hash mismatch — require plan refresh before patch generation'],
      };
    }
  }

  // Characterization may proceed only with explicit review
  if (item.generation.characterizationOnly && !item.generation.humanReviewRequired) {
    notes.push('Characterization proposal requires humanReviewRequired=true');
    return { accepted: false, status: 'BLOCKED', notes };
  }

  return { accepted: true, status: 'GENERATED_PROPOSAL', notes };
}

function buildCoverage(
  items: readonly TestGenerationItemResult[],
  considered: number,
): TestGenerationCoverage {
  const countStatus = (s: TestGenerationStatus) => items.filter((i) => i.status === s).length;
  return {
    planItemsConsidered: considered,
    deterministicProposalCount: items.filter((i) => i.mode === 'DETERMINISTIC' && i.proposal).length,
    agentAssistedPackageCount: items.filter((i) => i.agentPackage).length,
    blockedCount: countStatus('BLOCKED'),
    unsupportedCount: countStatus('UNSUPPORTED'),
    staleOrIncompatibleCount: countStatus('STALE_INPUT') + countStatus('INCOMPATIBLE_INPUT'),
    notApplicableCount: countStatus('NOT_APPLICABLE'),
    staticValidationFailedCount: countStatus('STATIC_VALIDATION_FAILED'),
    analysisComplete: true,
    notes: [],
  };
}

function buildSummary(
  request: TestGenerationRequest,
  coverage: TestGenerationCoverage,
  completeness: TestGenerationResult['completeness'],
  items: readonly TestGenerationItemResult[],
): TestGenerationSummary {
  const modeCounts = Object.fromEntries(
    TEST_GENERATION_MODES.map((m) => [m, items.filter((i) => i.mode === m).length]),
  ) as Record<TestGenerationMode, number>;
  const statusCounts = Object.fromEntries(
    TEST_GENERATION_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length]),
  ) as Record<TestGenerationStatus, number>;

  return {
    schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    planIdentity: `${request.plan.projectId}:${request.plan.sourceSnapshotId}`,
    completeness,
    coverage,
    modeCounts,
    statusCounts,
    note: TEST_GENERATION_NOTE,
  };
}

function blockedResult(
  request: TestGenerationRequest,
  compatibility: TestGenerationResult['compatibility'],
  generatorVersion: string,
  diagnostics: StaticValidationFinding[],
): TestGenerationResult {
  const emptyCoverage: TestGenerationCoverage = {
    planItemsConsidered: 0,
    deterministicProposalCount: 0,
    agentAssistedPackageCount: 0,
    blockedCount: 0,
    unsupportedCount: 0,
    staleOrIncompatibleCount: 0,
    notApplicableCount: 0,
    staticValidationFailedCount: 0,
    analysisComplete: false,
    notes: ['Generation blocked due to incompatible inputs'],
  };
  return {
    schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    planIdentity: {
      projectId: request.plan.projectId,
      sourceSnapshotId: request.plan.sourceSnapshotId,
      testIntelligenceSnapshotId: request.plan.testIntelligenceSnapshotId,
    },
    generatorVersion,
    compatibility,
    completeness: 'blocked',
    note: TEST_GENERATION_NOTE,
    frameworkCapabilities: F10_7_FRAMEWORK_GENERATION_CAPABILITIES,
    items: [],
    coverage: emptyCoverage,
    summary: {
      schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
      projectId: request.projectId,
      sourceSnapshotId: request.sourceSnapshotId,
      testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
      planIdentity: `${request.plan.projectId}:${request.plan.sourceSnapshotId}`,
      completeness: 'blocked',
      coverage: emptyCoverage,
      modeCounts: Object.fromEntries(TEST_GENERATION_MODES.map((m) => [m, 0])) as Record<
        TestGenerationMode,
        number
      >,
      statusCounts: Object.fromEntries(TEST_GENERATION_STATUSES.map((s) => [s, 0])) as Record<
        TestGenerationStatus,
        number
      >,
      note: TEST_GENERATION_NOTE,
    },
    diagnostics,
    confidence: 'low',
  };
}

function now(): number {
  return Date.now();
}

/** Stable proposal identity helper for callers/tests */
export function generationProposalLogicalId(parts: {
  projectId: string;
  scenarioId: string;
  planItemId: string;
  mode: string;
  generatorVersion: string;
}): string {
  const raw = [
    parts.projectId,
    parts.scenarioId,
    parts.planItemId,
    parts.mode,
    parts.generatorVersion,
  ].join('|');
  return `gprop:${createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
}
