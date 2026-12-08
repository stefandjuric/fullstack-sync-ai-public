import { execFileSync, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  COMPACT_CONTEXT_VERSION,
  validateCompactEnvelopeIntegrity,
  type CompactTaskContextEnvelope,
} from '@fssync/context';
import { listFrontendFiles, type FssyncConfig } from '@fssync/core';
import {
  HYBRID_COMPACT_CONTEXT_VERSION,
  type HybridContextEnvelope,
} from '@fssync/retrieval';
import { validateEvalDataset, SYNPRIVX_COMPACT_EVAL_DATASET } from './dataset.js';
import { hybridEnvelopeToStrategyResult } from './hybrid-strategy.js';
import { evaluateStrategyResult } from './metrics.js';
import { compactEnvelopeToStrategyResult } from './strategies.js';
import { createLocalBpeTokenizer } from './tokenizer.js';
import type {
  BehavioralEvidenceRequirement,
  DualTokenCounts,
  EvalDataset,
  EvalTask,
  ReturnedSourceSnippet,
  StrategyResult,
  TaskEvaluationMetrics,
  TokenizerMetadata,
} from './types.js';

export const MCP_BENCHMARK_REPORT_VERSION = '1.0.0' as const;
export const MCP_PROTOCOL_VERSION = '2024-11-05' as const;
export const DEFAULT_MCP_MAX_UTF8_BYTES = 256 * 1024;
export const F6_6B_CHARACTER_BUDGET = 16_000;

export const MCP_BENCHMARK_HARD_LIMITS = Object.freeze({
  maxTasks: 6,
  maxModes: 2,
  maxMeasuredRepetitions: 3,
  maxWarmupRunsPerMode: 1,
  maxWallClockMs: 30 * 60 * 1000,
});

/**
 * Frozen 6-task subset of `synprivx-f6-3d-v2` selected BEFORE execution to honor
 * the F6.6b hard protocol limit (6 tasks x 2 modes x 3 measured repetitions)
 * while preserving:
 * - all 3 F6.6a Phase-1 pilot tasks (`content-editor-editorial-flow`, `saved-bookmark-removal`, `api-contract-changes`)
 * - 3 `dependencies` tasks and 3 `dependents` tasks (balanced directions)
 * - all 3/3 relevant structural diagnostics and the 1/1 task-relevant `analysisOmissions` entry
 * - the 1/1 outside-frontend-scope backend handler requirement
 *
 * Excluded strictly for the 6-task cap (zero post-hoc selection): `reader-bookmark-sync`.
 */
export const F6_6B_FROZEN_TASK_IDS = [
  'content-editor-editorial-flow',
  'saved-bookmark-removal',
  'concurrent-mutation-rollback',
  'explore-search-pagination',
  'auth-cache-isolation',
  'api-contract-changes',
] as const;

export const MCP_BENCHMARK_MODE_IDS = [
  'production-compact-snippets',
  'experimental-hybrid-compact',
] as const;

export type McpBenchmarkModeId = (typeof MCP_BENCHMARK_MODE_IDS)[number];

export interface McpBenchmarkModeConfig {
  readonly id: McpBenchmarkModeId;
  readonly armLabel: string;
  readonly mcpModeArgument: 'omitted-production-default' | 'experimental-hybrid';
  readonly formatArgument: 'compact' | null;
  readonly includeSnippetsArgument: boolean | null;
  readonly passesDescriptionMetadata: boolean;
  readonly passesCanonicalQuery: boolean;
  readonly characterBudget: number;
  readonly expectedEnvelopeVersion: string;
  readonly fixedServerDefaultsNote: string;
}

export const EXPECTED_TASK_RELEVANT_OMISSIONS: Readonly<
  Record<string, readonly { file: string; line: number; reason: string }[]>
> = {
  'content-editor-editorial-flow': [
    {
      file: 'apps/web/src/features/admin/ContentEditorPage.tsx',
      line: 314,
      reason: 'unresolved',
    },
  ],
};

export class McpBenchmarkError extends Error {
  override readonly name = 'McpBenchmarkError';

  constructor(message: string) {
    super(message);
  }
}

export interface McpBenchmarkOptions {
  readonly projectRoot: string;
  readonly configPath?: string;
  readonly dataset?: EvalDataset;
  /** Frozen subset of task IDs from `dataset` (defaults to `F6_6B_FROZEN_TASK_IDS` when using `synprivx-f6-3d-v2`). */
  readonly taskIds?: readonly string[];
  readonly modes?: readonly McpBenchmarkModeId[];
  readonly characterBudget?: number;
  readonly maxUtf8Bytes?: number;
  readonly measuredRepetitions?: number;
  readonly warmupRunsPerMode?: number;
  readonly wallClockCeilingMs?: number;
  readonly callTimeoutMs?: number;
  readonly serverEntry?: string;
  /** Optional override for the interruptible setup worker script (defaults to built `packages/eval/dist/snapshot-worker.js`). */
  readonly setupWorkerEntry?: string;
  /** Optional override for the interruptible finalization worker script (defaults to built `packages/eval/dist/snapshot-worker.js`). */
  readonly finalizeWorkerEntry?: string;
  readonly targetKind?: string;
  readonly reconciliationNote?: string;
  /** Optional clock override for deterministic unit testing of wall-clock ceiling enforcement. */
  readonly nowMs?: () => number;
  /** Optional hook invoked after warm-up and before measured calls (for drift testing only). */
  readonly onAfterWarmup?: (modeId: McpBenchmarkModeId) => void;
}

export interface TargetGitStateRecord {
  readonly status: 'verified' | 'unverifiable';
  readonly gitAvailable: boolean;
  readonly gitHead: string | null;
  readonly workingTreeClean: boolean | null;
  readonly gitStatusShort: readonly string[] | null;
  readonly reason: string | null;
}

export interface HistoricalProvenanceFileRecord {
  readonly present: boolean;
  readonly relativePath: string;
  readonly sha256: string | null;
  readonly status: 'historical-evidence-only' | 'absent';
  readonly proofOfCurrentState: false;
  readonly note: string;
}

export interface ScannerRepoProvenance {
  readonly resolvedFrom: 'scanner-package-location';
  readonly gitAvailable: boolean;
  readonly gitHead: string | null;
  readonly gitBranch: string | null;
  readonly workingTreeClean: boolean | null;
  readonly gitStatusShort: readonly string[] | null;
  readonly gitDiffStat: string | null;
  readonly gitCachedDiffStat: string | null;
  readonly gitDiffSha256: string | null;
  readonly inputFileHashes: Readonly<Record<string, string | null>>;
}

export interface TargetFileHashRecord {
  readonly path: string;
  readonly sha256Before: string | null;
  readonly sha256After: string | null;
  readonly stable: boolean;
}

export interface TargetProvenanceRecord {
  readonly targetKind: string;
  readonly targetRoot: string;
  readonly currentGitStateBefore: TargetGitStateRecord;
  readonly currentGitStateAfter: TargetGitStateRecord;
  readonly historicalProvenanceFile: HistoricalProvenanceFileRecord;
  readonly configFile: TargetFileHashRecord;
  readonly openapiFile: TargetFileHashRecord & {
    readonly operationCount: number;
    readonly expectedSha256: string;
    readonly expectedSha256Matches: boolean;
    readonly expectedOperationCount: number;
    readonly expectedOperationCountMatches: boolean;
  };
  readonly tsconfigFile: TargetFileHashRecord | null;
  readonly frontendRoot: string;
  readonly frontendFileCountBefore: number;
  readonly frontendFileCountAfter: number;
  readonly frontendContentFingerprintBefore: string;
  readonly frontendContentFingerprintAfter: string;
  readonly frontendFileManifest: Readonly<Record<string, string>>;
  readonly referencedTargetFiles: Readonly<Record<string, string | null>>;
  readonly inputsStableDuringRun: boolean;
  readonly changedDuringRun: readonly string[];
}

export interface CodingAgentAvailabilityAssessment {
  readonly supportedWithoutAdditionalPaidApi: boolean;
  readonly executed: boolean;
  readonly reason: string;
  readonly controlsChecked: Readonly<Record<string, boolean>>;
  readonly unavailableMetrics: readonly string[];
  readonly distinctionNote: string;
}

export interface McpReturnedDiagnosticDetail {
  readonly file: string;
  readonly line: number;
  readonly reason: string;
  readonly classification: string | null;
}

export interface McpReturnedOmissionDetail {
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly reason: string;
  readonly detail: string;
}

export interface McpRawCallRecord {
  readonly callSequence: number;
  readonly modeId: McpBenchmarkModeId;
  readonly phase: 'warmup-cold-start' | 'measured-cached';
  readonly taskId: string;
  readonly repetition: number;
  readonly startedAtIso: string;
  readonly finishedAtIso: string;
  readonly durationMs: number;
  readonly jsonRpcRequest: Record<string, unknown>;
  readonly toolArguments: Record<string, unknown>;
  readonly isError: boolean;
  readonly interruptedByCeiling?: boolean;
  readonly transportError: string | null;
  readonly rawText: string;
  readonly rawTextSha256: string;
  readonly canonicalSha256: string | null;
  readonly structuredContentPresent: boolean;
  readonly structuredContentMatchesText: boolean;
  readonly serverTiming: {
    readonly cached: boolean | null;
    readonly analysisDurationMs: number | null;
    readonly assemblyDurationMs: number | null;
  };
  readonly integrityValid: boolean;
  readonly integrityErrors: readonly string[];
}

export interface McpModeSessionSummary {
  readonly modeId: McpBenchmarkModeId;
  readonly serverEntry: string;
  readonly serverStartupAndHandshakeMs: number;
  readonly listedTools: readonly string[];
  readonly toolDiscoveryPreserved: boolean;
  readonly serverStderr: string;
  readonly warmupColdStart: {
    readonly executed: boolean;
    readonly taskId: string | null;
    readonly durationMs: number | null;
    readonly isError: boolean | null;
    readonly integrityValid: boolean | null;
    readonly integrityErrors: readonly string[];
    readonly serverReportedCached: boolean | null;
    readonly serverReportedAnalysisDurationMs: number | null;
    readonly serverReportedAssemblyDurationMs: number | null;
    readonly label: string;
  };
}

export interface McpTaskModeLatencySummary {
  readonly scope: 'cached-retrieval-only';
  readonly repetitionCount: number;
  readonly samplesMs: readonly number[];
  readonly minMs: number | null;
  readonly medianMs: number | null;
  readonly meanMs: number | null;
  readonly maxMs: number | null;
}

export interface McpTaskModeResult {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly modeId: McpBenchmarkModeId;
  readonly characterBudget: number;
  readonly plannedRepetitions: number;
  readonly completedRepetitions: number;
  readonly errorCount: number;
  readonly integrityFailureCount: number;
  readonly repeatRawIdentical: boolean | null;
  readonly repeatCanonicalIdentical: boolean | null;
  readonly cachedLatency: McpTaskModeLatencySummary;
  readonly size: {
    readonly serializedCharacters: number;
    readonly utf8Bytes: number;
    readonly tokenizerCounts: DualTokenCounts;
    readonly sourceTextChars: number;
    readonly sourceSharePercent: number;
  } | null;
  readonly coverage: {
    readonly analyzableRequirements: number;
    readonly outsideScopeRequirements: number;
    readonly completeRequirements: number;
    readonly partialRequirements: number;
    readonly missingAnalyzableRequirements: number;
    readonly rawMissingRequirements: number;
    readonly matchedAnalyzableFragments: number;
    readonly totalAnalyzableFragments: number;
    readonly fragmentCoverageRate: number | null;
    readonly relevantUnitsRetrieved: number;
    readonly totalRelevantUnits: number;
    readonly snapshotPresentRelevantUnits: number;
    readonly microRecall: number;
    readonly microSnapshotRecall: number | null;
    readonly mrr: number;
    readonly discoveryMrr: number;
    readonly precisionAt5: number;
    readonly precisionAt10: number;
    readonly recallAt10: number;
    readonly confirmedIrrelevantRetrieved: number;
    readonly unjudgedRetrieved: number;
    readonly uniqueSourceLines: number;
    readonly duplicateOrOverlappingLines: number;
    readonly snippetsOrChunksRetained: number;
    readonly requirementDetails: readonly {
      readonly id: string;
      readonly title: string;
      readonly scope: 'analyzable' | 'outside-frontend-scope';
      readonly status: 'complete' | 'partial' | 'missing';
      readonly failureReason: string;
      readonly matchedFragments: number;
      readonly totalFragments: number;
    }[];
  } | null;
  readonly operations: {
    readonly relevantExpected: number;
    readonly relevantRetained: number;
    readonly totalReturned: number;
    readonly retainedUnits: readonly string[];
  } | null;
  readonly diagnostics: {
    readonly relevantExpected: number;
    readonly relevantRetained: number;
    readonly totalReturned: number;
    readonly globalCountReported: number | null;
    readonly retainedRelevantUnits: readonly string[];
    readonly returnedDetails: readonly McpReturnedDiagnosticDetail[];
  } | null;
  readonly omissions: {
    readonly budgetTruncated: boolean;
    readonly analysisOmissionsReturnedCount: number;
    readonly taskRelevantAnalysisOmissionsExpected: number;
    readonly taskRelevantAnalysisOmissionsRetained: number;
    readonly analysisOmissionsDetails: readonly McpReturnedOmissionDetail[];
    readonly omittedByBudget: {
      readonly nodes: number;
      readonly relationships: number;
      readonly diagnostics: number;
      readonly operations: number;
      readonly analysisOmissions: number;
      readonly snippetsOrChunks: number;
    };
  } | null;
  readonly integrity: {
    readonly valid: boolean;
    readonly errors: readonly string[];
    readonly envelopeVersion: string | null;
    readonly chunksUntrusted: boolean | null;
    readonly serverVerifiedFlag: boolean | null;
  };
  readonly referencedFiles: readonly string[];
  readonly errors: readonly string[];
}

export interface McpModeAggregateSummary {
  readonly modeId: McpBenchmarkModeId;
  readonly armLabel: string;
  readonly tasksCompleted: number;
  readonly plannedMeasuredCalls: number;
  readonly completedMeasuredCalls: number;
  readonly errorCalls: number;
  readonly integrityFailureCalls: number;
  readonly tasksWithCanonicalDeterminism: number;
  readonly tasksWithRawDeterminism: number;
  readonly serverStartupAndHandshakeMs: number;
  readonly coldStartWarmupMs: number | null;
  readonly cachedLatencyMedianAcrossTasksMs: number | null;
  readonly cachedLatencyMinMs: number | null;
  readonly cachedLatencyMaxMs: number | null;
  readonly totalSerializedCharacters: number;
  readonly meanSerializedCharacters: number;
  readonly totalUtf8Bytes: number;
  readonly meanUtf8Bytes: number;
  readonly totalO200kTokens: number;
  readonly meanO200kTokens: number;
  readonly totalCl100kTokens: number;
  readonly meanCl100kTokens: number;
  readonly meanSourceSharePercent: number;
  readonly analyzableRequirementsComplete: number;
  readonly analyzableRequirementsPartial: number;
  readonly analyzableRequirementsMissing: number;
  readonly analyzableRequirementsTotal: number;
  readonly outsideScopeRequirementsTotal: number;
  readonly matchedAnalyzableFragments: number;
  readonly totalAnalyzableFragments: number;
  readonly fragmentCoverageRate: number | null;
  readonly relevantUnitsRetrieved: number;
  readonly totalRelevantUnits: number;
  readonly snapshotPresentRelevantUnits: number;
  readonly microRecall: number;
  readonly microSnapshotRecall: number | null;
  readonly meanMrr: number;
  readonly meanDiscoveryMrr: number;
  readonly relevantOperationsRetained: number;
  readonly relevantOperationsExpected: number;
  readonly relevantDiagnosticsRetained: number;
  readonly relevantDiagnosticsExpected: number;
  readonly totalDiagnosticsReturned: number;
  readonly taskRelevantAnalysisOmissionsRetained: number;
  readonly taskRelevantAnalysisOmissionsExpected: number;
  readonly totalAnalysisOmissionsReturned: number;
  readonly totalSnippetsOrChunksRetained: number;
  readonly totalUniqueSourceLines: number;
}

export interface McpInterruptedOperation {
  readonly phase:
    | 'setup'
    | 'mcp-initialize'
    | 'warmup-cold-start'
    | 'measured-cached'
    | 'finalization';
  readonly modeId: McpBenchmarkModeId | null;
  readonly taskId: string | null;
  readonly repetition: number | null;
  readonly reason: string;
  readonly elapsedMsAtInterrupt: number;
  readonly childTerminated: boolean;
  readonly childPid: number | null;
}

export interface McpBenchmarkReport {
  readonly reportVersion: typeof MCP_BENCHMARK_REPORT_VERSION;
  readonly iteration: 'F6.6b';
  readonly generatedAt: string;
  readonly completed: boolean;
  readonly stoppedEarlyDueToCeiling: boolean;
  readonly finalizationCompleted?: boolean;
  readonly interruptedOperation?: McpInterruptedOperation | null;
  readonly elapsedWallClockMs: number;
  readonly protocol: {
    readonly datasetId: string;
    readonly datasetVersion: string;
    readonly frozenTaskIds: readonly string[];
    readonly reconciliationNote: string;
    readonly hardLimits: typeof MCP_BENCHMARK_HARD_LIMITS;
    readonly configuredLimits: {
      readonly taskCount: number;
      readonly modeCount: number;
      readonly measuredRepetitions: number;
      readonly warmupRunsPerMode: number;
      readonly wallClockCeilingMs: number;
      readonly callTimeoutMs: number;
    };
    readonly characterBudget: number;
    readonly maxUtf8Bytes: number;
    readonly modes: readonly McpBenchmarkModeConfig[];
    readonly protocolConfigSha256: string;
    readonly frozenTasksAndLabelsSha256: string;
    readonly tokenizers: {
      readonly o200k_base: TokenizerMetadata;
      readonly cl100k_base: TokenizerMetadata;
    };
  };
  readonly environment: {
    readonly nodeVersion: string;
    readonly pnpmVersion: string | null;
    readonly platform: string;
    readonly arch: string;
    readonly cpuModel: string;
    readonly availableParallelism: number;
    readonly mcpServerEntry: string;
    readonly mcpServerEntrySha256: string | null;
  };
  readonly provenance: {
    readonly scannerRepo: ScannerRepoProvenance;
    readonly targetRepo: TargetProvenanceRecord;
    readonly provenanceGaps: readonly string[];
  };
  readonly codingAgentAssessment: CodingAgentAvailabilityAssessment;
  readonly sessions: readonly McpModeSessionSummary[];
  readonly aggregates: readonly McpModeAggregateSummary[];
  readonly results: readonly McpTaskModeResult[];
  readonly limitations: readonly string[];
}

