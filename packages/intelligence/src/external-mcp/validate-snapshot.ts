import { z } from 'zod';
import type { SapCapDocsImportSnapshot } from './types.js';
import {
  EXTERNAL_MCP_SCHEMA_VERSION,
  EXTERNAL_CLAIM_CLASS,
  SAP_CAP_DOCS_ARTIFACT_ID,
  SAP_CAP_DOCS_PROVIDER_ID,
  SAP_CAP_DOCS_PROVIDER_VERSION,
} from './types.js';

const projectionSchema = z
  .object({
    id: z.string().min(1),
    claimClass: z.literal(EXTERNAL_CLAIM_CLASS),
    providerId: z.string().min(1),
    providerVersion: z.string().min(1),
    externalToolName: z.literal('search_docs'),
    externalEvidenceId: z.string().min(1),
    projectId: z.string().min(1),
    queryId: z.string().optional(),
    queryText: z.string().optional(),
    sourceReference: z.string().optional(),
    headingPath: z.string().optional(),
    artifactFingerprint: z.string().min(1),
    acquisitionTimestamp: z.string().min(1),
    analysisTimestamp: z.string().optional(),
    freshness: z.enum(['current', 'stale', 'unknown']),
    trustClassification: z.enum(['untrusted-external', 'reviewed-snapshot', 'rejected']),
    untrustedSourceData: z.literal(true),
    technicalReferenceOnly: z.literal(true),
    notARequirement: z.literal(true),
    redactedExcerpt: z.string().optional(),
    correlation: z.enum(['exact', 'inferred', 'ambiguous', 'unresolved']),
    diagnostics: z.array(z.string()),
    serializedChars: z.number().int().nonnegative(),
  })
  .strict();

const querySchema = z
  .object({
    queryId: z.string().min(1),
    query: z.string().min(1),
    maxResults: z.number().int().positive(),
    latencyMs: z.number().nonnegative(),
    chunks: z.array(
      z
        .object({
          id: z.string().min(1),
          title: z.string().min(1),
          sourceUrl: z.string().optional(),
          excerpt: z.string().min(1),
          headingPath: z.string().optional(),
        })
        .strict(),
    ),
    diagnostics: z.array(z.string()),
  })
  .strict();

export const sapCapDocsImportSnapshotSchema = z
  .object({
    schemaVersion: z.literal(EXTERNAL_MCP_SCHEMA_VERSION),
    artifactId: z.literal(SAP_CAP_DOCS_ARTIFACT_ID),
    providerId: z.literal(SAP_CAP_DOCS_PROVIDER_ID),
    providerVersion: z.literal(SAP_CAP_DOCS_PROVIDER_VERSION),
    projectId: z.string().min(1),
    cacheKey: z.string().min(1),
    acquisitionTimestamp: z.string().min(1),
    freshness: z.enum(['current', 'stale', 'unknown']),
    claimClass: z.literal(EXTERNAL_CLAIM_CLASS),
    untrustedSourceData: z.literal(true),
    technicalReferenceOnly: z.literal(true),
    notARequirement: z.literal(true),
    serverName: z.string().min(1),
    serverVersion: z.string().min(1),
    providerPackage: z.string().min(1),
    onnxOverride: z.string().optional(),
    queries: z.array(querySchema),
    projections: z.array(projectionSchema),
    diagnostics: z.array(z.string()),
  })
  .strict();

export function isSapCapDocsImportSnapshot(
  value: unknown,
): value is SapCapDocsImportSnapshot {
  return sapCapDocsImportSnapshotSchema.safeParse(value).success;
}

export function validateSapCapDocsImportSnapshot(
  value: unknown,
): SapCapDocsImportSnapshot {
  return sapCapDocsImportSnapshotSchema.parse(value);
}
