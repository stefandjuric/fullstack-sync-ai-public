import { z } from 'zod';
import { ANALYSIS_COMPLETENESS, CORRELATION_OUTCOMES, FRESHNESS_STATES } from '../types.js';
import type { CorrelationSnapshot } from './types.js';
import {
  CORRELATION_MATCH_MECHANISMS,
  CORRELATION_PROVIDER_ID,
  CORRELATION_PROVIDER_VERSION,
  CORRELATION_RELATIONSHIP_TYPES,
  CORRELATION_SCHEMA_VERSION,
} from './types.js';
import { ARTIFACT_AVAILABILITY } from '../types.js';

const recordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  relationshipType: z.enum(CORRELATION_RELATIONSHIP_TYPES),
  resolution: z.enum(CORRELATION_OUTCOMES),
  matchMechanism: z.enum(CORRELATION_MATCH_MECHANISMS),
  sourceProviderId: z.string().min(1),
  sourceEvidenceId: z.string().min(1),
  targetProviderId: z.string().min(1),
  targetEvidenceId: z.string().min(1),
  supportingEvidenceIds: z.array(z.string()),
  reason: z.string(),
  confidence: z.enum(['high', 'medium', 'low', 'none']),
  claimClass: z.enum(['imported-tool-claim', 'inferred']),
  sourceSnapshotId: z.string().min(1),
  targetSnapshotId: z.string().optional(),
  freshness: z.enum(FRESHNESS_STATES),
  candidateTargetIds: z.array(z.string()).optional(),
  proposal: z
    .object({
      reviewStatus: z.literal('suggested'),
      satisfactionClaim: z.literal('unverified').optional(),
      claimsRequirementSatisfaction: z.literal(false).optional(),
    })
    .optional(),
  evidence: z.array(z.record(z.string(), z.unknown())),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(CORRELATION_SCHEMA_VERSION),
  providerId: z.literal(CORRELATION_PROVIDER_ID),
  providerVersion: z.literal(CORRELATION_PROVIDER_VERSION),
  projectId: z.string().min(1),
  correlatedAt: z.string().min(1),
  engineConfigHash: z.string().min(1),
  cacheKey: z.string().min(1),
  completeness: z.enum(ANALYSIS_COMPLETENESS),
  freshness: z.enum(FRESHNESS_STATES),
  participatingProviders: z.array(
    z.object({
      providerId: z.string(),
      cacheKey: z.string().optional(),
      sourceSnapshotId: z.string().optional(),
      sourceSnapshotContentHash: z.string().optional(),
      freshness: z.enum(FRESHNESS_STATES),
      availability: z.enum(ARTIFACT_AVAILABILITY),
      artifactFingerprints: z.array(z.string()),
    }),
  ),
  correlations: z.array(recordSchema),
  diagnostics: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['info', 'warning', 'error']),
      message: z.string(),
      stage: z.string(),
      runIndex: z.number().optional(),
      detail: z.string().optional(),
    }),
  ),
  statistics: z.object({
    total: z.number().int().nonnegative(),
    exact: z.number().int().nonnegative(),
    inferred: z.number().int().nonnegative(),
    ambiguous: z.number().int().nonnegative(),
    unresolved: z.number().int().nonnegative(),
    byRelationshipType: z.record(z.string(), z.number()),
  }),
  fioriHooks: z.array(z.string()),
  unsupportedCapabilities: z.array(z.string()),
  claimClass: z.literal('imported-tool-claim'),
  evidence: z.array(z.record(z.string(), z.unknown())),
});

export function validateCorrelationSnapshot(snapshot: CorrelationSnapshot): void {
  const parsed = snapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new Error(
      `Invalid correlation snapshot: ${parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    );
  }
}

export function isCorrelationSnapshot(value: unknown): value is CorrelationSnapshot {
  return snapshotSchema.safeParse(value).success;
}