export interface McpBenchmarkRawArtifact {
  readonly artifactVersion: typeof MCP_BENCHMARK_REPORT_VERSION;
  readonly generatedAt: string;
  readonly protocolConfigSha256: string;
  readonly frozenTasksAndLabelsSha256: string;
  readonly calls: readonly McpRawCallRecord[];
}

export interface RunMcpBenchmarkOutput {
  readonly report: McpBenchmarkReport;
  readonly rawArtifact: McpBenchmarkRawArtifact;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

class McpRequestTimeoutError extends Error {
  override readonly name = 'McpRequestTimeoutError';
  readonly timeoutMs: number;

  constructor(message: string, timeoutMs: number) {
    super(message);
    this.timeoutMs = timeoutMs;
  }
}

const SUPPORTS_PROCESS_GROUPS = process.platform !== 'win32';

function isProcessGroupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    // EPERM indicates at least one process in the group exists; ESRCH means none remain.
    return code === 'EPERM';
  }
}

function signalProcessTree(
  child: ChildProcess,
  signal: NodeJS.Signals,
  useProcessGroup: boolean,
): void {
  const pid = child.pid;
  if (useProcessGroup && pid !== undefined && pid > 0) {
    try {
      process.kill(-pid, signal);
    } catch {
      // Process group may already have exited; still try direct child signal below.
    }
  }
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill(signal);
    } catch {
      // Direct child may have already exited.
    }
  }
}

async function terminateChildProcess(
  child: ChildProcess,
  useProcessGroup = SUPPORTS_PROCESS_GROUPS,
  graceMs = 300,
): Promise<boolean> {
  const pid = child.pid;
  const isFullyTerminated = (): boolean => {
    const directExited = child.exitCode !== null || child.signalCode !== null;
    if (!directExited) return false;
    if (useProcessGroup && pid !== undefined && pid > 0) {
      return !isProcessGroupAlive(pid);
    }
    return true;
  };

  if (isFullyTerminated()) {
    return true;
  }

  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (terminated: boolean): void => {
      if (settled) return;
      settled = true;
      clearInterval(pollTimer);
      clearTimeout(sigkillTimer);
      clearTimeout(hardTimer);
      resolve(terminated);
    };

    const checkDone = (): void => {
      if (isFullyTerminated()) {
        finish(true);
      }
    };

    child.once('exit', checkDone);
    child.once('close', checkDone);

    signalProcessTree(child, 'SIGTERM', useProcessGroup);
    checkDone();
    if (settled) return;

    const pollTimer = setInterval(checkDone, 25);

    const sigkillTimer = setTimeout(() => {
      if (!isFullyTerminated()) {
        signalProcessTree(child, 'SIGKILL', useProcessGroup);
        checkDone();
      }
    }, graceMs);

    const hardTimer = setTimeout(() => {
      finish(isFullyTerminated());
    }, graceMs + 1000);
  });
}

export interface SetupWorkerPayload {
  readonly targetGitBefore: TargetGitStateRecord;
  readonly historicalProvenanceFile: HistoricalProvenanceFileRecord;
  readonly configPathRel: string;
  readonly configSha256Before: string | null;
  readonly openapiPathRel: string;
  readonly openapiSha256Before: string | null;
  readonly openapiOperationCount: number;
  readonly tsconfigPathRel: string;
  readonly tsconfigSha256Before: string | null;
  readonly frontendRoot: string;
  readonly frontendBefore: {
    readonly fingerprint: string;
    readonly manifest: Record<string, string>;
    readonly fileCount: number;
  };
  readonly snapshotUnits: readonly string[];
  readonly globalDiagnosticCount: number;
}

export interface FinalizeWorkerInput {
  readonly projectRoot: string;
  readonly configPath: string;
  readonly scannerRepoDir: string;
  readonly serverEntry: string;
  readonly referencedFiles: readonly string[];
  readonly frontendBeforeManifest: Readonly<Record<string, string>>;
}

export interface FinalizeWorkerPayload {
  readonly targetGitAfter: TargetGitStateRecord;
  readonly configSha256After: string | null;
  readonly openapiSha256After: string | null;
  readonly tsconfigSha256After: string | null;
  readonly frontendAfter: {
    readonly fingerprint: string;
    readonly manifest: Record<string, string>;
    readonly fileCount: number;
  };
  readonly referencedTargetFiles: Record<string, string | null>;
  readonly scannerRepo: ScannerRepoProvenance;
  readonly pnpmVersion: string | null;
  readonly mcpServerEntrySha256: string | null;
  readonly codingAgentAssessment: CodingAgentAvailabilityAssessment;
}

interface WorkerCeilingExceeded {
  readonly status: 'ceiling-exceeded';
  readonly childPid: number | null;
  readonly childTerminated: boolean;
  readonly stderr: string;
}

async function runJsonWorkerWithDeadline<TOutput>(params: {
  readonly workerEntry: string;
  readonly args: readonly string[];
  readonly stdinJson?: string;
  readonly timeoutMs: number;
  readonly label: string;
}): Promise<{ readonly status: 'ok'; readonly payload: TOutput } | WorkerCeilingExceeded> {
  const effectiveTimeoutMs = Math.max(1, Math.ceil(params.timeoutMs));
  const child = spawn(process.execPath, [params.workerEntry, ...params.args], {
    stdio: [params.stdinJson !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    env: { ...process.env },
    detached: SUPPORTS_PROCESS_GROUPS,
  });
  const childPid = child.pid ?? null;
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => stdoutChunks.push(chunk));
  child.stderr?.on('data', (chunk: string) => stderrChunks.push(chunk));

  if (params.stdinJson !== undefined && child.stdin) {
    child.stdin.on('error', () => {
      // Child may exit or be terminated before reading stdin.
    });
    child.stdin.end(params.stdinJson, 'utf8');
  }

  return await new Promise<
    { readonly status: 'ok'; readonly payload: TOutput } | WorkerCeilingExceeded
  >((resolve, reject) => {
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      void terminateChildProcess(child, SUPPORTS_PROCESS_GROUPS).then((childTerminated) => {
        if (settled) return;
        settled = true;
        resolve({
          status: 'ceiling-exceeded',
          childPid,
          childTerminated,
          stderr: stderrChunks.join(''),
        });
      });
    }, effectiveTimeoutMs);

    child.once('error', (error) => {
      if (settled || timedOut) return;
      settled = true;
      clearTimeout(timer);
      reject(new McpBenchmarkError(`Failed to spawn ${params.label} worker: ${error.message}`));
    });

    child.once('close', (code, signal) => {
      if (settled || timedOut) return;
      settled = true;
      clearTimeout(timer);
      const cleanupDescendants =
        SUPPORTS_PROCESS_GROUPS && childPid !== null && isProcessGroupAlive(childPid)
          ? terminateChildProcess(child, SUPPORTS_PROCESS_GROUPS)
          : Promise.resolve(true);
      void cleanupDescendants.then(() => {
        if (code !== 0) {
          const stderrText = stderrChunks.join('').trim();
          reject(
            new McpBenchmarkError(
              `${params.label} worker failed (code=${String(code)}, signal=${String(signal)})${stderrText ? `: ${stderrText}` : '.'}`,
            ),
          );
          return;
        }
        try {
          const parsed = JSON.parse(stdoutChunks.join('')) as TOutput;
          resolve({ status: 'ok', payload: parsed });
        } catch (error) {
          reject(
            new McpBenchmarkError(
              `Failed to parse ${params.label} worker output: ${error instanceof Error ? error.message : String(error)}`,
            ),
          );
        }
      });
    });
  });
}

class StdioMcpClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly rl: readline.Interface;
  private readonly pending = new Map<
    number,
    {
      resolve: (response: JsonRpcResponse) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  private readonly stderrChunks: string[] = [];
  private nextId = 1;
  private closed = false;
  private exitError: Error | null = null;

  constructor(serverEntry: string) {
    this.child = spawn(process.execPath, [serverEntry], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
      detached: SUPPORTS_PROCESS_GROUPS,
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      this.stderrChunks.push(chunk);
    });
    this.rl = readline.createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: JsonRpcResponse;
      try {
        parsed = JSON.parse(trimmed) as JsonRpcResponse;
      } catch {
        return;
      }
      if (typeof parsed.id === 'number') {
        const entry = this.pending.get(parsed.id);
        if (entry) {
          clearTimeout(entry.timer);
          this.pending.delete(parsed.id);
          entry.resolve(parsed);
        }
      }
    });
    this.child.on('exit', (code, signal) => {
      this.closed = true;
      const err = new Error(
        `MCP server exited unexpectedly (code=${String(code)}, signal=${String(signal)}).`,
      );
      this.exitError = err;
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(err);
      }
    });
    this.child.on('error', (err) => {
      this.closed = true;
      this.exitError = err;
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(err);
      }
    });
  }

  get pid(): number | null {
    return this.child.pid ?? null;
  }

  get stderr(): string {
    return this.stderrChunks.join('');
  }

  async initialize(timeoutMs: number): Promise<{ listedTools: string[]; handshakeMs: number }> {
    const start = performance.now();
    const deadline = start + Math.max(1, Math.ceil(timeoutMs));
    const initResp = await this.request(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'fssync-f6-6b-mcp-benchmark', version: '0.1.0' },
      },
      Math.max(1, Math.ceil(deadline - performance.now())),
    );
    if (initResp.error) {
      throw new McpBenchmarkError(
        `MCP initialize failed (${initResp.error.code}): ${initResp.error.message}`,
      );
    }
    this.notify('notifications/initialized');
    const remainingForList = deadline - performance.now();
    if (remainingForList <= 0) {
      throw new McpRequestTimeoutError(
        `MCP handshake exceeded deadline (${Math.ceil(timeoutMs)} ms) before tools/list.`,
        timeoutMs,
      );
    }
    const listResp = await this.request('tools/list', {}, Math.max(1, Math.ceil(remainingForList)));
    if (listResp.error) {
      throw new McpBenchmarkError(
        `MCP tools/list failed (${listResp.error.code}): ${listResp.error.message}`,
      );
    }
    const toolsRaw = (listResp.result?.tools as Array<{ name?: string }> | undefined) ?? [];
    const listedTools = toolsRaw
      .map((tool) => tool.name)
      .filter((name): name is string => typeof name === 'string')
      .sort((a, b) => a.localeCompare(b));
    return {
      listedTools,
      handshakeMs: round3(performance.now() - start),
    };
  }

  async callTool(
    name: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<{
    jsonRpcRequest: Record<string, unknown>;
    response: JsonRpcResponse;
    startedAtIso: string;
    finishedAtIso: string;
    durationMs: number;
  }> {
    const id = this.nextId;
    this.nextId += 1;
    const jsonRpcRequest: Record<string, unknown> = {
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    };
    const startedAtIso = new Date().toISOString();
    const start = performance.now();
    const response = await this.sendWithId(id, jsonRpcRequest, timeoutMs);
    const durationMs = round3(performance.now() - start);
    const finishedAtIso = new Date().toISOString();
    return { jsonRpcRequest, response, startedAtIso, finishedAtIso, durationMs };
  }

  async terminateImmediately(): Promise<boolean> {
    this.closed = true;
    this.rl.close();
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(new Error('MCP server process terminated.'));
    }
    try {
      this.child.stdin.destroy();
    } catch {
      // Ignore already-closed stdin.
    }
    return await terminateChildProcess(this.child, SUPPORTS_PROCESS_GROUPS);
  }

  async close(): Promise<void> {
    if (this.closed) {
      this.rl.close();
      await terminateChildProcess(this.child, SUPPORTS_PROCESS_GROUPS);
      return;
    }
    this.closed = true;
    this.rl.close();
    try {
      this.child.stdin.end();
    } catch {
      // Ignore already-closed stdin.
    }
    const exitedGracefully = await new Promise<boolean>((resolve) => {
      if (this.child.exitCode !== null || this.child.signalCode !== null) {
        resolve(true);
        return;
      }
      const graceTimer = setTimeout(() => resolve(false), 1000);
      this.child.once('exit', () => {
        clearTimeout(graceTimer);
        resolve(true);
      });
    });
    const pid = this.child.pid;
    if (
      !exitedGracefully ||
      (SUPPORTS_PROCESS_GROUPS && pid !== undefined && isProcessGroupAlive(pid))
    ) {
      await terminateChildProcess(this.child, SUPPORTS_PROCESS_GROUPS);
    }
  }

  private notify(method: string): void {
    if (this.closed) return;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`, 'utf8');
  }

  private request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<JsonRpcResponse> {
    const id = this.nextId;
    this.nextId += 1;
    return this.sendWithId(id, { jsonrpc: '2.0', id, method, params }, timeoutMs);
  }

  private sendWithId(
    id: number,
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<JsonRpcResponse> {
    if (this.closed) {
      return Promise.reject(this.exitError ?? new Error('MCP client is closed.'));
    }
    const effectiveTimeoutMs = Math.max(1, Math.ceil(timeoutMs));
    return new Promise<JsonRpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new McpRequestTimeoutError(
            `MCP request ${id} timed out after ${effectiveTimeoutMs} ms.`,
            effectiveTimeoutMs,
          ),
        );
      }, effectiveTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8');
    });
  }
}

export function buildModeConfig(
  modeId: McpBenchmarkModeId,
  characterBudget: number,
): McpBenchmarkModeConfig {
  if (modeId === 'production-compact-snippets') {
    return {
      id: 'production-compact-snippets',
      armLabel: 'Control Arm A — Production MCP (mode omitted, format="compact", includeSnippets=true)',
      mcpModeArgument: 'omitted-production-default',
      formatArgument: 'compact',
      includeSnippetsArgument: true,
      passesDescriptionMetadata: true,
      passesCanonicalQuery: false,
      characterBudget,
      expectedEnvelopeVersion: `compact-${COMPACT_CONTEXT_VERSION}`,
      fixedServerDefaultsNote:
        'Production get_task_context default path (mode omitted); description is stored as metadata only (descriptionUsedForRetrieval: false); bounded AST snippets enabled.',
    };
  }
  return {
    id: 'experimental-hybrid-compact',
    armLabel: 'Treatment Arm B — Experimental Compact Hybrid MCP (mode="experimental-hybrid")',
    mcpModeArgument: 'experimental-hybrid',
    formatArgument: null,
    includeSnippetsArgument: null,
    passesDescriptionMetadata: false,
    passesCanonicalQuery: true,
    characterBudget,
    expectedEnvelopeVersion: HYBRID_COMPACT_CONTEXT_VERSION,
    fixedServerDefaultsNote:
      'Explicit opt-in mode="experimental-hybrid" with server-enforced F6.5c defaults: compact (0.2.0-experimental-compact), rank-first, diagnosticScopeHops=1, maxOneHopDiagnostics=6, RRF k=60 (graph 0.55 / BM25 0.45), orphan preservation enabled, fail-closed receipt & freshness verification.',
  };
}

export function buildMcpToolArguments(params: {
  readonly modeId: McpBenchmarkModeId;
  readonly projectRoot: string;
  readonly configPath?: string;
  readonly task: EvalTask;
  readonly characterBudget: number;
}): Record<string, unknown> {
  const { modeId, projectRoot, configPath, task, characterBudget } = params;
  const canonicalText = (task.query.description ?? task.title).trim();
  const base: Record<string, unknown> = {
    projectPath: projectRoot,
    ...(configPath ? { configPath } : {}),
    ...(task.query.nodeIds ? { nodeIds: [...task.query.nodeIds] } : {}),
    ...(task.query.symbols ? { symbols: structuredClone(task.query.symbols) } : {}),
    ...(task.query.files ? { files: [...task.query.files] } : {}),
    ...(task.query.operations ? { operations: structuredClone(task.query.operations) } : {}),
    direction: task.query.direction,
    maxDepth: task.query.maxDepth,
    relation: task.query.relation,
    ...(task.query.edgeType ? { edgeType: task.query.edgeType } : {}),
    ...(task.query.classifications ? { classifications: [...task.query.classifications] } : {}),
    characterBudget,
  };

  if (modeId === 'production-compact-snippets') {
    // Deliberately omit `mode` so the benchmark exercises the real production default path.
    return {
      ...base,
      format: 'compact',
      includeSnippets: true,
      description: canonicalText,
    };
  }

  return {
    ...base,
    mode: 'experimental-hybrid',
    query: canonicalText,
  };
}

export function verifyProductionCompactMcpResponse(params: {
  readonly rawText: string;
  readonly structuredContent: unknown;
  readonly characterBudget: number;
  readonly maxUtf8Bytes: number;
  readonly targetRoot: string;
}): {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly envelope: CompactTaskContextEnvelope | null;
  readonly structuredContentMatchesText: boolean;
} {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.rawText);
  } catch (error) {
    return {
      valid: false,
      errors: [`Invalid JSON in production MCP response: ${error instanceof Error ? error.message : String(error)}`],
      envelope: null,
      structuredContentMatchesText: false,
    };
  }

  const structuredContentMatchesText =
    params.structuredContent !== undefined &&
    JSON.stringify(params.structuredContent) === params.rawText;
  if (!structuredContentMatchesText) {
    errors.push('structuredContent does not match serialized content[0].text payload.');
  }

  const envelope = parsed as CompactTaskContextEnvelope;
  if (!envelope || typeof envelope !== 'object') {
    return {
      valid: false,
      errors: ['Production MCP response is not a JSON object.'],
      envelope: null,
      structuredContentMatchesText,
    };
  }

  if (envelope.ok !== true) errors.push('Expected ok === true on production compact envelope.');
  if (envelope.format !== 'compact') {
    errors.push(
      `Expected format === "compact", got "${String((envelope as unknown as Record<string, unknown>).format)}".`,
    );
  }
  if (envelope.compactVersion !== COMPACT_CONTEXT_VERSION) {
    errors.push(
      `Expected compactVersion === "${COMPACT_CONTEXT_VERSION}", got "${String(envelope.compactVersion)}".`,
    );
  }
  if (envelope.descriptionUsedForRetrieval !== false) {
    errors.push('Expected descriptionUsedForRetrieval === false.');
  }
  if (envelope.query?.includeSnippets !== true) {
    errors.push('Expected query.includeSnippets === true on production compact+snippets arm.');
  }

  try {
    const integrity = validateCompactEnvelopeIntegrity(envelope);
    if (!integrity.valid) {
      for (const err of integrity.errors) {
        errors.push(`compact-integrity: ${err}`);
      }
    }
  } catch (error) {
    errors.push(
      `compact-integrity-exception: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const utf16Chars = params.rawText.length;
  const utf8Bytes = Buffer.byteLength(params.rawText, 'utf8');
  if (utf16Chars > params.characterBudget) {
    errors.push(
      `Production response UTF-16 length (${utf16Chars}) exceeds characterBudget (${params.characterBudget}).`,
    );
  }
  if (utf8Bytes > params.maxUtf8Bytes) {
    errors.push(
      `Production response UTF-8 size (${utf8Bytes}) exceeds maxUtf8Bytes (${params.maxUtf8Bytes}).`,
    );
  }
  if (params.targetRoot && params.rawText.includes(params.targetRoot)) {
    errors.push('Production response leaked absolute targetRoot path.');
  }

  return {
    valid: errors.length === 0,
    errors,
    envelope,
    structuredContentMatchesText,
  };
}

