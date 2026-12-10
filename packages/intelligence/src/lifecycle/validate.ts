import {
  ARTIFACT_AVAILABILITY,
  FRESHNESS_STATES,
  LIFECYCLE_STAGES,
  PROVIDER_KINDS,
  PROVIDER_READINESS_FLAGS,
} from '../types.js';
import {
  ARTIFACT_CANDIDATE_KINDS,
  CANDIDATE_ORIGINS,
  CONFIGURATION_STATUSES,
  DETECTION_CONFIDENCES,
  IMPLEMENTATION_STATUSES,
  LIFECYCLE_ARTIFACT_ID,
  LIFECYCLE_ARTIFACT_VERSION,
  LIFECYCLE_PLAN_ACTIONS,
  LIFECYCLE_PROVIDER_IDS,
  LIFECYCLE_SCHEMA_VERSION,
  PROVIDER_LIFECYCLE_STATES,
  STAGE_SIGNAL_STATUSES,
  type ProviderLifecycleStatus,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

export function isProviderLifecycleStatus(value: unknown): value is ProviderLifecycleStatus {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== LIFECYCLE_SCHEMA_VERSION) return false;
  if (value.artifactId !== LIFECYCLE_ARTIFACT_ID) return false;
  if (value.artifactVersion !== LIFECYCLE_ARTIFACT_VERSION) return false;
  if (typeof value.projectId !== 'string') return false;
  if (typeof value.discoveredAt !== 'string') return false;
  if (typeof value.cacheKey !== 'string') return false;
  if (value.analysisCompleted !== false) return false;
  if (!Array.isArray(value.providers)) return false;
  if (!Array.isArray(value.candidates)) return false;
  if (!isRecord(value.correlation)) return false;
  if (!isRecord(value.plan)) return false;
  if (!isRecord(value.discovery)) return false;
  if (!Array.isArray(value.diagnostics)) return false;

  for (const provider of value.providers) {
    if (!isRecord(provider)) return false;
    if (!LIFECYCLE_PROVIDER_IDS.includes(provider.providerId as never)) return false;
    if (!IMPLEMENTATION_STATUSES.includes(provider.implementationStatus as never)) return false;
    if (!CONFIGURATION_STATUSES.includes(provider.configurationStatus as never)) return false;
    if (!PROVIDER_LIFECYCLE_STATES.includes(provider.lifecycleState as never)) return false;
    if (!PROVIDER_KINDS.includes(provider.kind as never)) return false;
    if (!ARTIFACT_AVAILABILITY.includes(provider.snapshotAvailability as never)) return false;
    if (!FRESHNESS_STATES.includes(provider.snapshotFreshness as never)) return false;
    if (!isStringArray(provider.candidateIds)) return false;
    if (!isStringArray(provider.knownLimitations)) return false;
    if (!Array.isArray(provider.readinessFlags)) return false;
    for (const flag of provider.readinessFlags) {
      if (!PROVIDER_READINESS_FLAGS.includes(flag as never)) return false;
    }
    if (!isRecord(provider.stageSignals)) return false;
    for (const [stage, status] of Object.entries(provider.stageSignals)) {
      if (!LIFECYCLE_STAGES.includes(stage as never)) return false;
      if (!STAGE_SIGNAL_STATUSES.includes(status as never)) return false;
    }
  }

  for (const cand of value.candidates) {
    if (!isRecord(cand)) return false;
    if (!LIFECYCLE_PROVIDER_IDS.includes(cand.providerId as never)) return false;
    if (!ARTIFACT_CANDIDATE_KINDS.includes(cand.kind as never)) return false;
    if (!CANDIDATE_ORIGINS.includes(cand.origin as never)) return false;
    if (!DETECTION_CONFIDENCES.includes(cand.detectionConfidence as never)) return false;
    if (cand.validated !== false) return false;
    if (typeof cand.relativePath !== 'string') return false;
    if (cand.relativePath.startsWith('/') || cand.relativePath.includes('\\')) return false;
  }

  if (value.plan.executed !== false) return false;
  if (!Array.isArray(value.plan.items)) return false;
  for (const planItem of value.plan.items) {
    if (!isRecord(planItem)) return false;
    if (!LIFECYCLE_PLAN_ACTIONS.includes(planItem.action as never)) return false;
  }

  if (!ARTIFACT_AVAILABILITY.includes(value.correlation.availability as never)) return false;
  if (!FRESHNESS_STATES.includes(value.correlation.freshness as never)) return false;
  if (typeof value.correlation.recomputationRequired !== 'boolean') return false;

  return true;
}

export function validateProviderLifecycleStatus(
  value: unknown,
): ProviderLifecycleStatus {
  if (!isProviderLifecycleStatus(value)) {
    throw new Error('Invalid ProviderLifecycleStatus');
  }
  return value;
}
