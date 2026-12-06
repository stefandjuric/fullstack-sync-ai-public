import type { ExecutionFrameworkId } from './types.js';

export type CapabilityLevel = 'supported' | 'partial' | 'unsupported' | 'not-performed' | 'blocked';

export interface RunnerCapabilityRow {
  readonly frameworkId: ExecutionFrameworkId;
  readonly discoverySupport: CapabilityLevel;
  readonly generationSupport: CapabilityLevel;
  readonly compilationSupport: CapabilityLevel;
  readonly executionSupport: CapabilityLevel;
  readonly structuredResultIngestion: CapabilityLevel;
  readonly mutationEvaluationSupport: CapabilityLevel;
  readonly stabilityEvaluationSupport: CapabilityLevel;
  readonly verifiedIsolationSupport: CapabilityLevel;
  readonly notes: readonly string[];
}

/** Static discovery/generation support does not imply execution support. */
export const F10_8_RUNNER_CAPABILITY_MATRIX: readonly RunnerCapabilityRow[] = [
  {
    frameworkId: 'vitest',
    discoverySupport: 'supported',
    generationSupport: 'supported',
    compilationSupport: 'partial',
    executionSupport: 'supported',
    structuredResultIngestion: 'supported',
    mutationEvaluationSupport: 'supported',
    stabilityEvaluationSupport: 'supported',
    verifiedIsolationSupport: 'partial',
    notes: [
      'Trusted-fixture execution via allowlisted node+vitest',
      'Docker isolation available when local node image present',
    ],
  },
  {
    frameworkId: 'xunit',
    discoverySupport: 'supported',
    generationSupport: 'supported',
    compilationSupport: 'partial',
    executionSupport: 'partial',
    structuredResultIngestion: 'supported',
    mutationEvaluationSupport: 'unsupported',
    stabilityEvaluationSupport: 'partial',
    verifiedIsolationSupport: 'partial',
    notes: [
      'TRX ingestion supported',
      'Actual execution requires pre-restored NuGet packages or offline Docker SDK cache',
      'C# AST mutation not implemented in F10.8',
    ],
  },
  {
    frameworkId: 'jest',
    discoverySupport: 'supported',
    generationSupport: 'partial',
    compilationSupport: 'unsupported',
    executionSupport: 'unsupported',
    structuredResultIngestion: 'unsupported',
    mutationEvaluationSupport: 'unsupported',
    stabilityEvaluationSupport: 'unsupported',
    verifiedIsolationSupport: 'unsupported',
    notes: ['Execution not authorized in F10.8'],
  },
  {
    frameworkId: 'nunit',
    discoverySupport: 'partial',
    generationSupport: 'unsupported',
    compilationSupport: 'unsupported',
    executionSupport: 'unsupported',
    structuredResultIngestion: 'unsupported',
    mutationEvaluationSupport: 'unsupported',
    stabilityEvaluationSupport: 'unsupported',
    verifiedIsolationSupport: 'unsupported',
    notes: ['Unsupported for execution in F10.8'],
  },
  {
    frameworkId: 'mstest',
    discoverySupport: 'partial',
    generationSupport: 'unsupported',
    compilationSupport: 'unsupported',
    executionSupport: 'unsupported',
    structuredResultIngestion: 'unsupported',
    mutationEvaluationSupport: 'unsupported',
    stabilityEvaluationSupport: 'unsupported',
    verifiedIsolationSupport: 'unsupported',
    notes: ['Unsupported for execution in F10.8'],
  },
];

export function getRunnerCapability(frameworkId: ExecutionFrameworkId): RunnerCapabilityRow {
  const row = F10_8_RUNNER_CAPABILITY_MATRIX.find((r) => r.frameworkId === frameworkId);
  if (!row) {
    throw new Error(`Unknown framework: ${frameworkId}`);
  }
  return row;
}
