import { z } from 'zod';
import {
  DEFAULT_EXECUTION_RESOURCE_LIMITS,
  EXECUTION_FRAMEWORKS,
  EXECUTION_MODES,
  MUTATION_OPERATORS,
  NETWORK_POLICIES,
  type TestExecutionAuthorization,
} from './types.js';
import { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';

export class ExecutionAuthorizationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ExecutionAuthorizationError';
    this.code = code;
  }
}

const resourceLimitsSchema = z.object({
  maxConcurrentWorkers: z.number().int().min(1).max(2),
  maxConcurrentMutationWorkspaces: z.number().int().min(1).max(1),
  maxMutationAttempts: z.number().int().min(0).max(12),
  maxStabilityRepeats: z.number().int().min(1).max(3),
  maxRunnerInvocations: z.number().int().min(0).max(30),
  maxRunnerSeconds: z.number().int().min(1).max(120),
  maxCampaignWallMs: z.number().int().min(1).max(20 * 60 * 1000),
  maxOutputBytes: z.number().int().min(1024).max(2_000_000),
});

const authorizationSchema = z.object({
  schemaVersion: z.literal(TEST_EXECUTION_SCHEMA_VERSION),
  authorizationId: z.string().min(1),
  projectId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  proposalId: z.string().min(1).optional(),
  proposalContentHash: z.string().min(1).optional(),
  allowedMode: z.enum(EXECUTION_MODES),
  allowedFrameworks: z.array(z.enum(EXECUTION_FRAMEWORKS)).min(1),
  allowedWorkspaceRoot: z.string().min(1),
  allowedTestSelection: z.array(z.string()),
  allowedMutationOps: z.array(z.enum(MUTATION_OPERATORS)),
  resourceLimits: resourceLimitsSchema,
  networkPolicy: z.enum(NETWORK_POLICIES),
  expiresAt: z.string().min(1),
  explicitCallerApproval: z.literal(true),
  notes: z.array(z.string()).optional(),
});