export function verifyExperimentalHybridMcpResponse(params: {
  readonly rawText: string;
  readonly structuredContent: unknown;
  readonly characterBudget: number;
  readonly maxUtf8Bytes: number;
  readonly targetRoot: string;
}): {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly envelope: HybridContextEnvelope | null;
  readonly structuredContentMatchesText: boolean;
} {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.rawText);
  } catch (error) {
    return {
      valid: false,
      errors: [
        `Invalid JSON in experimental hybrid MCP response: ${error instanceof Error ? error.message : String(error)}`,
      ],
      envelope: null,
      structuredContentMatchesText: false,
    };
  }

  const structuredContentMatchesText =
    params.structuredContent !== undefined &&
    JSON.stringify(params.structuredContent) === params.rawText;
  if (!structuredContentMatchesText) {
    errors.push('structuredContent does not match serialized content[0].text payload.');
  }

  const envelope = parsed as HybridContextEnvelope;
  if (!envelope || typeof envelope !== 'object') {
    return {
      valid: false,
      errors: ['Experimental hybrid MCP response is not a JSON object.'],
      envelope: null,
      structuredContentMatchesText,
    };
  }

  if (envelope.version !== HYBRID_COMPACT_CONTEXT_VERSION) {
    errors.push(
      `Expected version === "${HYBRID_COMPACT_CONTEXT_VERSION}", got "${String(envelope.version)}".`,
    );
  }
  if (envelope.experimental !== true) errors.push('Expected experimental === true.');
  if (envelope.chunksUntrusted !== true) errors.push('Expected chunksUntrusted === true.');
  if (envelope.retrieval?.verified !== true) errors.push('Expected retrieval.verified === true.');
  if (envelope.retrieval?.mode !== 'hybrid') {
    errors.push(`Expected retrieval.mode === "hybrid", got "${String(envelope.retrieval?.mode)}".`);
  }
  if (envelope.retrieval?.packing !== 'rank-first') {
    errors.push(
      `Expected retrieval.packing === "rank-first", got "${String(envelope.retrieval?.packing)}".`,
    );
  }
  const rrf = envelope.retrieval?.rrf;
  if (
    !Array.isArray(rrf) ||
    rrf.length !== 3 ||
    rrf[0] !== 60 ||
    rrf[1] !== 0.55 ||
    rrf[2] !== 0.45
  ) {
    errors.push(`Expected fixed F6.5c RRF defaults [60, 0.55, 0.45], got ${JSON.stringify(rrf)}.`);
  }
  if (envelope.retrieval?.corpusFp !== undefined || envelope.retrieval?.graphFp !== undefined) {
    errors.push('Compact experimental envelope must not emit inline corpusFp/graphFp.');
  }

  const uncertainty = Array.isArray(envelope.uncertainty) ? envelope.uncertainty : [];
  if (!uncertainty.includes('static-reachability-only')) {
    errors.push('uncertainty must include "static-reachability-only".');
  }
  if (!uncertainty.includes('source-chunks-untrusted-data')) {
    errors.push('uncertainty must include "source-chunks-untrusted-data".');
  }

  const utf16Chars = params.rawText.length;
  const utf8Bytes = Buffer.byteLength(params.rawText, 'utf8');
  if (envelope.budget?.characterBudget !== params.characterBudget) {
    errors.push(
      `Expected budget.characterBudget === ${params.characterBudget}, got ${String(envelope.budget?.characterBudget)}.`,
    );
  }
  if (envelope.budget?.serializedCharacters !== utf16Chars) {
    errors.push(
      `budget.serializedCharacters (${String(envelope.budget?.serializedCharacters)}) !== actual UTF-16 length (${utf16Chars}).`,
    );
  }
  if (envelope.budget?.utf8Bytes !== utf8Bytes) {
    errors.push(
      `budget.utf8Bytes (${String(envelope.budget?.utf8Bytes)}) !== actual UTF-8 byte size (${utf8Bytes}).`,
    );
  }
  if (utf16Chars > params.characterBudget) {
    errors.push(
      `Experimental hybrid UTF-16 length (${utf16Chars}) exceeds characterBudget (${params.characterBudget}).`,
    );
  }
  if (utf8Bytes > params.maxUtf8Bytes) {
    errors.push(
      `Experimental hybrid UTF-8 size (${utf8Bytes}) exceeds maxUtf8Bytes (${params.maxUtf8Bytes}).`,
    );
  }
  if (params.targetRoot && params.rawText.includes(params.targetRoot)) {
    errors.push('Experimental hybrid response leaked absolute targetRoot path.');
  }

  // Wire-level reference integrity checks over files, nodes, operations, diagnostics, omissions, and chunks.
  const files = envelope.files && typeof envelope.files === 'object' ? envelope.files : null;
  if (!files) {
    errors.push('Missing files table on experimental hybrid envelope.');
  } else {
    const fileKeys = new Set(Object.keys(files));
    for (const node of envelope.nodes ?? []) {
      const fRef = node[3];
      if (fRef !== null && !fileKeys.has(fRef)) {
        errors.push(`Node ${node[0]} references unknown file ref "${fRef}".`);
      }
    }
    for (const op of envelope.operations ?? []) {
      for (const cs of op.callsites ?? []) {
        if (!fileKeys.has(cs[0])) {
          errors.push(`Operation ${op.method} ${op.path} callsite references unknown file ref "${cs[0]}".`);
        }
      }
    }
    for (const diag of envelope.diagnostics ?? []) {
      if (!fileKeys.has(diag[0])) {
        errors.push(`Diagnostic at line ${diag[1]} references unknown file ref "${diag[0]}".`);
      }
    }
    for (const om of envelope.analysisOmissions ?? []) {
      if (!fileKeys.has(om.f)) {
        errors.push(`Analysis omission at line ${om.line} references unknown file ref "${om.f}".`);
      }
    }
    for (const chunk of envelope.chunks ?? []) {
      if (!fileKeys.has(chunk.f)) {
        errors.push(`Chunk ${chunk.r} references unknown file ref "${chunk.f}".`);
      }
      if (!Array.isArray(chunk.span) || chunk.span.length !== 4 || chunk.span[2] < chunk.span[0]) {
        errors.push(`Chunk ${chunk.r} has invalid line span ${JSON.stringify(chunk.span)}.`);
      }
      if (typeof chunk.text !== 'string' || chunk.text.length === 0) {
        errors.push(`Chunk ${chunk.r} has empty or non-string text.`);
      }
      if (chunk.hash !== undefined || chunk.untrusted !== undefined) {
        errors.push(`Compact chunk ${chunk.r} must not emit inline hash or untrusted flag.`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    envelope,
    structuredContentMatchesText,
  };
}

export function captureTargetGitState(
  targetRoot: string,
  timeoutMs = 5000,
): TargetGitStateRecord {
  const effectiveTimeoutMs = Math.max(1, Math.ceil(timeoutMs));
  try {
    const gitHead = execFileSync('git', ['-C', targetRoot, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: effectiveTimeoutMs,
    }).trim();
    const rawStatus = execFileSync('git', ['-C', targetRoot, 'status', '--short'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: effectiveTimeoutMs,
    });
    const gitStatusShort = rawStatus
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);
    return {
      status: 'verified',
      gitAvailable: true,
      gitHead: gitHead.length > 0 ? gitHead : null,
      workingTreeClean: gitStatusShort.length === 0,
      gitStatusShort,
      reason: null,
    };
  } catch {
    return {
      status: 'unverifiable',
      gitAvailable: false,
      gitHead: null,
      workingTreeClean: null,
      gitStatusShort: null,
      reason:
        'Target directory does not expose an accessible Git repository (.git missing or git command failed); current commit SHA and working-tree cleanliness are unverifiable.',
    };
  }
}

export function inspectHistoricalProvenanceFile(targetRoot: string): HistoricalProvenanceFileRecord {
  const relativePath = 'provenance.txt';
  const fullPath = path.join(targetRoot, relativePath);
  const sha256 = hashFileIfExists(fullPath);
  if (sha256 === null) {
    return {
      present: false,
      relativePath,
      sha256: null,
      status: 'absent',
      proofOfCurrentState: false,
      note: 'No provenance.txt present in target root.',
    };
  }
  return {
    present: true,
    relativePath,
    sha256,
    status: 'historical-evidence-only',
    proofOfCurrentState: false,
    note: 'Historical metadata file copied with read-only partial target; NOT proof of current Git commit or working-tree cleanliness. Current Git state is never inferred from this file.',
  };
}

export function assessCodingAgentAvailability(targetRoot: string): CodingAgentAvailabilityAssessment {
  const hasGitInTarget = fs.existsSync(path.join(targetRoot, '.git'));
  const hasBackendInTarget = fs.existsSync(path.join(targetRoot, 'apps/api'));
  const hasNodeModulesInTarget = fs.existsSync(path.join(targetRoot, 'node_modules'));

  const controlsChecked: Record<string, boolean> = {
    localOfflineCodingAgentRunnerWithoutPaidApi: false,
    identicalModelSettingsControllableLocally: false,
    actualModelTokenTelemetryWithoutPaidApi: false,
    isolatedWritableFullTargetWithBackendAndTests:
      hasGitInTarget && hasBackendInTarget && hasNodeModulesInTarget,
  };

  const missingTargetParts: string[] = [];
  if (!hasBackendInTarget) missingTargetParts.push('backend code');
  if (!hasNodeModulesInTarget) missingTargetParts.push('node_modules');
  if (!hasGitInTarget) missingTargetParts.push('Git metadata');
  const targetReadinessNote =
    missingTargetParts.length > 0
      ? ` Additionally, the evaluated target lacks ${missingTargetParts.join(', ')}.`
      : '';

  return {
    supportedWithoutAdditionalPaidApi: false,
    executed: false,
    reason:
      `Controlled coding-agent experiments are unavailable without additional paid API usage: no offline local LLM/coding-agent runner with identical model controls and token/tool telemetry is available, and external paid model APIs are out of scope.${targetReadinessNote}`,
    controlsChecked,
    unavailableMetrics: [
      'taskCorrectness',
      'actualModelTokenConsumption',
      'agentToolCalls',
      'agentExecutionTimeMs',
    ],
    distinctionNote:
      'All token numbers in this F6.6b report are deterministic local BPE tokenizer counts (gpt-tokenizer@4.1.2 o200k_base and cl100k_base) of serialized MCP response payloads only. They measure retrieval payload size and are NOT actual model token consumption, prompt-cache usage, or coding-agent task effectiveness.',
  };
}

export function computeFragmentCoverage(
  requirements: readonly BehavioralEvidenceRequirement[] | undefined,
  snippets: readonly ReturnedSourceSnippet[],
): {
  readonly matchedAnalyzableFragments: number;
  readonly totalAnalyzableFragments: number;
  readonly fragmentCoverageRate: number | null;
  readonly byRequirementId: Readonly<
    Record<string, { matchedFragments: number; totalFragments: number }>
  >;
} {
  let matchedAnalyzableFragments = 0;
  let totalAnalyzableFragments = 0;
  const byRequirementId: Record<string, { matchedFragments: number; totalFragments: number }> = {};

  for (const req of requirements ?? []) {
    let reqMatched = 0;
    let reqTotal = 0;
    for (const span of req.spans) {
      const matching = snippets.filter(
        (snip) =>
          snip.file === span.file &&
          snip.startLine <= span.endLine &&
          snip.endLine >= span.startLine,
      );
      const combinedCode = matching.map((snip) => snip.code).join('\n');
      for (const fragment of span.requiredCodeFragments) {
        reqTotal += 1;
        if (combinedCode.includes(fragment)) {
          reqMatched += 1;
        }
      }
    }
    byRequirementId[req.id] = { matchedFragments: reqMatched, totalFragments: reqTotal };
    if (req.scope === 'analyzable') {
      matchedAnalyzableFragments += reqMatched;
      totalAnalyzableFragments += reqTotal;
    }
  }

  return {
    matchedAnalyzableFragments,
    totalAnalyzableFragments,
    fragmentCoverageRate:
      totalAnalyzableFragments === 0
        ? null
        : round4(matchedAnalyzableFragments / totalAnalyzableFragments),
    byRequirementId,
  };
}

export async function runMcpBenchmark(
  options: McpBenchmarkOptions,
): Promise<RunMcpBenchmarkOutput> {
  const nowMs = options.nowMs ?? (() => performance.now());
  const campaignStartPerf = nowMs();

  const dataset = validateEvalDataset(options.dataset ?? SYNPRIVX_COMPACT_EVAL_DATASET);
  const modes: readonly McpBenchmarkModeId[] = options.modes ?? [...MCP_BENCHMARK_MODE_IDS];
  const characterBudget = options.characterBudget ?? F6_6B_CHARACTER_BUDGET;
  const maxUtf8Bytes = options.maxUtf8Bytes ?? DEFAULT_MCP_MAX_UTF8_BYTES;
  const measuredRepetitions =
    options.measuredRepetitions ?? MCP_BENCHMARK_HARD_LIMITS.maxMeasuredRepetitions;
  const warmupRunsPerMode =
    options.warmupRunsPerMode ?? MCP_BENCHMARK_HARD_LIMITS.maxWarmupRunsPerMode;
  const wallClockCeilingMs =
    options.wallClockCeilingMs ?? MCP_BENCHMARK_HARD_LIMITS.maxWallClockMs;
  const callTimeoutMs = options.callTimeoutMs ?? 120_000;

  // Select frozen tasks cleanly BEFORE any measurement.
  const requestedTaskIds =
    options.taskIds ??
    (dataset.id === SYNPRIVX_COMPACT_EVAL_DATASET.id
      ? [...F6_6B_FROZEN_TASK_IDS]
      : dataset.tasks.map((task) => task.id));
  const taskById = new Map(dataset.tasks.map((task) => [task.id, task]));
  const selectedTasks: EvalTask[] = [];
  for (const id of requestedTaskIds) {
    const task = taskById.get(id);
    if (!task) {
      throw new McpBenchmarkError(`Unknown frozen task id "${id}" in dataset "${dataset.id}".`);
    }
    selectedTasks.push(task);
  }

  // Enforce hard protocol bounds strictly before running any MCP call.
  if (selectedTasks.length === 0 || selectedTasks.length > MCP_BENCHMARK_HARD_LIMITS.maxTasks) {
    throw new McpBenchmarkError(
      `Task count (${selectedTasks.length}) violates F6.6b hard limit (1..${MCP_BENCHMARK_HARD_LIMITS.maxTasks}).`,
    );
  }
  if (modes.length === 0 || modes.length > MCP_BENCHMARK_HARD_LIMITS.maxModes) {
    throw new McpBenchmarkError(
      `Mode count (${modes.length}) violates F6.6b hard limit (1..${MCP_BENCHMARK_HARD_LIMITS.maxModes}).`,
    );
  }
  if (
    !Number.isInteger(measuredRepetitions) ||
    measuredRepetitions < 1 ||
    measuredRepetitions > MCP_BENCHMARK_HARD_LIMITS.maxMeasuredRepetitions
  ) {
    throw new McpBenchmarkError(
      `measuredRepetitions (${measuredRepetitions}) violates F6.6b hard limit (1..${MCP_BENCHMARK_HARD_LIMITS.maxMeasuredRepetitions}).`,
    );
  }
  if (
    !Number.isInteger(warmupRunsPerMode) ||
    warmupRunsPerMode < 0 ||
    warmupRunsPerMode > MCP_BENCHMARK_HARD_LIMITS.maxWarmupRunsPerMode
  ) {
    throw new McpBenchmarkError(
      `warmupRunsPerMode (${warmupRunsPerMode}) violates F6.6b hard limit (0..${MCP_BENCHMARK_HARD_LIMITS.maxWarmupRunsPerMode}).`,
    );
  }
  if (
    !Number.isFinite(wallClockCeilingMs) ||
    wallClockCeilingMs <= 0 ||
    wallClockCeilingMs > MCP_BENCHMARK_HARD_LIMITS.maxWallClockMs
  ) {
    throw new McpBenchmarkError(
      `wallClockCeilingMs (${wallClockCeilingMs}) violates F6.6b hard limit (1..${MCP_BENCHMARK_HARD_LIMITS.maxWallClockMs}).`,
    );
  }

  const scannerRepoDir = resolveScannerRepoDir();
  const serverEntry = path.resolve(
    options.serverEntry ?? path.join(scannerRepoDir, 'apps/mcp-server/dist/main.js'),
  );
  if (!fs.existsSync(serverEntry)) {
    throw new McpBenchmarkError(
      `Built MCP server entry not found at "${serverEntry}". Run "pnpm build" first.`,
    );
  }
  const setupWorkerEntry = path.resolve(
    options.setupWorkerEntry ?? path.join(scannerRepoDir, 'packages/eval/dist/snapshot-worker.js'),
  );
  if (!fs.existsSync(setupWorkerEntry)) {
    throw new McpBenchmarkError(
      `Built snapshot worker not found at "${setupWorkerEntry}". Run "pnpm build" first.`,
    );
  }
  const finalizeWorkerEntry = path.resolve(
    options.finalizeWorkerEntry ??
      path.join(scannerRepoDir, 'packages/eval/dist/snapshot-worker.js'),
  );
  if (!fs.existsSync(finalizeWorkerEntry)) {
    throw new McpBenchmarkError(
      `Built finalization worker not found at "${finalizeWorkerEntry}". Run "pnpm build" first.`,
    );
  }

  const remainingCeilingMs = (): number =>
    Math.max(0, wallClockCeilingMs - (nowMs() - campaignStartPerf));
  const isCeilingReached = (): boolean => remainingCeilingMs() <= 0;

  let stoppedEarlyDueToCeiling = false;
  let interruptedOperation: McpInterruptedOperation | null = null;

  const projectRoot = path.resolve(options.projectRoot);
  const configPath = path.resolve(projectRoot, options.configPath ?? 'fssync.config.json');
  const configPathRelFallback = path.relative(projectRoot, configPath).split(path.sep).join('/');

  const o200kTokenizer = createLocalBpeTokenizer('o200k_base');
  const cl100kTokenizer = createLocalBpeTokenizer('cl100k_base');

  const modeConfigs = modes.map((modeId) => buildModeConfig(modeId, characterBudget));
  const reconciliationNote =
    options.reconciliationNote ??
    (dataset.id === SYNPRIVX_COMPACT_EVAL_DATASET.id && selectedTasks.length === 6
      ? 'Reconciled F6.6a Section 5.2 (7-task synprivx-f6-3d-v2 suite) with the F6.6b Architect hard bound (max 6 tasks x 2 modes x 3 measured repetitions + 1 warm-up per mode). Froze 6 tasks from synprivx-f6-3d-v2 before running (excluding reader-bookmark-sync strictly for the 6-task cap), preserving all 3 F6.6a Phase-1 pilot tasks, balanced 3 dependencies / 3 dependents directions, all 3/3 relevant diagnostics, the 1/1 task-relevant analysis omission, and the 1/1 outside-frontend-scope backend handler requirement.'
      : `Frozen ${selectedTasks.length}-task benchmark protocol on dataset "${dataset.id}".`);

  const protocolConfigHashPayload = {
    reportVersion: MCP_BENCHMARK_REPORT_VERSION,
    datasetId: dataset.id,
    datasetVersion: dataset.datasetVersion,
    frozenTaskIds: selectedTasks.map((task) => task.id),
    characterBudget,
    maxUtf8Bytes,
    measuredRepetitions,
    warmupRunsPerMode,
    wallClockCeilingMs,
    modes: modeConfigs,
  };
  const protocolConfigSha256 = sha256Hex(JSON.stringify(protocolConfigHashPayload));
  const frozenTasksAndLabelsSha256 = sha256Hex(JSON.stringify(selectedTasks));

  // Run ALL potentially blocking pre-run setup (target Git probe, config/OpenAPI parse,
  // frontend enumeration/hashing, and read-only reference snapshot construction) inside a
  // deadline-controlled child process bounded by the remaining wall-clock ceiling.
  let setupPayload: SetupWorkerPayload | null = null;
  let snapshotUnits: ReadonlySet<string> = new Set<string>();
  let globalDiagnosticCount = 0;

  if (isCeilingReached()) {
    stoppedEarlyDueToCeiling = true;
    interruptedOperation = {
      phase: 'setup',
      modeId: null,
      taskId: null,
      repetition: null,
      reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before setup worker could start.`,
      elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
      childTerminated: false,
      childPid: null,
    };
  } else {
    const setupTimeoutMs = remainingCeilingMs();
    const setupResult = await runJsonWorkerWithDeadline<SetupWorkerPayload>({
      workerEntry: setupWorkerEntry,
      args: ['setup', projectRoot, configPath],
      timeoutMs: setupTimeoutMs,
      label: 'setup',
    });
    if (setupResult.status === 'ceiling-exceeded') {
      stoppedEarlyDueToCeiling = true;
      interruptedOperation = {
        phase: 'setup',
        modeId: null,
        taskId: null,
        repetition: null,
        reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) exceeded during setup after ${Math.ceil(setupTimeoutMs)} ms.`,
        elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
        childTerminated: setupResult.childTerminated,
        childPid: setupResult.childPid,
      };
    } else {
      setupPayload = setupResult.payload;
      snapshotUnits = new Set(setupPayload.snapshotUnits);
      globalDiagnosticCount = setupPayload.globalDiagnosticCount;
    }
  }

  const rawCalls: McpRawCallRecord[] = [];
  const sessions: McpModeSessionSummary[] = [];
  const callsByTaskAndMode = new Map<
    string,
    Array<{
      raw: McpRawCallRecord;
      envelope: CompactTaskContextEnvelope | HybridContextEnvelope | null;
      strategyResult: StrategyResult | null;
      evalMetrics: TaskEvaluationMetrics | null;
      referencedFiles: string[];
    }>
  >();

  let callSequence = 0;

  // Execute each mode in its own fresh MCP stdio child process so cold-start vs cached latency is strictly isolated.
  for (const modeConfig of modeConfigs) {
    if (stoppedEarlyDueToCeiling || isCeilingReached()) {
      stoppedEarlyDueToCeiling = true;
      interruptedOperation ??= {
        phase: 'mcp-initialize',
        modeId: modeConfig.id,
        taskId: null,
        repetition: null,
        reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before starting mode "${modeConfig.id}".`,
        elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
        childTerminated: false,
        childPid: null,
      };
      break;
    }

    const client = new StdioMcpClient(serverEntry);
    let handshakeMs = 0;
    let listedTools: string[] = [];
    let warmupSummary: McpModeSessionSummary['warmupColdStart'] = {
      executed: false,
      taskId: null,
      durationMs: null,
      isError: null,
      integrityValid: null,
      integrityErrors: [],
      serverReportedCached: null,
      serverReportedAnalysisDurationMs: null,
      serverReportedAssemblyDurationMs: null,
      label:
        modeConfig.id === 'production-compact-snippets'
          ? 'Unmeasured cold-start warm-up (includes initial graph build + first production compact+snippets call; excluded from cached stats)'
          : 'Unmeasured cold-start warm-up (includes initial graph build + verified chunk/BM25 index build + first experimental hybrid call; excluded from cached stats)',
    };

    try {
      const initRemainingMs = remainingCeilingMs();
      if (initRemainingMs <= 0) {
        const childTerminated = await client.terminateImmediately();
        stoppedEarlyDueToCeiling = true;
        interruptedOperation = {
          phase: 'mcp-initialize',
          modeId: modeConfig.id,
          taskId: null,
          repetition: null,
          reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before MCP initialize for mode "${modeConfig.id}".`,
          elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
          childTerminated,
          childPid: client.pid,
        };
      } else {
        const initTimeoutMs = Math.min(callTimeoutMs, initRemainingMs);
        const initBoundedByCeiling = initRemainingMs <= callTimeoutMs;
        const initStart = performance.now();
        let initSucceeded = false;
        try {
          const init = await client.initialize(initTimeoutMs);
          handshakeMs = init.handshakeMs;
          listedTools = init.listedTools;
          initSucceeded = true;
        } catch (error) {
          handshakeMs = round3(performance.now() - initStart);
          const childTerminated = await client.terminateImmediately();
          const ceilingTriggered =
            (error instanceof McpRequestTimeoutError && initBoundedByCeiling) || isCeilingReached();
          if (ceilingTriggered) {
            stoppedEarlyDueToCeiling = true;
            interruptedOperation = {
              phase: 'mcp-initialize',
              modeId: modeConfig.id,
              taskId: null,
              repetition: null,
              reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) exceeded during MCP initialize/tools/list for mode "${modeConfig.id}": ${error instanceof Error ? error.message : String(error)}`,
              elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
              childTerminated,
              childPid: client.pid,
            };
          } else {
            throw error;
          }
        }

        if (initSucceeded) {
          let modeAborted = false;

          // 1 unmeasured cold-start warm-up per mode (if configured and ceiling not reached).
          if (warmupRunsPerMode > 0) {
            const warmupRemainingMs = remainingCeilingMs();
            const warmupTask = selectedTasks[0]!;
            if (warmupRemainingMs <= 0) {
              stoppedEarlyDueToCeiling = true;
              interruptedOperation = {
                phase: 'warmup-cold-start',
                modeId: modeConfig.id,
                taskId: warmupTask.id,
                repetition: 0,
                reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before warm-up call for mode "${modeConfig.id}".`,
                elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
                childTerminated: await client.terminateImmediately(),
                childPid: client.pid,
              };
              modeAborted = true;
            } else {
              const warmupTimeoutMs = Math.min(callTimeoutMs, warmupRemainingMs);
              const warmupBoundedByCeiling = warmupRemainingMs <= callTimeoutMs;
              callSequence += 1;
              const executed = await executeSingleMcpCall({
                client,
                callSequence,
                modeConfig,
                phase: 'warmup-cold-start',
                task: warmupTask,
                repetition: 0,
                projectRoot,
                configPath: options.configPath,
                characterBudget,
                maxUtf8Bytes,
                callTimeoutMs: warmupTimeoutMs,
                boundedByCeiling: warmupBoundedByCeiling,
                isCeilingReached,
                snapshotUnits,
                globalDiagnosticCount,
                o200kTokenizer,
                cl100kTokenizer,
              });
              rawCalls.push(executed.raw);
              warmupSummary = {
                ...warmupSummary,
                executed: true,
                taskId: warmupTask.id,
                durationMs: executed.raw.durationMs,
                isError: executed.raw.isError,
                integrityValid: executed.raw.integrityValid,
                integrityErrors: executed.raw.integrityErrors,
                serverReportedCached: executed.raw.serverTiming.cached,
                serverReportedAnalysisDurationMs: executed.raw.serverTiming.analysisDurationMs,
                serverReportedAssemblyDurationMs: executed.raw.serverTiming.assemblyDurationMs,
              };
              if (executed.ceilingTriggered) {
                stoppedEarlyDueToCeiling = true;
                interruptedOperation = {
                  phase: 'warmup-cold-start',
                  modeId: modeConfig.id,
                  taskId: warmupTask.id,
                  repetition: 0,
                  reason:
                    executed.raw.transportError ??
                    `Wall-clock ceiling (${wallClockCeilingMs} ms) exceeded during warm-up call.`,
                  elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
                  childTerminated: executed.childTerminated,
                  childPid: executed.childPid,
                };
                modeAborted = true;
              } else if (executed.childTerminated) {
                modeAborted = true;
              } else {
                options.onAfterWarmup?.(modeConfig.id);
              }
            }
          }

          // Measured cached repetitions (round-robin across all frozen tasks for each repetition 1..measuredRepetitions).
          if (!modeAborted) {
            outerLoop: for (let rep = 1; rep <= measuredRepetitions; rep += 1) {
              for (const task of selectedTasks) {
                const callRemainingMs = remainingCeilingMs();
                if (callRemainingMs <= 0) {
                  stoppedEarlyDueToCeiling = true;
                  interruptedOperation = {
                    phase: 'measured-cached',
                    modeId: modeConfig.id,
                    taskId: task.id,
                    repetition: rep,
                    reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before measured call (task="${task.id}", rep=${rep}).`,
                    elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
                    childTerminated: await client.terminateImmediately(),
                    childPid: client.pid,
                  };
                  break outerLoop;
                }
                const opTimeoutMs = Math.min(callTimeoutMs, callRemainingMs);
                const opBoundedByCeiling = callRemainingMs <= callTimeoutMs;
                callSequence += 1;
                const executed = await executeSingleMcpCall({
                  client,
                  callSequence,
                  modeConfig,
                  phase: 'measured-cached',
                  task,
                  repetition: rep,
                  projectRoot,
                  configPath: options.configPath,
                  characterBudget,
                  maxUtf8Bytes,
                  callTimeoutMs: opTimeoutMs,
                  boundedByCeiling: opBoundedByCeiling,
                  isCeilingReached,
                  snapshotUnits,
                  globalDiagnosticCount,
                  o200kTokenizer,
                  cl100kTokenizer,
                });
                rawCalls.push(executed.raw);
                const key = `${task.id}\0${modeConfig.id}`;
                const list = callsByTaskAndMode.get(key) ?? [];
                list.push(executed);
                callsByTaskAndMode.set(key, list);

                if (executed.ceilingTriggered) {
                  stoppedEarlyDueToCeiling = true;
                  interruptedOperation = {
                    phase: 'measured-cached',
                    modeId: modeConfig.id,
                    taskId: task.id,
                    repetition: rep,
                    reason:
                      executed.raw.transportError ??
                      `Wall-clock ceiling (${wallClockCeilingMs} ms) exceeded during in-flight MCP call (task="${task.id}", rep=${rep}).`,
                    elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
                    childTerminated: executed.childTerminated,
                    childPid: executed.childPid,
                  };
                  break outerLoop;
                }
                if (executed.childTerminated) {
                  break outerLoop;
                }
              }
            }
          }
        }
      }
    } finally {
      await client.close();
    }

    // Production MCP inventory is the frozen 19-tool surface (scanner + docs + TI).
    // Discovery is compared as a sorted set so order differences do not false-fail.
    const expectedTools = [
      'detect_documentation_drift',
      'detect_test_gaps',
      'generate_tests',
      'get_affected_tests',
      'get_business_rules',
      'get_change_impact',
      'get_contract_operation',
      'get_dependency_graph',
      'get_documentation_status',
      'get_feature_context',
      'get_findings',
      'get_requirements',
      'get_scan_summary',
      'get_task_context',
      'get_test_context',
      'get_test_quality',
      'list_features',
      'plan_tests',
      'scan_project',
    ];
    const listedSorted = [...listedTools].sort((a, b) => a.localeCompare(b));
    sessions.push({
      modeId: modeConfig.id,
      serverEntry: path.relative(scannerRepoDir, serverEntry).split(path.sep).join('/'),
      serverStartupAndHandshakeMs: handshakeMs,
      listedTools,
      toolDiscoveryPreserved:
        listedSorted.length === expectedTools.length &&
        expectedTools.every((name, idx) => listedSorted[idx] === name),
      serverStderr: client.stderr,
      warmupColdStart: warmupSummary,
    });

    if (stoppedEarlyDueToCeiling) break;
  }

  // Assemble per-(task, mode) structured results purely in memory from completed calls so partial
  // evidence is always preserved without blocking I/O.
  const results: McpTaskModeResult[] = [];
  const referencedFilesSet = new Set<string>();

  for (const task of selectedTasks) {
    for (const modeConfig of modeConfigs) {
      const key = `${task.id}\0${modeConfig.id}`;
      const records = callsByTaskAndMode.get(key) ?? [];
      const built = buildTaskModeResult({
        task,
        modeConfig,
        characterBudget,
        plannedRepetitions: measuredRepetitions,
        records,
      });
      for (const file of built.referencedFiles) {
        referencedFilesSet.add(file);
      }
      results.push(built);
    }
  }

  const aggregates = modeConfigs.map((modeConfig) =>
    buildModeAggregate({
      modeConfig,
      taskCount: selectedTasks.length,
      measuredRepetitions,
      session: sessions.find((s) => s.modeId === modeConfig.id),
      taskResults: results.filter((r) => r.modeId === modeConfig.id),
    }),
  );

  // Run ALL potentially blocking post-run finalization (target Git probe, post-run hashing/manifest,
  // scanner Git provenance, pnpm version, coding-agent check) inside a deadline-controlled child process
  // strictly bounded by remainingCeilingMs(). If the ceiling is already reached, skip blocking finalization
  // immediately and mark post-run finalization data unavailable.
  const referencedFilesSorted = [...referencedFilesSet].sort((a, b) => a.localeCompare(b));
  let finalizePayload: FinalizeWorkerPayload | null = null;
  let finalizationCompleted = false;

  if (stoppedEarlyDueToCeiling || isCeilingReached()) {
    stoppedEarlyDueToCeiling = true;
    interruptedOperation ??= {
      phase: 'finalization',
      modeId: null,
      taskId: null,
      repetition: null,
      reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) reached before post-run finalization could start.`,
      elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
      childTerminated: false,
      childPid: null,
    };
  } else {
    const finalizeTimeoutMs = remainingCeilingMs();
    const finalizeInput: FinalizeWorkerInput = {
      projectRoot,
      configPath,
      scannerRepoDir,
      serverEntry,
      referencedFiles: referencedFilesSorted,
      frontendBeforeManifest: setupPayload?.frontendBefore.manifest ?? {},
    };
    const finalizeResult = await runJsonWorkerWithDeadline<FinalizeWorkerPayload>({
      workerEntry: finalizeWorkerEntry,
      args: ['finalize'],
      stdinJson: JSON.stringify(finalizeInput),
      timeoutMs: finalizeTimeoutMs,
      label: 'finalization',
    });
    if (finalizeResult.status === 'ceiling-exceeded') {
      stoppedEarlyDueToCeiling = true;
      interruptedOperation = {
        phase: 'finalization',
        modeId: null,
        taskId: null,
        repetition: null,
        reason: `Wall-clock ceiling (${wallClockCeilingMs} ms) exceeded during post-run finalization after ${Math.ceil(finalizeTimeoutMs)} ms.`,
        elapsedMsAtInterrupt: round3(nowMs() - campaignStartPerf),
        childTerminated: finalizeResult.childTerminated,
        childPid: finalizeResult.childPid,
      };
    } else {
      finalizePayload = finalizeResult.payload;
      finalizationCompleted = true;
    }
  }

  const targetGitBefore: TargetGitStateRecord = setupPayload?.targetGitBefore ?? {
    status: 'unverifiable',
    gitAvailable: false,
    gitHead: null,
    workingTreeClean: null,
    gitStatusShort: null,
    reason: 'Pre-run target Git verification did not complete before wall-clock ceiling.',
  };
  const historicalProvenanceFile: HistoricalProvenanceFileRecord =
    setupPayload?.historicalProvenanceFile ?? {
      present: false,
      relativePath: 'provenance.txt',
      sha256: null,
      status: 'absent',
      proofOfCurrentState: false,
      note: 'Pre-run provenance.txt inspection did not complete before wall-clock ceiling.',
    };
  const configPathRel = setupPayload?.configPathRel ?? configPathRelFallback;
  const configSha256Before = setupPayload?.configSha256Before ?? null;
  const openapiPathRel = setupPayload?.openapiPathRel ?? 'unavailable';
  const openapiSha256Before = setupPayload?.openapiSha256Before ?? null;
  const openapiOperationCount = setupPayload?.openapiOperationCount ?? 0;
  const tsconfigPathRel = setupPayload?.tsconfigPathRel ?? 'tsconfig.json';
  const tsconfigSha256Before = setupPayload?.tsconfigSha256Before ?? null;
  const frontendRoot = setupPayload?.frontendRoot ?? '';
  const frontendBefore = setupPayload?.frontendBefore ?? {
    fingerprint: '',
    manifest: {},
    fileCount: 0,
  };

  const targetGitAfter: TargetGitStateRecord = finalizePayload?.targetGitAfter ?? {
    status: 'unverifiable',
    gitAvailable: false,
    gitHead: null,
    workingTreeClean: null,
    gitStatusShort: null,
    reason: 'Post-run target Git verification unavailable due to wall-clock ceiling interruption.',
  };
  const configSha256After = finalizePayload?.configSha256After ?? null;
  const openapiSha256After = finalizePayload?.openapiSha256After ?? null;
  const tsconfigSha256After = finalizePayload?.tsconfigSha256After ?? null;
  const frontendAfter = finalizePayload?.frontendAfter ?? {
    fingerprint: '',
    manifest: {},
    fileCount: 0,
  };

  const changedDuringRun: string[] = [];
  if (setupPayload && finalizePayload) {
    if (targetGitBefore.gitAvailable !== targetGitAfter.gitAvailable) {
      changedDuringRun.push('target-git-availability-changed');
    }
    if (targetGitBefore.gitHead !== targetGitAfter.gitHead) {
      changedDuringRun.push('target-git-head-changed');
    }
    if (
      JSON.stringify(targetGitBefore.gitStatusShort) !==
      JSON.stringify(targetGitAfter.gitStatusShort)
    ) {
      changedDuringRun.push('target-git-status-changed');
    }
    if (configSha256Before !== configSha256After) {
      changedDuringRun.push('config-changed');
    }
    if (openapiSha256Before !== openapiSha256After) {
      changedDuringRun.push('openapi-changed');
    }
    if (tsconfigSha256Before !== tsconfigSha256After) {
      changedDuringRun.push('tsconfig-changed');
    }
    for (const diff of diffManifests(frontendBefore.manifest, frontendAfter.manifest)) {
      changedDuringRun.push(diff);
    }
  } else if (!setupPayload) {
    changedDuringRun.push('setup-interrupted-wall-clock-ceiling');
  } else {
    changedDuringRun.push('post-run-stability-unverified-due-to-wall-clock-ceiling');
  }

  const referencedTargetFiles: Record<string, string | null> =
    finalizePayload?.referencedTargetFiles ??
    Object.fromEntries(
      referencedFilesSorted.map((relFile) => [relFile, frontendBefore.manifest[relFile] ?? null]),
    );

  const scannerRepo: ScannerRepoProvenance = finalizePayload?.scannerRepo ?? {
    resolvedFrom: 'scanner-package-location',
    gitAvailable: false,
    gitHead: null,
    gitBranch: null,
    workingTreeClean: null,
    gitStatusShort: null,
    gitDiffStat: null,
    gitCachedDiffStat: null,
    gitDiffSha256: null,
    inputFileHashes: {},
  };

  const codingAgentAssessment: CodingAgentAvailabilityAssessment =
    finalizePayload?.codingAgentAssessment ?? {
      supportedWithoutAdditionalPaidApi: false,
      executed: false,
      reason:
        'Finalization did not complete within the wall-clock ceiling; controlled coding-agent experiments were not executed.',
      controlsChecked: {
        finalizationCompleted: false,
      },
      unavailableMetrics: [
        'taskCorrectness',
        'actualModelTokenConsumption',
        'agentToolCalls',
        'agentExecutionTimeMs',
      ],
      distinctionNote:
        'Payload tokenizer counts (gpt-tokenizer@4.1.2) and retrieval evidence coverage are retrieval measurements only, NOT coding-agent effectiveness.',
    };

  const provenanceGaps: string[] = [];
  if (!setupPayload) {
    provenanceGaps.push(
      'setup-interrupted-wall-clock-ceiling: Pre-run target provenance and reference snapshot setup did not complete within the wall-clock ceiling.',
    );
  }
  if (!finalizationCompleted) {
    provenanceGaps.push(
      'finalization-interrupted-wall-clock-ceiling: Post-run target stability check, scanner Git provenance, and environment finalization did not complete within the wall-clock ceiling.',
    );
  }
  if (targetGitBefore.status === 'unverifiable' || targetGitAfter.status === 'unverifiable') {
    provenanceGaps.push(
      'target-git-state-unverifiable: Target directory has no accessible .git metadata; current Git commit and working-tree cleanliness are explicitly marked unverifiable (historical provenance.txt is not proof of current state).',
    );
  }
  if (!scannerRepo.gitAvailable) {
    provenanceGaps.push('scanner-git-state-unverifiable: Scanner repository Git metadata unavailable.');
  }
  if (changedDuringRun.length > 0) {
    provenanceGaps.push(`target-input-drift-detected: ${changedDuringRun.join(', ')}.`);
  }
  if (!codingAgentAssessment.supportedWithoutAdditionalPaidApi) {
    provenanceGaps.push(
      'coding-agent-effectiveness-unavailable: Controlled coding-agent experiments are unavailable without additional paid API usage; task correctness, actual model token consumption, agent tool calls, and agent execution time are reported as unavailable.',
    );
  }

  const generatedAt = new Date().toISOString();
  const elapsedWallClockMs = round3(nowMs() - campaignStartPerf);
  const exceededCeiling = elapsedWallClockMs >= wallClockCeilingMs;
  if (exceededCeiling) {
    stoppedEarlyDueToCeiling = true;
    interruptedOperation ??= {
      phase: 'finalization',
      modeId: null,
      taskId: null,
      repetition: null,
      reason: `Elapsed wall-clock time (${elapsedWallClockMs} ms) exceeded configured ceiling (${wallClockCeilingMs} ms).`,
      elapsedMsAtInterrupt: elapsedWallClockMs,
      childTerminated: false,
      childPid: null,
    };
  }
  const totalPlannedMeasuredCalls = selectedTasks.length * modeConfigs.length * measuredRepetitions;
  const totalCompletedMeasuredCalls = rawCalls.filter(
    (c) => c.phase === 'measured-cached' && !c.interruptedByCeiling,
  ).length;
  const completed =
    !stoppedEarlyDueToCeiling &&
    !exceededCeiling &&
    interruptedOperation === null &&
    finalizationCompleted &&
    totalCompletedMeasuredCalls === totalPlannedMeasuredCalls;

  const report: McpBenchmarkReport = {
    reportVersion: MCP_BENCHMARK_REPORT_VERSION,
    iteration: 'F6.6b',
    generatedAt,
    completed,
    stoppedEarlyDueToCeiling,
    finalizationCompleted,
    interruptedOperation,
    elapsedWallClockMs,
    protocol: {
      datasetId: dataset.id,
      datasetVersion: dataset.datasetVersion,
      frozenTaskIds: selectedTasks.map((t) => t.id),
      reconciliationNote,
      hardLimits: MCP_BENCHMARK_HARD_LIMITS,
      configuredLimits: {
        taskCount: selectedTasks.length,
        modeCount: modeConfigs.length,
        measuredRepetitions,
        warmupRunsPerMode,
        wallClockCeilingMs,
        callTimeoutMs,
      },
      characterBudget,
      maxUtf8Bytes,
      modes: modeConfigs,
      protocolConfigSha256,
      frozenTasksAndLabelsSha256,
      tokenizers: {
        o200k_base: o200kTokenizer.metadata,
        cl100k_base: cl100kTokenizer.metadata,
      },
    },
    environment: {
      nodeVersion: process.version,
      pnpmVersion: finalizePayload?.pnpmVersion ?? null,
      platform: process.platform,
      arch: process.arch,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      availableParallelism: os.availableParallelism(),
      mcpServerEntry: path.relative(scannerRepoDir, serverEntry).split(path.sep).join('/'),
      mcpServerEntrySha256: finalizePayload?.mcpServerEntrySha256 ?? null,
    },
    provenance: {
      scannerRepo,
      targetRepo: {
        targetKind: options.targetKind ?? 'read-only-partial-synprivx-target',
        targetRoot: projectRoot,
        currentGitStateBefore: targetGitBefore,
        currentGitStateAfter: targetGitAfter,
        historicalProvenanceFile,
        configFile: {
          path: configPathRel,
          sha256Before: configSha256Before,
          sha256After: configSha256After,
          stable:
            setupPayload !== null &&
            finalizePayload !== null &&
            configSha256Before !== null &&
            configSha256Before === configSha256After,
        },
        openapiFile: {
          path: openapiPathRel,
          sha256Before: openapiSha256Before,
          sha256After: openapiSha256After,
          stable:
            setupPayload !== null &&
            finalizePayload !== null &&
            openapiSha256Before !== null &&
            openapiSha256Before === openapiSha256After,
          operationCount: openapiOperationCount,
          expectedSha256: dataset.checkpoints.openapiArtifact.expectedSha256,
          expectedSha256Matches:
            openapiSha256Before === dataset.checkpoints.openapiArtifact.expectedSha256,
          expectedOperationCount: dataset.checkpoints.openapiArtifact.expectedOperationCount,
          expectedOperationCountMatches:
            openapiOperationCount === dataset.checkpoints.openapiArtifact.expectedOperationCount,
        },
        tsconfigFile:
          tsconfigSha256Before !== null || tsconfigSha256After !== null
            ? {
                path: tsconfigPathRel,
                sha256Before: tsconfigSha256Before,
                sha256After: tsconfigSha256After,
                stable:
                  setupPayload !== null &&
                  finalizePayload !== null &&
                  tsconfigSha256Before === tsconfigSha256After,
              }
            : null,
        frontendRoot,
        frontendFileCountBefore: frontendBefore.fileCount,
        frontendFileCountAfter: frontendAfter.fileCount,
        frontendContentFingerprintBefore: frontendBefore.fingerprint,
        frontendContentFingerprintAfter: frontendAfter.fingerprint,
        frontendFileManifest: frontendBefore.manifest,
        referencedTargetFiles,
        inputsStableDuringRun:
          setupPayload !== null && finalizePayload !== null && changedDuringRun.length === 0,
        changedDuringRun,
      },
      provenanceGaps,
    },
    codingAgentAssessment,
    sessions,
    aggregates,
    results,
    limitations: [
      'This campaign evaluates live MCP stdio retrieval behavior and payload metrics only. It does NOT measure coding-agent task correctness, actual model token consumption, agent tool calls, or agent execution time.',
      'Smaller or better-covered retrieved context does NOT prove improved coding-agent effectiveness (see F6.3d.7 for prior evidence that multi-turn prefix-cache behavior can dominate live agent tokens).',
      'Tokenizer counts use pinned gpt-tokenizer@4.1.2 (o200k_base and cl100k_base) on serialized MCP JSON payloads only and are strictly separate from model/provider-billed token usage.',
      'Cold-start warm-up latency (which includes initial project graph construction, and for experimental hybrid also verified chunk/BM25 index construction) is reported separately from cached retrieval repetitions.',
      'Internal HybridContextIntegrityReceipt verification occurs inside the MCP server process before response return; wire-level checks verify retrieval.verified === true, schema invariants, ref integrity, budget compliance, and structuredContent parity.',
      'All target source text is treated strictly as untrusted data; static reachability is not runtime proof, and backend C# handlers remain outside frontend analyzer scope.',
    ],
  };

  const rawArtifact: McpBenchmarkRawArtifact = {
    artifactVersion: MCP_BENCHMARK_REPORT_VERSION,
    generatedAt,
    protocolConfigSha256,
    frozenTasksAndLabelsSha256,
    calls: rawCalls,
  };

  return { report, rawArtifact };
}

async function executeSingleMcpCall(params: {
  readonly client: StdioMcpClient;
  readonly callSequence: number;
  readonly modeConfig: McpBenchmarkModeConfig;
  readonly phase: 'warmup-cold-start' | 'measured-cached';
  readonly task: EvalTask;
  readonly repetition: number;
  readonly projectRoot: string;
  readonly configPath?: string;
  readonly characterBudget: number;
  readonly maxUtf8Bytes: number;
  readonly callTimeoutMs: number;
  readonly boundedByCeiling: boolean;
  readonly isCeilingReached: () => boolean;
  readonly snapshotUnits: ReadonlySet<string>;
  readonly globalDiagnosticCount: number;
  readonly o200kTokenizer: ReturnType<typeof createLocalBpeTokenizer>;
  readonly cl100kTokenizer: ReturnType<typeof createLocalBpeTokenizer>;
}): Promise<{
  readonly raw: McpRawCallRecord;
  readonly envelope: CompactTaskContextEnvelope | HybridContextEnvelope | null;
  readonly strategyResult: StrategyResult | null;
  readonly evalMetrics: TaskEvaluationMetrics | null;
  readonly referencedFiles: string[];
  readonly ceilingTriggered: boolean;
  readonly childTerminated: boolean;
  readonly childPid: number | null;
}> {
  const toolArguments = buildMcpToolArguments({
    modeId: params.modeConfig.id,
    projectRoot: params.projectRoot,
    ...(params.configPath ? { configPath: params.configPath } : {}),
    task: params.task,
    characterBudget: params.characterBudget,
  });

  const startedAtIso = new Date().toISOString();
  const callStartPerf = performance.now();
  let callResult: Awaited<ReturnType<StdioMcpClient['callTool']>>;
  try {
    callResult = await params.client.callTool(
      'get_task_context',
      toolArguments,
      params.callTimeoutMs,
    );
  } catch (error) {
    const durationMs = round3(performance.now() - callStartPerf);
    const finishedAtIso = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    const childPid = params.client.pid;
    const isTimeout = error instanceof McpRequestTimeoutError;
    const ceilingTriggered = (isTimeout && params.boundedByCeiling) || params.isCeilingReached();
    const childTerminated =
      isTimeout || ceilingTriggered ? await params.client.terminateImmediately() : false;
    return {
      raw: {
        callSequence: params.callSequence,
        modeId: params.modeConfig.id,
        phase: params.phase,
        taskId: params.task.id,
        repetition: params.repetition,
        startedAtIso,
        finishedAtIso,
        durationMs,
        jsonRpcRequest: {
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { name: 'get_task_context', arguments: toolArguments },
        },
        toolArguments,
        isError: true,
        ...(ceilingTriggered ? { interruptedByCeiling: true } : {}),
        transportError: message,
        rawText: '',
        rawTextSha256: sha256Hex(''),
        canonicalSha256: null,
        structuredContentPresent: false,
        structuredContentMatchesText: false,
        serverTiming: { cached: null, analysisDurationMs: null, assemblyDurationMs: null },
        integrityValid: false,
        integrityErrors: [
          ceilingTriggered
            ? `wall-clock-ceiling-interrupted: ${message}`
            : `transport-error: ${message}`,
        ],
      },
      envelope: null,
      strategyResult: null,
      evalMetrics: null,
      referencedFiles: [],
      ceilingTriggered,
      childTerminated,
      childPid,
    };
  }

  if (callResult.response.error) {
    const errText = JSON.stringify(callResult.response.error);
    return {
      raw: {
        callSequence: params.callSequence,
        modeId: params.modeConfig.id,
        phase: params.phase,
        taskId: params.task.id,
        repetition: params.repetition,
        startedAtIso: callResult.startedAtIso,
        finishedAtIso: callResult.finishedAtIso,
        durationMs: callResult.durationMs,
        jsonRpcRequest: callResult.jsonRpcRequest,
        toolArguments,
        isError: true,
        transportError: `JSON-RPC error ${callResult.response.error.code}: ${callResult.response.error.message}`,
        rawText: errText,
        rawTextSha256: sha256Hex(errText),
        canonicalSha256: null,
        structuredContentPresent: false,
        structuredContentMatchesText: false,
        serverTiming: { cached: null, analysisDurationMs: null, assemblyDurationMs: null },
        integrityValid: false,
        integrityErrors: [
          `jsonrpc-error: ${callResult.response.error.code}: ${callResult.response.error.message}`,
        ],
      },
      envelope: null,
      strategyResult: null,
      evalMetrics: null,
      referencedFiles: [],
      ceilingTriggered: false,
      childTerminated: false,
      childPid: params.client.pid,
    };
  }

  const toolResult = callResult.response.result ?? {};
  const isError = Boolean(toolResult.isError);
  const contentBlocks = Array.isArray(toolResult.content)
    ? (toolResult.content as Array<{ type?: string; text?: string }>)
    : [];
  const rawText =
    contentBlocks[0]?.type === 'text' && typeof contentBlocks[0].text === 'string'
      ? contentBlocks[0].text
      : '';
  const structuredContent = toolResult.structuredContent;
  const rawTextSha256 = sha256Hex(rawText);

  if (isError) {
    return {
      raw: {
        callSequence: params.callSequence,
        modeId: params.modeConfig.id,
        phase: params.phase,
        taskId: params.task.id,
        repetition: params.repetition,
        startedAtIso: callResult.startedAtIso,
        finishedAtIso: callResult.finishedAtIso,
        durationMs: callResult.durationMs,
        jsonRpcRequest: callResult.jsonRpcRequest,
        toolArguments,
        isError: true,
        transportError: null,
        rawText,
        rawTextSha256,
        canonicalSha256: null,
        structuredContentPresent: structuredContent !== undefined,
        structuredContentMatchesText: false,
        serverTiming: { cached: null, analysisDurationMs: null, assemblyDurationMs: null },
        integrityValid: false,
        integrityErrors: [`mcp-tool-error: ${rawText}`],
      },
      envelope: null,
      strategyResult: null,
      evalMetrics: null,
      referencedFiles: [],
      ceilingTriggered: false,
      childTerminated: false,
      childPid: params.client.pid,
    };
  }

  if (params.modeConfig.id === 'production-compact-snippets') {
    const verified = verifyProductionCompactMcpResponse({
      rawText,
      structuredContent,
      characterBudget: params.characterBudget,
      maxUtf8Bytes: params.maxUtf8Bytes,
      targetRoot: params.projectRoot,
    });
    const envelope = verified.envelope;
    const canonicalSha256 = envelope ? sha256Hex(JSON.stringify(stripProductionTiming(envelope))) : null;
    const serverTiming = {
      cached: envelope?.timing?.cached ?? null,
      analysisDurationMs: envelope?.timing?.analysisDurationMs ?? null,
      assemblyDurationMs: envelope?.timing?.assemblyDurationMs ?? null,
    };

    let strategyResult: StrategyResult | null = null;
    let evalMetrics: TaskEvaluationMetrics | null = null;
    const referencedFiles: string[] = [];
    if (envelope) {
      for (const group of envelope.files ?? []) {
        referencedFiles.push(group.path);
      }
      strategyResult = compactEnvelopeToStrategyResult(
        params.modeConfig.id,
        params.modeConfig.armLabel,
        params.characterBudget,
        envelope,
        rawText,
      );
      strategyResult = {
        ...strategyResult,
        integrityCheck: {
          valid: verified.valid,
          errors: [...verified.errors],
        },
      };
      evalMetrics = evaluateStrategyResult({
        task: params.task,
        result: strategyResult,
        snapshotUnits: params.snapshotUnits,
        dualTokenizers: {
          o200kBase: params.o200kTokenizer,
          cl100kBase: params.cl100kTokenizer,
        },
      });
    }

    return {
      raw: {
        callSequence: params.callSequence,
        modeId: params.modeConfig.id,
        phase: params.phase,
        taskId: params.task.id,
        repetition: params.repetition,
        startedAtIso: callResult.startedAtIso,
        finishedAtIso: callResult.finishedAtIso,
        durationMs: callResult.durationMs,
        jsonRpcRequest: callResult.jsonRpcRequest,
        toolArguments,
        isError: false,
        transportError: null,
        rawText,
        rawTextSha256,
        canonicalSha256,
        structuredContentPresent: structuredContent !== undefined,
        structuredContentMatchesText: verified.structuredContentMatchesText,
        serverTiming,
        integrityValid: verified.valid,
        integrityErrors: verified.errors,
      },
      envelope,
      strategyResult,
      evalMetrics,
      referencedFiles: [...new Set(referencedFiles)].sort((a, b) => a.localeCompare(b)),
      ceilingTriggered: false,
      childTerminated: false,
      childPid: params.client.pid,
    };
  }

  // Treatment Arm B: experimental-hybrid-compact
  const verified = verifyExperimentalHybridMcpResponse({
    rawText,
    structuredContent,
    characterBudget: params.characterBudget,
    maxUtf8Bytes: params.maxUtf8Bytes,
    targetRoot: params.projectRoot,
  });
  const envelope = verified.envelope;
  const canonicalSha256 = envelope ? rawTextSha256 : null;

  let strategyResult: StrategyResult | null = null;
  let evalMetrics: TaskEvaluationMetrics | null = null;
  const referencedFiles: string[] = [];
  if (envelope) {
    for (const filePath of Object.values(envelope.files ?? {})) {
      referencedFiles.push(filePath);
    }
    strategyResult = hybridEnvelopeToStrategyResult({
      strategyId: params.modeConfig.id,
      strategyLabel: params.modeConfig.armLabel,
      budget: params.characterBudget,
      envelope,
      serialized: rawText,
      integrityCheck: {
        valid: verified.valid,
        errors: [...verified.errors],
      },
      globalDiagnosticCount: params.globalDiagnosticCount,
    });
    evalMetrics = evaluateStrategyResult({
      task: params.task,
      result: strategyResult,
      snapshotUnits: params.snapshotUnits,
      dualTokenizers: {
        o200kBase: params.o200kTokenizer,
        cl100kBase: params.cl100kTokenizer,
      },
    });
  }

  return {
    raw: {
      callSequence: params.callSequence,
      modeId: params.modeConfig.id,
      phase: params.phase,
      taskId: params.task.id,
      repetition: params.repetition,
      startedAtIso: callResult.startedAtIso,
      finishedAtIso: callResult.finishedAtIso,
      durationMs: callResult.durationMs,
      jsonRpcRequest: callResult.jsonRpcRequest,
      toolArguments,
      isError: false,
      transportError: null,
      rawText,
      rawTextSha256,
      canonicalSha256,
      structuredContentPresent: structuredContent !== undefined,
      structuredContentMatchesText: verified.structuredContentMatchesText,
      serverTiming: { cached: null, analysisDurationMs: null, assemblyDurationMs: null },
      integrityValid: verified.valid,
      integrityErrors: verified.errors,
    },
    envelope,
    strategyResult,
    evalMetrics,
    referencedFiles: [...new Set(referencedFiles)].sort((a, b) => a.localeCompare(b)),
    ceilingTriggered: false,
    childTerminated: false,
    childPid: params.client.pid,
  };
}

function buildTaskModeResult(params: {
  readonly task: EvalTask;
  readonly modeConfig: McpBenchmarkModeConfig;
  readonly characterBudget: number;
  readonly plannedRepetitions: number;
  readonly records: readonly {
    raw: McpRawCallRecord;
    envelope: CompactTaskContextEnvelope | HybridContextEnvelope | null;
    strategyResult: StrategyResult | null;
    evalMetrics: TaskEvaluationMetrics | null;
    referencedFiles: string[];
  }[];
}): McpTaskModeResult {
  const { task, modeConfig, characterBudget, plannedRepetitions, records } = params;
  const completedRepetitions = records.filter((r) => !r.raw.interruptedByCeiling).length;
  const errorCount = records.filter((r) => r.raw.isError).length;
  const integrityFailureCount = records.filter((r) => !r.raw.integrityValid).length;
  const allErrors = records.flatMap((r) =>
    r.raw.integrityErrors.map((err) => `rep ${r.raw.repetition}: ${err}`),
  );

  const samplesMs = records
    .filter((r) => !r.raw.isError && !r.raw.transportError)
    .map((r) => r.raw.durationMs);
  const cachedLatency = summarizeCachedLatency(samplesMs);

  const validRecords = records.filter((r) => !r.raw.isError && r.envelope && r.evalMetrics);
  const repeatRawIdentical =
    validRecords.length >= 2
      ? new Set(validRecords.map((r) => r.raw.rawTextSha256)).size === 1
      : validRecords.length === 1
        ? true
        : null;
  const repeatCanonicalIdentical =
    validRecords.length >= 2
      ? new Set(validRecords.map((r) => r.raw.canonicalSha256)).size === 1
      : validRecords.length === 1
        ? true
        : null;

  const rep = validRecords[0];
  if (!rep || !rep.envelope || !rep.evalMetrics || !rep.strategyResult) {
    return {
      taskId: task.id,
      taskTitle: task.title,
      modeId: modeConfig.id,
      characterBudget,
      plannedRepetitions,
      completedRepetitions,
      errorCount,
      integrityFailureCount,
      repeatRawIdentical,
      repeatCanonicalIdentical,
      cachedLatency,
      size: null,
      coverage: null,
      operations: null,
      diagnostics: null,
      omissions: null,
      integrity: {
        valid: false,
        errors: allErrors.length > 0 ? allErrors : ['No valid MCP response completed.'],
        envelopeVersion: null,
        chunksUntrusted: null,
        serverVerifiedFlag: null,
      },
      referencedFiles: [],
      errors: allErrors,
    };
  }

  const metrics = rep.evalMetrics;
  const snippets = rep.strategyResult.snippetTelemetry?.snippets ?? [];
  const sourceTextChars = snippets.reduce((sum, s) => sum + s.code.length, 0);
  const sourceSharePercent =
    metrics.serializedCharacters === 0
      ? 0
      : round2((sourceTextChars / metrics.serializedCharacters) * 100);

  const fragmentCov = computeFragmentCoverage(task.evidenceRequirements, snippets);
  const se = metrics.sourceEvidence;
  const analyzableItems = (se?.items ?? []).filter((item) => item.scope === 'analyzable');
  const analyzableComplete = analyzableItems.filter((item) => item.status === 'complete').length;
  const analyzablePartial = analyzableItems.filter((item) => item.status === 'partial').length;
  const analyzableMissing = analyzableItems.filter((item) => item.status === 'missing').length;

  const returnedDiagnostics = extractDiagnosticsDetails(modeConfig.id, rep.envelope);
  const returnedOmissions = extractAnalysisOmissionsDetails(modeConfig.id, rep.envelope);
  const expectedOmissions = EXPECTED_TASK_RELEVANT_OMISSIONS[task.id] ?? [];
  const retainedExpectedOmissions = expectedOmissions.filter((exp) =>
    returnedOmissions.some(
      (actual) =>
        actual.file === exp.file && actual.line === exp.line && actual.reason === exp.reason,
    ),
  ).length;

  const envelopeVersion =
    modeConfig.id === 'production-compact-snippets'
      ? `compact-${(rep.envelope as CompactTaskContextEnvelope).compactVersion}`
      : (rep.envelope as HybridContextEnvelope).version;
  const chunksUntrusted =
    modeConfig.id === 'experimental-hybrid-compact'
      ? (rep.envelope as HybridContextEnvelope).chunksUntrusted === true
      : null;
  const serverVerifiedFlag =
    modeConfig.id === 'experimental-hybrid-compact'
      ? (rep.envelope as HybridContextEnvelope).retrieval.verified === true
      : null;
  const globalCountReported =
    modeConfig.id === 'production-compact-snippets'
      ? (rep.envelope as CompactTaskContextEnvelope).retrieval.diagnosticsSummary.global
      : null;

  const cutoff5 = metrics.cutoffs.find((c) => c.k === 5);
  const cutoff10 = metrics.cutoffs.find((c) => c.k === 10);

  return {
    taskId: task.id,
    taskTitle: task.title,
    modeId: modeConfig.id,
    characterBudget,
    plannedRepetitions,
    completedRepetitions,
    errorCount,
    integrityFailureCount,
    repeatRawIdentical,
    repeatCanonicalIdentical,
    cachedLatency,
    size: {
      serializedCharacters: metrics.serializedCharacters,
      utf8Bytes: metrics.utf8Bytes,
      tokenizerCounts: metrics.dualPayloadTokens ?? { o200kBase: 0, cl100kBase: 0 },
      sourceTextChars,
      sourceSharePercent,
    },
    coverage: {
      analyzableRequirements: se?.analyzableRequirements ?? 0,
      outsideScopeRequirements: se?.outsideScopeRequirements ?? 0,
      completeRequirements: analyzableComplete,
      partialRequirements: analyzablePartial,
      missingAnalyzableRequirements: analyzableMissing,
      rawMissingRequirements: se?.missingCount ?? 0,
      matchedAnalyzableFragments: fragmentCov.matchedAnalyzableFragments,
      totalAnalyzableFragments: fragmentCov.totalAnalyzableFragments,
      fragmentCoverageRate: fragmentCov.fragmentCoverageRate,
      relevantUnitsRetrieved: metrics.relevantRetrievedCount,
      totalRelevantUnits: metrics.totalRelevant,
      snapshotPresentRelevantUnits: metrics.snapshotPresentRelevant,
      microRecall:
        metrics.totalRelevant === 0
          ? 0
          : round4(metrics.relevantRetrievedCount / metrics.totalRelevant),
      microSnapshotRecall:
        metrics.snapshotPresentRelevant === 0
          ? null
          : round4(metrics.relevantRetrievedCount / metrics.snapshotPresentRelevant),
      mrr: metrics.mrr,
      discoveryMrr: metrics.discovery.mrr,
      precisionAt5: cutoff5?.precisionAtK ?? 0,
      precisionAt10: cutoff10?.precisionAtK ?? 0,
      recallAt10: cutoff10?.recallAtK ?? 0,
      confirmedIrrelevantRetrieved: metrics.confirmedIrrelevantRetrievedCount,
      unjudgedRetrieved: metrics.unjudgedRetrievedCount,
      uniqueSourceLines: se?.uniqueSourceLines ?? 0,
      duplicateOrOverlappingLines: se?.duplicateOrOverlappingLines ?? 0,
      snippetsOrChunksRetained: snippets.length,
      requirementDetails: (se?.items ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        scope: item.scope,
        status: item.status,
        failureReason: item.failureReason,
        matchedFragments: fragmentCov.byRequirementId[item.id]?.matchedFragments ?? 0,
        totalFragments: fragmentCov.byRequirementId[item.id]?.totalFragments ?? 0,
      })),
    },
    operations: {
      relevantExpected: metrics.operationRetention.relevantOperations,
      relevantRetained: metrics.operationRetention.retainedAtBudget,
      totalReturned: rep.strategyResult.returnedOperationUnits.length,
      retainedUnits: metrics.operationRetention.retainedUnits,
    },
    diagnostics: {
      relevantExpected: metrics.diagnosticRetention.relevantDiagnostics,
      relevantRetained: metrics.diagnosticRetention.retainedAtBudget,
      totalReturned: returnedDiagnostics.length,
      globalCountReported,
      retainedRelevantUnits: metrics.diagnosticRetention.retainedUnits,
      returnedDetails: returnedDiagnostics,
    },
    omissions: {
      budgetTruncated: metrics.budgetTruncated,
      analysisOmissionsReturnedCount: returnedOmissions.length,
      taskRelevantAnalysisOmissionsExpected: expectedOmissions.length,
      taskRelevantAnalysisOmissionsRetained: retainedExpectedOmissions,
      analysisOmissionsDetails: returnedOmissions,
      omittedByBudget: {
        nodes: metrics.omittedByBudget.nodes,
        relationships: metrics.omittedByBudget.relationships,
        diagnostics: metrics.omittedByBudget.diagnostics,
        operations: metrics.omittedByBudget.operations,
        analysisOmissions: metrics.omittedByBudget.analysisOmissions,
        snippetsOrChunks: metrics.omittedByBudget.snippets ?? 0,
      },
    },
    integrity: {
      valid: integrityFailureCount === 0 && errorCount === 0,
      errors: allErrors,
      envelopeVersion,
      chunksUntrusted,
      serverVerifiedFlag,
    },
    referencedFiles: rep.referencedFiles,
    errors: allErrors,
  };
}

function buildModeAggregate(params: {
  readonly modeConfig: McpBenchmarkModeConfig;
  readonly taskCount: number;
  readonly measuredRepetitions: number;
  readonly session: McpModeSessionSummary | undefined;
  readonly taskResults: readonly McpTaskModeResult[];
}): McpModeAggregateSummary {
  const { modeConfig, taskCount, measuredRepetitions, session, taskResults } = params;
  const validTasks = taskResults.filter((r) => r.size !== null && r.coverage !== null);
  const n = validTasks.length;

  const allCachedSamples = taskResults.flatMap((r) => r.cachedLatency.samplesMs);
  const taskMedians = taskResults
    .map((r) => r.cachedLatency.medianMs)
    .filter((v): v is number => v !== null);

  const totalSerializedCharacters = validTasks.reduce(
    (sum, r) => sum + (r.size?.serializedCharacters ?? 0),
    0,
  );
  const totalUtf8Bytes = validTasks.reduce((sum, r) => sum + (r.size?.utf8Bytes ?? 0), 0);
  const totalO200kTokens = validTasks.reduce(
    (sum, r) => sum + (r.size?.tokenizerCounts.o200kBase ?? 0),
    0,
  );
  const totalCl100kTokens = validTasks.reduce(
    (sum, r) => sum + (r.size?.tokenizerCounts.cl100kBase ?? 0),
    0,
  );
  const meanSourceSharePercent =
    n === 0
      ? 0
      : round2(validTasks.reduce((sum, r) => sum + (r.size?.sourceSharePercent ?? 0), 0) / n);

  const matchedAnalyzableFragments = validTasks.reduce(
    (sum, r) => sum + (r.coverage?.matchedAnalyzableFragments ?? 0),
    0,
  );
  const totalAnalyzableFragments = validTasks.reduce(
    (sum, r) => sum + (r.coverage?.totalAnalyzableFragments ?? 0),
    0,
  );
  const relevantUnitsRetrieved = validTasks.reduce(
    (sum, r) => sum + (r.coverage?.relevantUnitsRetrieved ?? 0),
    0,
  );
  const totalRelevantUnits = validTasks.reduce(
    (sum, r) => sum + (r.coverage?.totalRelevantUnits ?? 0),
    0,
  );
  const snapshotPresentRelevantUnits = validTasks.reduce(
    (sum, r) => sum + (r.coverage?.snapshotPresentRelevantUnits ?? 0),
    0,
  );

  return {
    modeId: modeConfig.id,
    armLabel: modeConfig.armLabel,
    tasksCompleted: n,
    plannedMeasuredCalls: taskCount * measuredRepetitions,
    completedMeasuredCalls: taskResults.reduce((sum, r) => sum + r.completedRepetitions, 0),
    errorCalls: taskResults.reduce((sum, r) => sum + r.errorCount, 0),
    integrityFailureCalls: taskResults.reduce((sum, r) => sum + r.integrityFailureCount, 0),
    tasksWithCanonicalDeterminism: taskResults.filter((r) => r.repeatCanonicalIdentical === true)
      .length,
    tasksWithRawDeterminism: taskResults.filter((r) => r.repeatRawIdentical === true).length,
    serverStartupAndHandshakeMs: session?.serverStartupAndHandshakeMs ?? 0,
    coldStartWarmupMs: session?.warmupColdStart.durationMs ?? null,
    cachedLatencyMedianAcrossTasksMs: computeMedian(taskMedians),
    cachedLatencyMinMs: allCachedSamples.length > 0 ? round3(Math.min(...allCachedSamples)) : null,
    cachedLatencyMaxMs: allCachedSamples.length > 0 ? round3(Math.max(...allCachedSamples)) : null,
    totalSerializedCharacters,
    meanSerializedCharacters: n === 0 ? 0 : Math.round(totalSerializedCharacters / n),
    totalUtf8Bytes,
    meanUtf8Bytes: n === 0 ? 0 : Math.round(totalUtf8Bytes / n),
    totalO200kTokens,
    meanO200kTokens: n === 0 ? 0 : Math.round(totalO200kTokens / n),
    totalCl100kTokens,
    meanCl100kTokens: n === 0 ? 0 : Math.round(totalCl100kTokens / n),
    meanSourceSharePercent,
    analyzableRequirementsComplete: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.completeRequirements ?? 0),
      0,
    ),
    analyzableRequirementsPartial: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.partialRequirements ?? 0),
      0,
    ),
    analyzableRequirementsMissing: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.missingAnalyzableRequirements ?? 0),
      0,
    ),
    analyzableRequirementsTotal: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.analyzableRequirements ?? 0),
      0,
    ),
    outsideScopeRequirementsTotal: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.outsideScopeRequirements ?? 0),
      0,
    ),
    matchedAnalyzableFragments,
    totalAnalyzableFragments,
    fragmentCoverageRate:
      totalAnalyzableFragments === 0
        ? null
        : round4(matchedAnalyzableFragments / totalAnalyzableFragments),
    relevantUnitsRetrieved,
    totalRelevantUnits,
    snapshotPresentRelevantUnits,
    microRecall:
      totalRelevantUnits === 0 ? 0 : round4(relevantUnitsRetrieved / totalRelevantUnits),
    microSnapshotRecall:
      snapshotPresentRelevantUnits === 0
        ? null
        : round4(relevantUnitsRetrieved / snapshotPresentRelevantUnits),
    meanMrr:
      n === 0
        ? 0
        : round4(validTasks.reduce((sum, r) => sum + (r.coverage?.mrr ?? 0), 0) / n),
    meanDiscoveryMrr:
      n === 0
        ? 0
        : round4(validTasks.reduce((sum, r) => sum + (r.coverage?.discoveryMrr ?? 0), 0) / n),
    relevantOperationsRetained: validTasks.reduce(
      (sum, r) => sum + (r.operations?.relevantRetained ?? 0),
      0,
    ),
    relevantOperationsExpected: validTasks.reduce(
      (sum, r) => sum + (r.operations?.relevantExpected ?? 0),
      0,
    ),
    relevantDiagnosticsRetained: validTasks.reduce(
      (sum, r) => sum + (r.diagnostics?.relevantRetained ?? 0),
      0,
    ),
    relevantDiagnosticsExpected: validTasks.reduce(
      (sum, r) => sum + (r.diagnostics?.relevantExpected ?? 0),
      0,
    ),
    totalDiagnosticsReturned: validTasks.reduce(
      (sum, r) => sum + (r.diagnostics?.totalReturned ?? 0),
      0,
    ),
    taskRelevantAnalysisOmissionsRetained: validTasks.reduce(
      (sum, r) => sum + (r.omissions?.taskRelevantAnalysisOmissionsRetained ?? 0),
      0,
    ),
    taskRelevantAnalysisOmissionsExpected: validTasks.reduce(
      (sum, r) => sum + (r.omissions?.taskRelevantAnalysisOmissionsExpected ?? 0),
      0,
    ),
    totalAnalysisOmissionsReturned: validTasks.reduce(
      (sum, r) => sum + (r.omissions?.analysisOmissionsReturnedCount ?? 0),
      0,
    ),
    totalSnippetsOrChunksRetained: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.snippetsOrChunksRetained ?? 0),
      0,
    ),
    totalUniqueSourceLines: validTasks.reduce(
      (sum, r) => sum + (r.coverage?.uniqueSourceLines ?? 0),
      0,
    ),
  };
}

