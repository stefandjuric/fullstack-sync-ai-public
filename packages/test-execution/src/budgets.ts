import {
  DEFAULT_EXECUTION_RESOURCE_LIMITS,
  type ExecutionBudgetUsage,
  type ExecutionResourceLimits,
} from './types.js';

export class ExecutionBudgetError extends Error {
  readonly code = 'BUDGET_EXHAUSTED' as const;
  constructor(message: string) {
    super(message);
    this.name = 'ExecutionBudgetError';
  }
}

export class ExecutionBudgetTracker {
  private runnerInvocations = 0;
  private mutationAttempts = 0;
  private stabilityAttempts = 0;
  private readonly startedAt = Date.now();
  private exhausted = false;
  private exhaustedReason?: string;

  constructor(private readonly limits: ExecutionResourceLimits = DEFAULT_EXECUTION_RESOURCE_LIMITS) {}

  getLimits(): ExecutionResourceLimits {
    return this.limits;
  }

  private checkWall(): void {
    const wall = Date.now() - this.startedAt;
    if (wall > this.limits.maxCampaignWallMs) {
      this.exhausted = true;
      this.exhaustedReason = 'maxCampaignWallMs exceeded';
      throw new ExecutionBudgetError(this.exhaustedReason);
    }
  }

  recordRunnerInvocation(): void {
    this.checkWall();
    if (this.runnerInvocations >= this.limits.maxRunnerInvocations) {
      this.exhausted = true;
      this.exhaustedReason = 'maxRunnerInvocations exceeded';
      throw new ExecutionBudgetError(this.exhaustedReason);
    }
    this.runnerInvocations += 1;
  }

  recordMutationAttempt(): void {
    this.checkWall();
    if (this.mutationAttempts >= this.limits.maxMutationAttempts) {
      this.exhausted = true;
      this.exhaustedReason = 'maxMutationAttempts exceeded';
      throw new ExecutionBudgetError(this.exhaustedReason);
    }
    this.mutationAttempts += 1;
  }

  recordStabilityAttempt(): void {
    this.checkWall();
    if (this.stabilityAttempts >= this.limits.maxStabilityRepeats) {
      // per-scenario repeats are capped by caller; campaign uses runner budget
      this.stabilityAttempts += 1;
      return;
    }
    this.stabilityAttempts += 1;
  }

  snapshot(): ExecutionBudgetUsage {
    return {
      runnerInvocations: this.runnerInvocations,
      mutationAttempts: this.mutationAttempts,
      stabilityAttempts: this.stabilityAttempts,
      wallTimeMs: Date.now() - this.startedAt,
      exhausted: this.exhausted,
      exhaustedReason: this.exhaustedReason,
    };
  }
}