export function validateExecutionAuthorization(input: unknown): TestExecutionAuthorization {
  const parsed = authorizationSchema.safeParse(input);
  if (!parsed.success) {
    throw new ExecutionAuthorizationError(
      'INVALID_AUTHORIZATION',
      `Authorization contract invalid: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    );
  }
  const auth = parsed.data as TestExecutionAuthorization;
  if (auth.networkPolicy !== 'disabled') {
    throw new ExecutionAuthorizationError(
      'NETWORK_POLICY_REJECTED',
      'Only networkPolicy=disabled is permitted in F10.8',
    );
  }
  const expires = Date.parse(auth.expiresAt);
  if (!Number.isFinite(expires) || expires <= Date.now()) {
    throw new ExecutionAuthorizationError('AUTHORIZATION_EXPIRED', 'Authorization expired or invalid expiresAt');
  }
  if (auth.proposalId && !auth.proposalContentHash) {
    throw new ExecutionAuthorizationError(
      'PROPOSAL_HASH_REQUIRED',
      'proposalContentHash required when proposalId is set',
    );
  }
  return auth;
}

export function assertAuthorizationCoversRequest(input: {
  readonly authorization: TestExecutionAuthorization;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly framework: string;
  readonly mode: string;
  readonly workspaceRoot: string;
  readonly testSelection: readonly string[];
  readonly mutationOperator?: string;
  readonly proposalId?: string;
  readonly proposalContentHash?: string;
}): void {
  const { authorization: auth } = input;
  if (auth.projectId !== input.projectId) {
    throw new ExecutionAuthorizationError('CROSS_PROJECT', 'Authorization projectId mismatch');
  }
  if (auth.sourceSnapshotId !== input.sourceSnapshotId) {
    throw new ExecutionAuthorizationError('STALE_SNAPSHOT', 'Authorization sourceSnapshotId mismatch');
  }
  if (auth.allowedMode !== input.mode) {
    throw new ExecutionAuthorizationError('MODE_MISMATCH', 'Execution mode not authorized');
  }
  if (!auth.allowedFrameworks.includes(input.framework as never)) {
    throw new ExecutionAuthorizationError('FRAMEWORK_NOT_AUTHORIZED', `Framework not authorized: ${input.framework}`);
  }
  if (pathNormalize(auth.allowedWorkspaceRoot) !== pathNormalize(input.workspaceRoot)) {
    throw new ExecutionAuthorizationError('WORKSPACE_MISMATCH', 'Workspace root not authorized');
  }
  for (const sel of input.testSelection) {
    if (auth.allowedTestSelection.length > 0 && !auth.allowedTestSelection.includes(sel)) {
      throw new ExecutionAuthorizationError('SELECTION_NOT_AUTHORIZED', `Test selection not authorized: ${sel}`);
    }
  }
  if (input.mutationOperator && !auth.allowedMutationOps.includes(input.mutationOperator as never)) {
    throw new ExecutionAuthorizationError(
      'MUTATION_NOT_AUTHORIZED',
      `Mutation operator not authorized: ${input.mutationOperator}`,
    );
  }
  if (input.proposalId) {
    if (auth.proposalId !== input.proposalId) {
      throw new ExecutionAuthorizationError('PROPOSAL_MISMATCH', 'Proposal id not authorized');
    }
    if (auth.proposalContentHash !== input.proposalContentHash) {
      throw new ExecutionAuthorizationError('STALE_PROPOSAL', 'Proposal content hash mismatch');
    }
  }
}

export function createAuthorization(partial: {
  readonly authorizationId: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly allowedMode: TestExecutionAuthorization['allowedMode'];
  readonly allowedFrameworks: TestExecutionAuthorization['allowedFrameworks'];
  readonly allowedWorkspaceRoot: string;
  readonly allowedTestSelection?: readonly string[];
  readonly allowedMutationOps?: TestExecutionAuthorization['allowedMutationOps'];
  readonly proposalId?: string;
  readonly proposalContentHash?: string;
  readonly expiresInMs?: number;
  readonly resourceLimits?: Partial<TestExecutionAuthorization['resourceLimits']>;
  readonly notes?: readonly string[];
}): TestExecutionAuthorization {
  const expiresAt = new Date(Date.now() + (partial.expiresInMs ?? 60 * 60 * 1000)).toISOString();
  return validateExecutionAuthorization({
    schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
    authorizationId: partial.authorizationId,
    projectId: partial.projectId,
    sourceSnapshotId: partial.sourceSnapshotId,
    proposalId: partial.proposalId,
    proposalContentHash: partial.proposalContentHash,
    allowedMode: partial.allowedMode,
    allowedFrameworks: [...partial.allowedFrameworks],
    allowedWorkspaceRoot: partial.allowedWorkspaceRoot,
    allowedTestSelection: [...(partial.allowedTestSelection ?? [])],
    allowedMutationOps: [...(partial.allowedMutationOps ?? [])],
    resourceLimits: { ...DEFAULT_EXECUTION_RESOURCE_LIMITS, ...partial.resourceLimits },
    networkPolicy: 'disabled',
    expiresAt,
    explicitCallerApproval: true,
    notes: partial.notes ? [...partial.notes] : undefined,
  });
}

function pathNormalize(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** Generation-ready / proposal / MCP alone never authorize execution. */
export function isImplicitAuthorizationAttempt(signals: {
  readonly generationReady?: boolean;
  readonly hasProposal?: boolean;
  readonly mcpRequest?: boolean;
  readonly sourceComment?: boolean;
  readonly explicitAuthorizationPresent: boolean;
}): boolean {
  if (signals.explicitAuthorizationPresent) return false;
  return Boolean(
    signals.generationReady || signals.hasProposal || signals.mcpRequest || signals.sourceComment,
  );
}