function extractDiagnosticsDetails(
  modeId: McpBenchmarkModeId,
  envelope: CompactTaskContextEnvelope | HybridContextEnvelope,
): McpReturnedDiagnosticDetail[] {
  if (modeId === 'production-compact-snippets') {
    const compact = envelope as CompactTaskContextEnvelope;
    const fileMap = new Map(compact.files.map((group) => [group.f, group.path]));
    const details: McpReturnedDiagnosticDetail[] = [];
    for (const group of compact.diagnostics) {
      const file = fileMap.get(group[0]) ?? group[0];
      const classification = group[1];
      const reason = group[2];
      for (const site of group[4]) {
        const coords = site.includes('@') ? site.slice(0, site.indexOf('@')) : site;
        const line = Number.parseInt(coords.split(':')[0] ?? '0', 10);
        details.push({ file, line, reason, classification });
      }
    }
    return details;
  }

  const hybrid = envelope as HybridContextEnvelope;
  return hybrid.diagnostics.map((diag) => ({
    file: hybrid.files[diag[0]] ?? diag[0],
    line: diag[1],
    reason: diag[3],
    classification: diag[4],
  }));
}

function extractAnalysisOmissionsDetails(
  modeId: McpBenchmarkModeId,
  envelope: CompactTaskContextEnvelope | HybridContextEnvelope,
): McpReturnedOmissionDetail[] {
  if (modeId === 'production-compact-snippets') {
    const compact = envelope as CompactTaskContextEnvelope;
    return (compact.analysisOmissions ?? []).map((om) => ({
      file: om.file,
      line: om.line,
      col: om.column,
      reason: om.reason,
      detail: om.detail,
    }));
  }

  const hybrid = envelope as HybridContextEnvelope;
  return hybrid.analysisOmissions.map((om) => ({
    file: hybrid.files[om.f] ?? om.f,
    line: om.line,
    col: om.col,
    reason: om.reason,
    detail: om.detail,
  }));
}

