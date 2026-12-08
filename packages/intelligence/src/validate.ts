import { z } from 'zod';
import {
  ANALYSIS_COMPLETENESS,
  FRESHNESS_STATES,
  INTELLIGENCE_SCHEMA_VERSION,
  SARIF_PROVIDER_ID,
  SARIF_PROVIDER_VERSION,
  type SarifImportSnapshot,
} from './types.js';

const sourceSpanSchema = z.object({
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
});

const locationSchema = z.object({
  originalUri: z.string().optional(),
  resolvedPath: z.string().optional(),
  span: sourceSpanSchema.optional(),
  resolution: z.enum(['resolved', 'unresolved', 'rejected']),
  rejectionReason: z.string().optional(),
  artifactIndex: z.number().int().nonnegative().optional(),
});

const correlationSchema = z.object({
  outcome: z.enum(['exact', 'inferred', 'ambiguous', 'unresolved']),
  level: z.enum(['file', 'symbol', 'none']),
  file: z.string().optional(),
  graphNodeIds: z.array(z.string()).optional(),
  symbolNames: z.array(z.string()).optional(),
  reason: z.string(),
});

const findingSchema = z.object({
  id: z.string().min(1),
  occurrenceId: z.string().min(1),
  logicalId: z.string().min(1),
  runId: z.string().min(1),
  toolKey: z.string().min(1),
  ruleId: z.string().min(1),
  ruleIndex: z.number().optional(),
  producerSeverity: z.enum(['error', 'warning', 'note', 'none', 'unknown']),
  normalizedSeverity: z.enum(['error', 'warning', 'note', 'none', 'unknown']),
  resultKind: z.enum([
    'fail',
    'pass',
    'review',
    'open',
    'notApplicable',
    'informational',
    'unknown',
  ]),
  message: z.string(),
  messageRedacted: z.boolean(),
  locations: z.array(locationSchema),
  primaryLocation: locationSchema.optional(),
  fingerprints: z.record(z.string(), z.string()),
  partialFingerprints: z.record(z.string(), z.string()),
  suppressions: z.array(
    z.object({
      status: z.string().optional(),
      kind: z.string().optional(),
      justification: z.string().optional(),
    }),
  ),
  baselineState: z.string().optional(),
  correlations: z.array(correlationSchema),
  evidence: z.array(z.record(z.string(), z.unknown())),
  claimClass: z.literal('imported-tool-claim'),
  isConfirmedDefect: z.literal(false),
  freshness: z.enum(FRESHNESS_STATES),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(INTELLIGENCE_SCHEMA_VERSION),
  providerId: z.literal(SARIF_PROVIDER_ID),
  providerVersion: z.literal(SARIF_PROVIDER_VERSION),
  projectId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  sourceSnapshotContentHash: z.string().optional(),
  inventoryContentHash: z.string().optional(),
  artifactHashes: z.array(
    z.object({
      path: z.string(),
      sha256: z.string().min(32),
      byteLength: z.number().int().nonnegative(),
    }),
  ),
  tools: z.array(
    z.object({
      toolKey: z.string(),
      name: z.string(),
      version: z.string().optional(),
      organization: z.string().optional(),
      informationUri: z.string().optional(),
    }),
  ),
  rules: z.array(
    z.object({
      ruleKey: z.string(),
      toolKey: z.string(),
      ruleId: z.string(),
      name: z.string().optional(),
      shortDescription: z.string().optional(),
      fullDescription: z.string().optional(),
      helpUri: z.string().optional(),
      defaultLevel: z.enum(['error', 'warning', 'note', 'none', 'unknown']).optional(),
    }),
  ),
  runs: z.array(
    z.object({
      runId: z.string(),
      runIndex: z.number().int().nonnegative(),
      toolKey: z.string(),
      invocationComplete: z.boolean().optional(),
      executionSuccessful: z.boolean().optional(),
      resultsPresent: z.boolean(),
      resultCount: z.number().int().nonnegative(),
      unsupportedConstructs: z.array(z.string()),
    }),
  ),
  findings: z.array(findingSchema),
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
  completeness: z.enum(ANALYSIS_COMPLETENESS),
  freshness: z.enum(FRESHNESS_STATES),
  claimClass: z.literal('imported-tool-claim'),
  omittedResultCount: z.number().int().nonnegative(),
  unsupportedConstructs: z.array(z.string()),
  importedAt: z.string(),
  cacheKey: z.string().min(8),
});

export function validateSarifImportSnapshot(value: unknown): SarifImportSnapshot {
  const parsed = snapshotSchema.parse(value);
  return parsed as unknown as SarifImportSnapshot;
}

export function isSarifImportSnapshot(value: unknown): value is SarifImportSnapshot {
  return snapshotSchema.safeParse(value).success;
}
