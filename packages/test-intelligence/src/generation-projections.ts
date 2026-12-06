import type {
  BoundedGenerationProjection,
  FrameworkGenerationCapability,
  TestGenerationItemResult,
  TestGenerationProposal,
  TestGenerationResult,
  TestGenerationSummary,
  AgentGenerationPackage,
  ProposedFileChange,
  StaticValidationFinding,
} from './generation-types.js';

export interface GenerationProjectionBounds {
  readonly limit?: number;
  readonly offset?: number;
}

function applyBounds<T>(
  items: readonly T[],
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<T> {
  const offset = Math.max(0, bounds?.offset ?? 0);
  const limit = bounds?.limit;
  const sliced =
    limit === undefined ? items.slice(offset) : items.slice(offset, offset + Math.max(0, limit));
  const omittedCount = Math.max(0, items.length - offset - sliced.length);
  return {
    items: sliced,
    totalCount: items.length,
    omittedCount,
    nextOffset: omittedCount > 0 ? offset + sliced.length : null,
    snapshotIdentity: {
      projectId: result.projectId,
      sourceSnapshotId: result.sourceSnapshotId,
      testIntelligenceSourceSnapshotId: result.testIntelligenceSnapshotId,
    },
    completeness: result.completeness,
  };
}

export function projectGenerationSummary(result: TestGenerationResult): TestGenerationSummary {
  return result.summary;
}

export function projectDeterministicProposals(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<TestGenerationProposal> {
  return applyBounds(
    result.items.filter((i) => i.proposal).map((i) => i.proposal!),
    result,
    bounds,
  );
}

export function projectAgentAssistedPackages(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<AgentGenerationPackage> {
  return applyBounds(
    result.items.filter((i) => i.agentPackage).map((i) => i.agentPackage!),
    result,
    bounds,
  );
}

export function projectBlockedGenerationItems(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<TestGenerationItemResult> {
  return applyBounds(
    result.items.filter((i) => i.status === 'BLOCKED' || i.status === 'UNSUPPORTED'),
    result,
    bounds,
  );
}

export function projectProposedFileChanges(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<ProposedFileChange> {
  const changes = result.items.flatMap((i) => i.proposal?.fileChanges ?? []);
  return applyBounds(changes, result, bounds);
}

export function projectRequiredAssertions(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<{ planItemId: string; assertions: readonly string[] }> {
  return applyBounds(
    result.items.map((i) => ({
      planItemId: i.planItemId,
      assertions: i.proposal?.requiredAssertions ?? i.agentPackage?.requiredAssertions ?? [],
    })),
    result,
    bounds,
  );
}

export function projectStaticValidationFindings(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<StaticValidationFinding> {
  const findings = [
    ...result.diagnostics,
    ...result.items.flatMap((i) => i.diagnostics),
    ...result.items.flatMap((i) => i.proposal?.staticValidation.findings ?? []),
  ];
  return applyBounds(findings, result, bounds);
}

export function projectFrameworkCapabilityMatrix(
  result: TestGenerationResult,
): readonly FrameworkGenerationCapability[] {
  return result.frameworkCapabilities;
}

export function projectOmittedContextAndUnresolved(
  result: TestGenerationResult,
  bounds?: GenerationProjectionBounds,
): BoundedGenerationProjection<{
  planItemId: string;
  omitted: readonly string[];
  missing: readonly string[];
  truncated: boolean;
}> {
  return applyBounds(
    result.items
      .filter((i) => i.agentPackage)
      .map((i) => ({
        planItemId: i.planItemId,
        omitted: i.agentPackage!.omittedEvidence,
        missing: i.agentPackage!.missingInformation,
        truncated: i.agentPackage!.truncated,
      })),
    result,
    bounds,
  );
}