function stripProductionTiming(envelope: CompactTaskContextEnvelope): Record<string, unknown> {
  const clone = structuredClone(envelope) as unknown as Record<string, unknown>;
  delete clone.timing;
  const retrieval = clone.retrieval as Record<string, unknown> | undefined;
  if (retrieval && 'serializedCharacters' in retrieval) {
    delete retrieval.serializedCharacters;
  }
  return clone;
}

function summarizeCachedLatency(samplesMs: readonly number[]): McpTaskModeLatencySummary {
  if (samplesMs.length === 0) {
    return {
      scope: 'cached-retrieval-only',
      repetitionCount: 0,
      samplesMs: [],
      minMs: null,
      medianMs: null,
      meanMs: null,
      maxMs: null,
    };
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  return {
    scope: 'cached-retrieval-only',
    repetitionCount: samplesMs.length,
    samplesMs: samplesMs.map(round3),
    minMs: round3(sorted[0]!),
    medianMs: computeMedian(sorted),
    meanMs: round3(samplesMs.reduce((s, v) => s + v, 0) / samplesMs.length),
    maxMs: round3(sorted[sorted.length - 1]!),
  };
}

function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return round3(
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2,
  );
}

export function captureScannerRepoProvenance(
  repoDir: string,
  serverEntry: string,
): ScannerRepoProvenance {
  const inputRelPaths = [
    path.relative(repoDir, serverEntry).split(path.sep).join('/'),
    'apps/mcp-server/src/server.ts',
    'apps/mcp-server/src/session.ts',
    'apps/mcp-server/src/hybrid-context.ts',
    'packages/retrieval/src/hybrid-context.ts',
    'packages/context/src/compact.ts',
    'packages/eval/src/dataset.ts',
    'packages/eval/src/mcp-benchmark.ts',
    'packages/eval/src/mcp-benchmark-cli.ts',
    'packages/eval/src/snapshot-worker.ts',
  ];
  const inputFileHashes: Record<string, string | null> = {};
  for (const rel of inputRelPaths) {
    inputFileHashes[rel] = hashFileIfExists(path.resolve(repoDir, rel));
  }

  try {
    const gitOpts = {
      encoding: 'utf8' as const,
      stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    };
    const gitHead = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], gitOpts).trim();
    const gitBranch = execFileSync(
      'git',
      ['-C', repoDir, 'rev-parse', '--abbrev-ref', 'HEAD'],
      gitOpts,
    ).trim();
    const rawStatus = execFileSync('git', ['-C', repoDir, 'status', '--short'], gitOpts);
    const gitStatusShort = rawStatus
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);
    const gitDiffStat = execFileSync('git', ['-C', repoDir, 'diff', '--stat'], gitOpts).trim();
    const gitCachedDiffStat = execFileSync(
      'git',
      ['-C', repoDir, 'diff', '--cached', '--stat'],
      gitOpts,
    ).trim();
    const rawDiff = execFileSync('git', ['-C', repoDir, 'diff'], gitOpts);

    return {
      resolvedFrom: 'scanner-package-location',
      gitAvailable: true,
      gitHead: gitHead || null,
      gitBranch: gitBranch || null,
      workingTreeClean: gitStatusShort.length === 0,
      gitStatusShort,
      gitDiffStat: gitDiffStat || null,
      gitCachedDiffStat: gitCachedDiffStat || null,
      gitDiffSha256: sha256Hex(rawDiff),
      inputFileHashes,
    };
  } catch {
    return {
      resolvedFrom: 'scanner-package-location',
      gitAvailable: false,
      gitHead: null,
      gitBranch: null,
      workingTreeClean: null,
      gitStatusShort: null,
      gitDiffStat: null,
      gitCachedDiffStat: null,
      gitDiffSha256: null,
      inputFileHashes,
    };
  }
}

