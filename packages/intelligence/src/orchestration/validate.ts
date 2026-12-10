import {
  GENERATION_CONSISTENCY,
  ORCHESTRATION_ARTIFACT_ID,
  ORCHESTRATION_SCHEMA_VERSION,
  REFRESH_ACTIONS,
  REFRESH_EXECUTION_STATUSES,
  type IncrementalRefreshResult,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isIncrementalRefreshResult(value: unknown): value is IncrementalRefreshResult {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== ORCHESTRATION_SCHEMA_VERSION) return false;
  if (value.artifactId !== ORCHESTRATION_ARTIFACT_ID) return false;
  if (typeof value.projectId !== 'string') return false;
  if (typeof value.sourceSnapshotId !== 'string') return false;
  if (typeof value.dryRun !== 'boolean') return false;
  if (value.analysisCompleted !== false) return false;
  if (value.analyzerIncrementalClaim !== false) return false;
  if (!Array.isArray(value.actions)) return false;
  if (!isRecord(value.invocations)) return false;
  if (!GENERATION_CONSISTENCY.includes(value.generationConsistency as never)) return false;
  if (!isRecord(value.plan) || value.plan.executed !== false) return false;
  return true;
}

export function validateIncrementalRefreshResult(result: IncrementalRefreshResult): void {
  if (!isIncrementalRefreshResult(result)) {
    throw new Error('Invalid IncrementalRefreshResult');
  }
  if (result.plan.executed !== false) {
    throw new Error('Lifecycle plan must remain executed:false');
  }
  for (const action of result.actions) {
    if (!REFRESH_ACTIONS.includes(action.action)) {
      throw new Error(`Unknown refresh action: ${action.action}`);
    }
    if (!REFRESH_EXECUTION_STATUSES.includes(action.status)) {
      throw new Error(`Unknown refresh status: ${action.status}`);
    }
  }
}
