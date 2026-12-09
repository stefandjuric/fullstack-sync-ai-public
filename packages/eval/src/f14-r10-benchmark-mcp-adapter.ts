/**
 * F14-R10.2 benchmark-only MCP adapter surface (library harness).
 *
 * Reuses existing internal hybrid assembly / compact representation operations.
 * Does NOT register tools in the production MCP server (19-tool registry unchanged).
 * Does NOT enable unsafe history-based suppression.
 * Session deduplication may be exercised only with explicit simulated acknowledgement
 * and must not be reported as a proven real-client capability.
 */
export const F14_R10_BENCHMARK_ADAPTER_VERSION = '1.0.0' as const;

export type FeatureAccessChannel =
  | 'production-mcp'
  | 'experimental-mcp-mode'
  | 'benchmark-only-adapter'
  | 'library-harness-only';

export interface FeatureAvailabilityRow {
  readonly feature: string;
  readonly channels: readonly FeatureAccessChannel[];
  readonly liveAgentClaimAllowed: boolean;
  readonly note: string;
}

export interface BenchmarkAdapterAssemblyOptions {
  readonly embeddingWeight: 0;
  readonly rankingMode: 'off';
  readonly packingPolicy: 'adaptive-combined';
  readonly representation: 'compact';
  readonly optimizedRefs: boolean;
  readonly simulatedSessionAck: boolean;
}

/** Documented access matrix for R9/R10 experimental surfaces. */
export function benchmarkFeatureAccessMatrix(): readonly FeatureAvailabilityRow[] {
  return [
    {
      feature: 'get_task_context production defaults',
      channels: ['production-mcp'],
      liveAgentClaimAllowed: true,
      note: 'One of 19 production tools; schemas unchanged.',
    },
    {
      feature: 'experimental-hybrid-combined packing',
      channels: ['experimental-mcp-mode', 'library-harness-only'],
      liveAgentClaimAllowed: true,
      note: 'Opt-in mode=experimental-hybrid-combined on get_task_context; not a new tool.',
    },
    {
      feature: 'compact wire representation',
      channels: ['experimental-mcp-mode', 'benchmark-only-adapter', 'library-harness-only'],
      liveAgentClaimAllowed: true,
      note: 'Available via experimental compact envelope; Arm D freezes compact + adaptive-combined.',
    },
    {
      feature: 'optimized reference representation',
      channels: ['benchmark-only-adapter', 'library-harness-only'],
      liveAgentClaimAllowed: false,
      note: 'Library/harness only unless invoked through this benchmark adapter; not a deployed product default.',
    },
    {
      feature: 'text packets / progressive disclosure',
      channels: ['library-harness-only'],
      liveAgentClaimAllowed: false,
      note: 'R9 library evaluation only.',
    },
    {
      feature: 'session deduplication',
      channels: ['library-harness-only'],
      liveAgentClaimAllowed: false,
      note: 'Requires explicit simulated acknowledgement in harness; not proven real-client behavior.',
    },
    {
      feature: 'adaptive ranking (rankingMode)',
      channels: ['library-harness-only', 'benchmark-only-adapter'],
      liveAgentClaimAllowed: false,
      note: 'Arm D keeps rankingMode off; evaluate as separate ablation only.',
    },
    {
      feature: 'context reservation packing',
      channels: ['library-harness-only'],
      liveAgentClaimAllowed: false,
      note: 'KEEP_EXPERIMENTAL; adaptive-combined-reserved ablation only.',
    },
  ];
}

/**
 * Assembly options exposed by the benchmark-only adapter for Arm D-equivalent runs.
 * Optimized refs remain opt-in and default off so Arm D selection stays intact.
 */
export function benchmarkAdapterAssemblyOptions(options?: {
  readonly optimizedRefs?: boolean;
  readonly simulatedSessionAck?: boolean;
}): BenchmarkAdapterAssemblyOptions {
  return {
    embeddingWeight: 0,
    rankingMode: 'off',
    packingPolicy: 'adaptive-combined',
    representation: 'compact',
    optimizedRefs: options?.optimizedRefs === true,
    simulatedSessionAck: options?.simulatedSessionAck === true,
  };
}

export function assertProductionMcpUnchanged(productionToolCount: number): void {
  if (productionToolCount !== 19) {
    throw new Error(
      `Benchmark adapter must not change production MCP registry; expected 19 tools, got ${productionToolCount}`,
    );
  }
}