export function captureEligibleFrontendManifest(
  projectRoot: string,
  config: FssyncConfig,
): { fingerprint: string; manifest: Record<string, string>; fileCount: number } {
  const projectReal = fs.realpathSync(projectRoot);
  const frontendRoot = path.resolve(projectRoot, config.frontend.root);
  const files = listFrontendFiles(frontendRoot, config.frontend.include, config.frontend.exclude);
  const rawHashes: Record<string, string> = {};
  for (const absRealFile of files) {
    const relPosix = path.relative(projectReal, absRealFile).split(path.sep).join('/');
    const digest = hashFileIfExists(absRealFile);
    if (digest !== null) {
      rawHashes[relPosix] = digest;
    }
  }
  const sortedKeys = Object.keys(rawHashes).sort((a, b) => a.localeCompare(b));
  const manifest: Record<string, string> = {};
  const hasher = createHash('sha256');
  for (const file of sortedKeys) {
    manifest[file] = rawHashes[file]!;
    hasher.update(`${file}\0${rawHashes[file]!}\n`, 'utf8');
  }
  return {
    fingerprint: hasher.digest('hex'),
    manifest,
    fileCount: sortedKeys.length,
  };
}

function diffManifests(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): string[] {
  const diffs: string[] = [];
  const allKeys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const key of allKeys) {
    if (before[key] === undefined) diffs.push(`frontend-added:${key}`);
    else if (after[key] === undefined) diffs.push(`frontend-removed:${key}`);
    else if (before[key] !== after[key]) diffs.push(`frontend-changed:${key}`);
  }
  return diffs;
}

function resolveScannerRepoDir(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  let cursor = moduleDir;
  for (let i = 0; i < 6; i += 1) {
    if (fs.existsSync(path.join(cursor, '.git'))) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(moduleDir, '..', '..', '..');
}

export function detectPnpmVersion(): string | null {
  try {
    return execFileSync('pnpm', ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
  } catch {
    return null;
  }
}

export function hashFileIfExists(filePath: string): string | null {
  try {
    const content = fs.readFileSync(filePath);
    return createHash('sha256').update(content).digest('hex');
  } catch {
    return null;
  }
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function formatMcpBenchmarkMarkdown(
  report: McpBenchmarkReport,
  options?: { readonly jsonArtifactPath?: string; readonly rawArtifactPath?: string },
): string {
  const lines: string[] = [];
  const prodAgg = report.aggregates.find((a) => a.modeId === 'production-compact-snippets');
  const hybAgg = report.aggregates.find((a) => a.modeId === 'experimental-hybrid-compact');

  lines.push('# F6.6b — Controlled Live MCP Benchmark Report');
  lines.push('');
  lines.push(`- **Generated at:** \`${report.generatedAt}\``);
  lines.push(
    `- **Campaign status:** ${report.completed ? 'Completed within bounds' : 'Incomplete'}${report.stoppedEarlyDueToCeiling ? ' (STOPPED EARLY AT WALL-CLOCK CEILING)' : ''} — elapsed wall-clock \`${report.elapsedWallClockMs} ms\` vs. \`${report.protocol.configuredLimits.wallClockCeilingMs} ms\` ceiling`,
  );
  if (report.interruptedOperation) {
    lines.push(
      `- **Interrupted operation:** phase \`${report.interruptedOperation.phase}\`, mode \`${report.interruptedOperation.modeId ?? 'none'}\`, task \`${report.interruptedOperation.taskId ?? 'none'}\`, repetition \`${report.interruptedOperation.repetition ?? 'n/a'}\`, elapsed \`${report.interruptedOperation.elapsedMsAtInterrupt} ms\`, child terminated \`${String(report.interruptedOperation.childTerminated)}\` — ${report.interruptedOperation.reason}`,
    );
  }
  if (report.finalizationCompleted === false) {
    lines.push(
      '- **Finalization status:** Incomplete / skipped due to wall-clock ceiling (post-run target stability verification, scanner Git provenance, and environment finalization unavailable).',
    );
  }
  if (options?.jsonArtifactPath) {
    lines.push(`- **Machine-readable report:** \`${options.jsonArtifactPath}\``);
  }
  if (options?.rawArtifactPath) {
    lines.push(`- **Raw MCP stdio transcript:** \`${options.rawArtifactPath}\``);
  }
  lines.push(
    `- **Scope boundary:** **Retrieval evaluation over real built MCP stdio server only.** Controlled coding-agent experiments were **not executed** (\`supportedWithoutAdditionalPaidApi: ${String(report.codingAgentAssessment.supportedWithoutAdditionalPaidApi)}\`); coding-agent correctness, actual model token consumption, agent tool calls, and agent execution time are explicitly \`unavailable\`.`,
  );
  lines.push('');

  lines.push('## 1. Protocol, Bounds & Plan Reconciliation');
  lines.push('');
  lines.push(`- **Dataset:** \`${report.protocol.datasetId}\` (v\`${report.protocol.datasetVersion}\`)`);
  lines.push(
    `- **Frozen tasks (${report.protocol.frozenTaskIds.length}):** ${report.protocol.frozenTaskIds.map((id) => `\`${id}\``).join(', ')}`,
  );
  lines.push(`- **Reconciliation:** ${report.protocol.reconciliationNote}`);
  lines.push(
    `- **Hard bounds enforced:** \`${report.protocol.configuredLimits.taskCount}\` tasks × \`${report.protocol.configuredLimits.modeCount}\` modes × \`${report.protocol.configuredLimits.measuredRepetitions}\` measured cached repetitions + \`${report.protocol.configuredLimits.warmupRunsPerMode}\` unmeasured cold-start warm-up per mode; wall-clock ceiling \`${report.protocol.configuredLimits.wallClockCeilingMs} ms\` (30 min).`,
  );
  lines.push(
    `- **Identical budget across both arms:** \`characterBudget = ${report.protocol.characterBudget}\` UTF-16 code units; MCP UTF-8 cap \`${report.protocol.maxUtf8Bytes}\` bytes.`,
  );
  lines.push(
    `- **Pinned payload tokenizers (serialized JSON payload only):** \`${report.protocol.tokenizers.o200k_base.packageName}@${report.protocol.tokenizers.o200k_base.packageVersion}\` (\`o200k_base\` and \`cl100k_base\`).`,
  );
  lines.push(`- **Protocol config SHA-256:** \`${report.protocol.protocolConfigSha256}\``);
  lines.push(`- **Frozen tasks & labels SHA-256:** \`${report.protocol.frozenTasksAndLabelsSha256}\``);
  lines.push('');
  lines.push('### Compared Modes (Zero Tuning, Production Default Preserved)');
  lines.push('');
  for (const mode of report.protocol.modes) {
    lines.push(`- **${mode.armLabel}** (\`${mode.id}\`): ${mode.fixedServerDefaultsNote}`);
  }
  lines.push('');

  lines.push('## 2. Provenance, Environment & Honest Gaps');
  lines.push('');
  lines.push('### 2.1 Environment & Scanner Repository');
  lines.push('');
  lines.push(
    `- **Runtime:** Node \`${report.environment.nodeVersion}\`, pnpm \`${report.environment.pnpmVersion ?? 'unknown'}\`, \`${report.environment.platform}/${report.environment.arch}\`, CPU \`${report.environment.cpuModel}\` (\`${report.environment.availableParallelism}\` logical cores)`,
  );
  lines.push(
    `- **Built MCP server:** \`${report.environment.mcpServerEntry}\` (SHA-256: \`${report.environment.mcpServerEntrySha256 ?? 'missing'}\`)`,
  );
  lines.push(
    `- **Scanner Git state:** \`gitAvailable=${String(report.provenance.scannerRepo.gitAvailable)}\`, branch \`${report.provenance.scannerRepo.gitBranch ?? 'unverifiable'}\`, HEAD \`${report.provenance.scannerRepo.gitHead ?? 'unverifiable'}\`, \`workingTreeClean=${String(report.provenance.scannerRepo.workingTreeClean)}\`, unstaged diff SHA-256 \`${report.provenance.scannerRepo.gitDiffSha256 ?? 'n/a'}\``,
  );
  lines.push('');
  lines.push('| Scanner Input File | SHA-256 |');
  lines.push('| --- | --- |');
  for (const [relFile, hash] of Object.entries(report.provenance.scannerRepo.inputFileHashes)) {
    lines.push(`| \`${relFile}\` | \`${hash ?? 'missing'}\` |`);
  }
  lines.push('');
  lines.push('### 2.2 Target Provenance (`/eval-target`)');
  lines.push('');
  const target = report.provenance.targetRepo;
  lines.push(`- **Target kind:** \`${target.targetKind}\` (\`${target.targetRoot}\`)`);
  lines.push(
    `- **Current Target Git state (before / after):** **\`${target.currentGitStateBefore.status}\`** / **\`${target.currentGitStateAfter.status}\`** (\`gitAvailable=${String(target.currentGitStateBefore.gitAvailable)}\`, \`gitHead=${String(target.currentGitStateBefore.gitHead)}\`, \`workingTreeClean=${String(target.currentGitStateBefore.workingTreeClean)}\`). ${target.currentGitStateBefore.reason ?? ''}`,
  );
  lines.push(
    `- **Historical \`provenance.txt\`:** present=\`${String(target.historicalProvenanceFile.present)}\`, SHA-256=\`${target.historicalProvenanceFile.sha256 ?? 'n/a'}\`, status=\`${target.historicalProvenanceFile.status}\`, \`proofOfCurrentState=${String(target.historicalProvenanceFile.proofOfCurrentState)}\` (${target.historicalProvenanceFile.note})`,
  );
  lines.push(
    `- **Target config (\`${target.configFile.path}\`):** SHA-256 \`${target.configFile.sha256Before ?? 'missing'}\` (stable during run: \`${String(target.configFile.stable)}\`)`,
  );
  lines.push(
    `- **Target OpenAPI (\`${target.openapiFile.path}\`):** SHA-256 \`${target.openapiFile.sha256Before ?? 'missing'}\` (matches pinned dataset SHA-256: \`${String(target.openapiFile.expectedSha256Matches)}\`, operations: \`${target.openapiFile.operationCount}/${target.openapiFile.expectedOperationCount}\`, stable: \`${String(target.openapiFile.stable)}\`)`,
  );
  if (target.tsconfigFile) {
    lines.push(
      `- **Target tsconfig (\`${target.tsconfigFile.path}\`):** SHA-256 \`${target.tsconfigFile.sha256Before ?? 'missing'}\` (stable: \`${String(target.tsconfigFile.stable)}\`)`,
    );
  }
  lines.push(
    `- **Analyzed frontend files:** \`${target.frontendFileCountBefore}\` before / \`${target.frontendFileCountAfter}\` after; content fingerprint \`${target.frontendContentFingerprintBefore}\`; \`inputsStableDuringRun=${String(target.inputsStableDuringRun)}\` (\`changedDuringRun=${target.changedDuringRun.length}\`); target files referenced in MCP responses: \`${Object.keys(target.referencedTargetFiles).length}\` (all SHA-256 hashes recorded in JSON artifact).`,
  );
  lines.push('');
  lines.push('### 2.3 Explicit Provenance Gaps');
  lines.push('');
  for (const gap of report.provenance.provenanceGaps) {
    lines.push(`- ${gap}`);
  }
  lines.push('');

  lines.push('## 3. Coding-Agent Experiment Availability Assessment');
  lines.push('');
  lines.push(
    `- **Supported without additional paid API usage:** \`${String(report.codingAgentAssessment.supportedWithoutAdditionalPaidApi)}\` (executed: \`${String(report.codingAgentAssessment.executed)}\`)`,
  );
  lines.push(`- **Reason:** ${report.codingAgentAssessment.reason}`);
  lines.push(
    `- **Unavailable metrics (explicitly marked unavailable):** ${report.codingAgentAssessment.unavailableMetrics.map((m) => `\`${m}\``).join(', ')}`,
  );
  lines.push(`- **Metric boundary:** ${report.codingAgentAssessment.distinctionNote}`);
  lines.push('');

  lines.push('## 4. Aggregate Retrieval Comparison (6 Frozen Tasks × 3 Cached Repetitions @ 16,000 Chars)');
  lines.push('');
  lines.push(
    '| Metric | Control Arm A (`production-compact-snippets`) | Treatment Arm B (`experimental-hybrid-compact`) | Observed Delta (B − A) |',
  );
  lines.push('| --- | ---: | ---: | ---: |');
  if (prodAgg && hybAgg) {
    const fmtDelta = (b: number, a: number, suffix = ''): string => {
      const d = round2(b - a);
      return `${d >= 0 ? '+' : ''}${d}${suffix}`;
    };
    lines.push(
      `| Measured calls completed (errors / integrity failures) | ${prodAgg.completedMeasuredCalls}/${prodAgg.plannedMeasuredCalls} (${prodAgg.errorCalls} / ${prodAgg.integrityFailureCalls}) | ${hybAgg.completedMeasuredCalls}/${hybAgg.plannedMeasuredCalls} (${hybAgg.errorCalls} / ${hybAgg.integrityFailureCalls}) | — |`,
    );
    lines.push(
      `| Repeat determinism (canonical / raw) | ${prodAgg.tasksWithCanonicalDeterminism}/${prodAgg.tasksCompleted} / ${prodAgg.tasksWithRawDeterminism}/${prodAgg.tasksCompleted} | ${hybAgg.tasksWithCanonicalDeterminism}/${hybAgg.tasksCompleted} / ${hybAgg.tasksWithRawDeterminism}/${hybAgg.tasksCompleted} | — |`,
    );
    lines.push(
      `| Total UTF-16 chars (mean/task) | ${prodAgg.totalSerializedCharacters.toLocaleString('en-US')} (${prodAgg.meanSerializedCharacters.toLocaleString('en-US')}) | ${hybAgg.totalSerializedCharacters.toLocaleString('en-US')} (${hybAgg.meanSerializedCharacters.toLocaleString('en-US')}) | ${fmtDelta(hybAgg.totalSerializedCharacters, prodAgg.totalSerializedCharacters)} |`,
    );
    lines.push(
      `| Total UTF-8 bytes (mean/task) | ${prodAgg.totalUtf8Bytes.toLocaleString('en-US')} (${prodAgg.meanUtf8Bytes.toLocaleString('en-US')}) | ${hybAgg.totalUtf8Bytes.toLocaleString('en-US')} (${hybAgg.meanUtf8Bytes.toLocaleString('en-US')}) | ${fmtDelta(hybAgg.totalUtf8Bytes, prodAgg.totalUtf8Bytes)} |`,
    );
    lines.push(
      `| Payload \`o200k_base\` tokens (mean/task) *(payload-only)* | ${prodAgg.totalO200kTokens.toLocaleString('en-US')} (${prodAgg.meanO200kTokens.toLocaleString('en-US')}) | ${hybAgg.totalO200kTokens.toLocaleString('en-US')} (${hybAgg.meanO200kTokens.toLocaleString('en-US')}) | ${fmtDelta(hybAgg.totalO200kTokens, prodAgg.totalO200kTokens)} |`,
    );
    lines.push(
      `| Payload \`cl100k_base\` tokens (mean/task) *(payload-only)* | ${prodAgg.totalCl100kTokens.toLocaleString('en-US')} (${prodAgg.meanCl100kTokens.toLocaleString('en-US')}) | ${hybAgg.totalCl100kTokens.toLocaleString('en-US')} (${hybAgg.meanCl100kTokens.toLocaleString('en-US')}) | ${fmtDelta(hybAgg.totalCl100kTokens, prodAgg.totalCl100kTokens)} |`,
    );
    lines.push(
      `| Mean source text share of payload | ${prodAgg.meanSourceSharePercent}% | ${hybAgg.meanSourceSharePercent}% | ${fmtDelta(hybAgg.meanSourceSharePercent, prodAgg.meanSourceSharePercent, ' pp')} |`,
    );
    lines.push(
      `| Analyzable requirements (\`Complete / Partial / Missing\` of ${prodAgg.analyzableRequirementsTotal}; +${prodAgg.outsideScopeRequirementsTotal} outside-scope) | \`${prodAgg.analyzableRequirementsComplete} / ${prodAgg.analyzableRequirementsPartial} / ${prodAgg.analyzableRequirementsMissing}\` | \`${hybAgg.analyzableRequirementsComplete} / ${hybAgg.analyzableRequirementsPartial} / ${hybAgg.analyzableRequirementsMissing}\` | ${fmtDelta(hybAgg.analyzableRequirementsComplete, prodAgg.analyzableRequirementsComplete)} complete |`,
    );
    lines.push(
      `| Analyzable required code fragments | \`${prodAgg.matchedAnalyzableFragments}/${prodAgg.totalAnalyzableFragments}\` (${round2((prodAgg.fragmentCoverageRate ?? 0) * 100)}%) | \`${hybAgg.matchedAnalyzableFragments}/${hybAgg.totalAnalyzableFragments}\` (${round2((hybAgg.fragmentCoverageRate ?? 0) * 100)}%) | ${fmtDelta(hybAgg.matchedAnalyzableFragments, prodAgg.matchedAnalyzableFragments)} frags |`,
    );
    lines.push(
      `| Graph IR relevant units (micro snapshot recall) | \`${prodAgg.relevantUnitsRetrieved}/${prodAgg.snapshotPresentRelevantUnits}\` (${round2((prodAgg.microSnapshotRecall ?? 0) * 100)}%) | \`${hybAgg.relevantUnitsRetrieved}/${hybAgg.snapshotPresentRelevantUnits}\` (${round2((hybAgg.microSnapshotRecall ?? 0) * 100)}%) | ${fmtDelta(hybAgg.relevantUnitsRetrieved, prodAgg.relevantUnitsRetrieved)} units |`,
    );
    lines.push(
      `| Relevant OpenAPI operations retained | \`${prodAgg.relevantOperationsRetained}/${prodAgg.relevantOperationsExpected}\` | \`${hybAgg.relevantOperationsRetained}/${hybAgg.relevantOperationsExpected}\` | ${fmtDelta(hybAgg.relevantOperationsRetained, prodAgg.relevantOperationsRetained)} |`,
    );
    lines.push(
      `| Relevant diagnostics retained (total returned) | \`${prodAgg.relevantDiagnosticsRetained}/${prodAgg.relevantDiagnosticsExpected}\` (${prodAgg.totalDiagnosticsReturned} total) | \`${hybAgg.relevantDiagnosticsRetained}/${hybAgg.relevantDiagnosticsExpected}\` (${hybAgg.totalDiagnosticsReturned} total) | ${fmtDelta(hybAgg.relevantDiagnosticsRetained, prodAgg.relevantDiagnosticsRetained)} rel / ${fmtDelta(hybAgg.totalDiagnosticsReturned, prodAgg.totalDiagnosticsReturned)} total |`,
    );
    lines.push(
      `| Task-relevant \`analysisOmissions\` retained (total returned) | \`${prodAgg.taskRelevantAnalysisOmissionsRetained}/${prodAgg.taskRelevantAnalysisOmissionsExpected}\` (${prodAgg.totalAnalysisOmissionsReturned} total) | \`${hybAgg.taskRelevantAnalysisOmissionsRetained}/${hybAgg.taskRelevantAnalysisOmissionsExpected}\` (${hybAgg.totalAnalysisOmissionsReturned} total) | ${fmtDelta(hybAgg.taskRelevantAnalysisOmissionsRetained, prodAgg.taskRelevantAnalysisOmissionsRetained)} |`,
    );
    lines.push(
      `| Snippets / chunks retained (unique source lines) | ${prodAgg.totalSnippetsOrChunksRetained} (${prodAgg.totalUniqueSourceLines} lines) | ${hybAgg.totalSnippetsOrChunksRetained} (${hybAgg.totalUniqueSourceLines} lines) | ${fmtDelta(hybAgg.totalSnippetsOrChunksRetained, prodAgg.totalSnippetsOrChunksRetained)} |`,
    );
    lines.push(
      `| Server startup + MCP handshake (ms) *(separate)* | ${prodAgg.serverStartupAndHandshakeMs} ms | ${hybAgg.serverStartupAndHandshakeMs} ms | ${fmtDelta(hybAgg.serverStartupAndHandshakeMs, prodAgg.serverStartupAndHandshakeMs, ' ms')} |`,
    );
    lines.push(
      `| Cold-start warm-up latency (ms) *(graph/index build; separate)* | ${prodAgg.coldStartWarmupMs ?? 'n/a'} ms | ${hybAgg.coldStartWarmupMs ?? 'n/a'} ms | ${prodAgg.coldStartWarmupMs !== null && hybAgg.coldStartWarmupMs !== null ? fmtDelta(hybAgg.coldStartWarmupMs, prodAgg.coldStartWarmupMs, ' ms') : 'n/a'} |`,
    );
    lines.push(
      `| Cached retrieval latency — median of task medians [min..max] (ms) | ${prodAgg.cachedLatencyMedianAcrossTasksMs ?? 'n/a'} [${prodAgg.cachedLatencyMinMs ?? 'n/a'}..${prodAgg.cachedLatencyMaxMs ?? 'n/a'}] | ${hybAgg.cachedLatencyMedianAcrossTasksMs ?? 'n/a'} [${hybAgg.cachedLatencyMinMs ?? 'n/a'}..${hybAgg.cachedLatencyMaxMs ?? 'n/a'}] | ${prodAgg.cachedLatencyMedianAcrossTasksMs !== null && hybAgg.cachedLatencyMedianAcrossTasksMs !== null ? fmtDelta(hybAgg.cachedLatencyMedianAcrossTasksMs, prodAgg.cachedLatencyMedianAcrossTasksMs, ' ms') : 'n/a'} |`,
    );
  }
  lines.push('');

  lines.push('## 5. Cold-Start vs. Cached Session Timing Boundaries');
  lines.push('');
  lines.push(
    '| Mode | Tool Discovery Preserved | Startup + Handshake (ms) | Warm-Up Task | Cold-Start Warm-Up (ms) | Server `cached` / `analysisMs` / `assemblyMs` | Warm-Up Integrity | Stderr Bytes |',
  );
  lines.push('| --- | --- | ---: | --- | ---: | --- | --- | ---: |');
  for (const s of report.sessions) {
    const w = s.warmupColdStart;
    lines.push(
      `| \`${s.modeId}\` | ${s.toolDiscoveryPreserved ? 'YES (19/19)' : 'NO'} | ${s.serverStartupAndHandshakeMs} | \`${w.taskId ?? 'n/a'}\` | ${w.durationMs ?? 'n/a'} | \`${String(w.serverReportedCached)}\` / \`${String(w.serverReportedAnalysisDurationMs)}\` / \`${String(w.serverReportedAssemblyDurationMs)}\` | ${w.integrityValid ? 'PASS' : 'FAIL'} | ${Buffer.byteLength(s.serverStderr, 'utf8')} |`,
    );
  }
  lines.push('');

  lines.push('## 6. Per-Task & Per-Mode Measured Results');
  lines.push('');
  lines.push(
    '| Task | Mode | Chars (UTF-16) | Bytes (UTF-8) | `o200k` | `cl100k` | Src% | Reqs (`C/P/M_an`) | Frags | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Cached Lat ms (reps) | Integrity / Det |',
  );
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of report.results) {
    const modeShort = r.modeId === 'production-compact-snippets' ? 'prod-compact' : 'exp-hybrid';
    const sz = r.size;
    const cov = r.coverage;
    const ops = r.operations;
    const dg = r.diagnostics;
    const om = r.omissions;
    const latStr =
      r.cachedLatency.samplesMs.length > 0
        ? `${r.cachedLatency.medianMs} (${r.cachedLatency.samplesMs.join(', ')})`
        : 'n/a';
    const detStr = `${r.integrity.valid ? 'OK' : 'FAIL'} / ${r.repeatCanonicalIdentical ? 'det' : 'diff'}`;
    lines.push(
      `| \`${r.taskId}\` | \`${modeShort}\` | ${sz?.serializedCharacters ?? 'err'} | ${sz?.utf8Bytes ?? 'err'} | ${sz?.tokenizerCounts.o200kBase ?? 'err'} | ${sz?.tokenizerCounts.cl100kBase ?? 'err'} | ${sz ? `${sz.sourceSharePercent}%` : 'err'} | ${cov ? `\`${cov.completeRequirements}/${cov.partialRequirements}/${cov.missingAnalyzableRequirements}\`` : 'err'} | ${cov ? `\`${cov.matchedAnalyzableFragments}/${cov.totalAnalyzableFragments}\`` : 'err'} | ${ops ? `\`${ops.relevantRetained}/${ops.relevantExpected}\`` : 'err'} | ${dg ? `\`${dg.relevantRetained}/${dg.relevantExpected}\` (${dg.totalReturned})` : 'err'} | ${om ? `\`${om.taskRelevantAnalysisOmissionsRetained}/${om.taskRelevantAnalysisOmissionsExpected}\` (${om.analysisOmissionsReturnedCount})` : 'err'} | ${latStr} | ${detStr} |`,
    );
  }
  lines.push('');

  lines.push('## 7. Budget Omissions, Diagnostics & Per-Requirement Coverage Details');
  lines.push('');
  lines.push(
    '| Task | Mode | Budget Truncated | Omitted Nodes | Omitted Edges | Omitted Ops | Omitted Diags | Omitted AnalysisOmissions | Omitted Snippets/Chunks |',
  );
  lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const r of report.results) {
    const modeShort = r.modeId === 'production-compact-snippets' ? 'prod-compact' : 'exp-hybrid';
    const ob = r.omissions?.omittedByBudget;
    lines.push(
      `| \`${r.taskId}\` | \`${modeShort}\` | ${r.omissions ? String(r.omissions.budgetTruncated) : 'err'} | ${ob?.nodes ?? 'err'} | ${ob?.relationships ?? 'err'} | ${ob?.operations ?? 'err'} | ${ob?.diagnostics ?? 'err'} | ${ob?.analysisOmissions ?? 'err'} | ${ob?.snippetsOrChunks ?? 'err'} |`,
    );
  }
  lines.push('');
  lines.push('### 7.1 Returned Relevant Diagnostics & Analysis Omissions');
  lines.push('');
  lines.push(
    '| Task | Mode | Retained Relevant Diagnostics | Returned Analysis Omissions (`file:line:reason`) |',
  );
  lines.push('| --- | --- | --- | --- |');
  for (const r of report.results) {
    const modeShort = r.modeId === 'production-compact-snippets' ? 'prod-compact' : 'exp-hybrid';
    const relDiags =
      r.diagnostics && r.diagnostics.retainedRelevantUnits.length > 0
        ? r.diagnostics.retainedRelevantUnits.map((u) => `\`${u}\``).join(', ')
        : '—';
    const omDetails =
      r.omissions && r.omissions.analysisOmissionsDetails.length > 0
        ? r.omissions.analysisOmissionsDetails
            .map((o) => `\`${o.file}:${o.line}:${o.reason}\``)
            .join(', ')
        : '—';
    lines.push(`| \`${r.taskId}\` | \`${modeShort}\` | ${relDiags} | ${omDetails} |`);
  }
  lines.push('');
  lines.push('### 7.2 Per-Requirement Evidence Coverage Breakdown');
  lines.push('');
  lines.push('| Task | Requirement | Scope | Prod (`status`, frags) | Hybrid (`status`, frags) |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const taskId of report.protocol.frozenTaskIds) {
    const prodRes = report.results.find(
      (r) => r.taskId === taskId && r.modeId === 'production-compact-snippets',
    );
    const hybRes = report.results.find(
      (r) => r.taskId === taskId && r.modeId === 'experimental-hybrid-compact',
    );
    const reqs = prodRes?.coverage?.requirementDetails ?? hybRes?.coverage?.requirementDetails ?? [];
    for (const req of reqs) {
      const pItem = prodRes?.coverage?.requirementDetails.find((i) => i.id === req.id);
      const hItem = hybRes?.coverage?.requirementDetails.find((i) => i.id === req.id);
      const fmtItem = (
        item:
          | { status: string; matchedFragments: number; totalFragments: number }
          | undefined,
      ): string =>
        item
          ? `\`${item.status}\` (${item.matchedFragments}/${item.totalFragments})`
          : 'n/a';
      lines.push(
        `| \`${taskId}\` | \`${req.id}\` | \`${req.scope}\` | ${fmtItem(pItem)} | ${fmtItem(hItem)} |`,
      );
    }
  }
  lines.push('');

  lines.push('## 8. Limitations & Interpretation Boundaries');
  lines.push('');
  for (const limitation of report.limitations) {
    lines.push(`- ${limitation}`);
  }
  lines.push('');

  return `${lines.join('\n')}\n`;
}
