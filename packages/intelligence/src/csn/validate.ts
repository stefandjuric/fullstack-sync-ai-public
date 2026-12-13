import { z } from 'zod';
import {
  ANALYSIS_COMPLETENESS,
  FRESHNESS_STATES,
  LOCATION_CONFIDENCE,
  LOCATION_FRESHNESS,
  LOCATION_ORIGINS,
  SPAN_COMPLETENESS,
} from '../types.js';
import type { CsnImportSnapshot } from './types.js';
import {
  CSN_DEFINITION_KINDS,
  CSN_ELEMENT_ORIGIN_KINDS,
  CSN_LINEAGE_KINDS,
  CSN_LINEAGE_RESOLUTIONS,
  CSN_PROVIDER_ID,
  CSN_PROVIDER_VERSION,
  CSN_RELATIONSHIP_TYPES,
  CSN_SCHEMA_VERSION,
} from './types.js';

const sourceSpanSchema = z.object({
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
});

const locationCandidateSchema = z.object({
  file: z.string().min(1),
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive().optional(),
  endColumn: z.number().int().positive().optional(),
  spanCompleteness: z.enum(SPAN_COMPLETENESS).optional(),
  kind: z.string().optional(),
  qualifiedName: z.string().optional(),
  localName: z.string().optional(),
  owningScope: z.string().optional(),
  reason: z.string().min(1),
});

const locationSchema = z.object({
  originalUri: z.string().optional(),
  resolvedPath: z.string().optional(),
  span: sourceSpanSchema.optional(),
  resolution: z.enum(['resolved', 'unresolved', 'rejected']),
  rejectionReason: z.string().optional(),
  artifactIndex: z.number().int().nonnegative().optional(),
  startLine: z.number().int().positive().optional(),
  startColumn: z.number().int().positive().optional(),
  spanCompleteness: z.enum(SPAN_COMPLETENESS).optional(),
  nameTokenSpan: sourceSpanSchema.optional(),
  locationOrigin: z.enum(LOCATION_ORIGINS).optional(),
  sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  locationFreshness: z.enum(LOCATION_FRESHNESS).optional(),
  confidence: z.enum(LOCATION_CONFIDENCE).optional(),
  candidates: z.array(locationCandidateSchema).optional(),
});

const annotationSchema = z.object({
  key: z.string().min(1),
  valueKind: z.enum(['scalar', 'object', 'array', 'redacted', 'omitted-oversized']),
  value: z.unknown(),
});

const elementSchema: z.ZodTypeAny = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    id: z.string().min(1),
    declaredType: z.string().optional(),
    key: z.boolean().optional(),
    notNull: z.boolean().optional(),
    length: z.number().optional(),
    precision: z.number().optional(),
    scale: z.number().optional(),
    defaultValue: z.unknown().optional(),
    associationTarget: z.string().optional(),
    compositionTarget: z.string().optional(),
    cardinality: z
      .object({
        min: z.number().optional(),
        max: z.union([z.number(), z.literal('*')]).optional(),
      })
      .optional(),
    structuredElements: z.array(elementSchema).optional(),
    annotations: z.array(annotationSchema),
    location: locationSchema.optional(),
  }),
);

const operationSchema = z.object({
  name: z.string().min(1),
  id: z.string().min(1),
  kind: z.enum(['action', 'function']),
  bound: z.boolean(),
  parentQualifiedName: z.string().min(1),
  parameters: z.array(
    z.object({
      name: z.string().min(1),
      declaredType: z.string().optional(),
      notNull: z.boolean().optional(),
    }),
  ),
  returnsType: z.string().optional(),
  annotations: z.array(annotationSchema),
  location: locationSchema.optional(),
});

const projectionColumnSchema = z.object({
  name: z.string().min(1),
  sourceName: z.string().optional(),
  sourcePath: z.string().optional(),
  wildcard: z.boolean().optional(),
  excluded: z.boolean().optional(),
});

const elementOriginSchema = z.object({
  elementName: z.string().min(1),
  ownerQualifiedName: z.string().min(1),
  originKind: z.enum(CSN_ELEMENT_ORIGIN_KINDS),
  originQualifiedName: z.string().optional(),
  originElementName: z.string().optional(),
  resolution: z.enum(CSN_LINEAGE_RESOLUTIONS),
  confidence: z.enum(['high', 'medium', 'low']),
  reason: z.string().min(1),
  evidenceIds: z.array(z.string()),
  candidates: z.array(z.string()).optional(),
});

const definitionSchema = z.object({
  id: z.string().min(1),
  qualifiedName: z.string().min(1),
  kind: z.enum(CSN_DEFINITION_KINDS),
  localName: z.string().min(1),
  namespace: z.string().optional(),
  elements: z.array(elementSchema),
  operations: z.array(operationSchema),
  projectionSource: z.string().optional(),
  projectionColumns: z.array(projectionColumnSchema).optional(),
  includes: z.array(z.string()).optional(),
  typeRef: z.string().optional(),
  extendTarget: z.string().optional(),
  serviceExposedEntities: z.array(z.string()),
  annotations: z.array(annotationSchema),
  location: locationSchema.optional(),
  rawKind: z.string().optional(),
  elementOrigins: z.array(elementOriginSchema).optional(),
});

const relationshipSchema = z.object({
  id: z.string().min(1),
  type: z.enum(CSN_RELATIONSHIP_TYPES),
  from: z.string().min(1),
  to: z.string().min(1),
  elementName: z.string().optional(),
  cardinality: z
    .object({
      min: z.number().optional(),
      max: z.union([z.number(), z.literal('*')]).optional(),
    })
    .optional(),
  onCondition: z.string().optional(),
  targetResolved: z.boolean(),
});

const lineageEdgeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(CSN_LINEAGE_KINDS),
  from: z.string().min(1),
  to: z.string().min(1),
  elementName: z.string().optional(),
  resolution: z.enum(CSN_LINEAGE_RESOLUTIONS),
  confidence: z.enum(['high', 'medium', 'low']),
  freshness: z.enum(['current', 'stale', 'unknown']),
  claimClass: z.enum(['imported-tool-claim', 'inferred']),
  reason: z.string().min(1),
  evidenceIds: z.array(z.string()),
  candidates: z.array(z.string()).optional(),
  note: z.string().optional(),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(CSN_SCHEMA_VERSION),
  providerId: z.literal(CSN_PROVIDER_ID),
  providerVersion: z.literal(CSN_PROVIDER_VERSION),
  projectId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  sourceSnapshotContentHash: z.string().optional(),
  inventoryContentHash: z.string().optional(),
  artifactHashes: z.array(
    z.object({
      path: z.string(),
      sha256: z.string().min(1),
      byteLength: z.number().int().nonnegative(),
    }),
  ),
  modelIdentity: z.object({
    namespaces: z.array(z.string()),
    definitionCount: z.number().int().nonnegative(),
    contentHash: z.string().min(1),
  }),
  definitions: z.array(definitionSchema),
  relationships: z.array(relationshipSchema),
  lineage: z.array(lineageEdgeSchema).optional(),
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
  unsupported: z.array(
    z.object({
      qualifiedName: z.string(),
      reason: z.string(),
    }),
  ),
  annotationOmissionCount: z.number().int().nonnegative(),
  correlationHooks: z.object({
    odataEntitySetKeys: z.array(z.string()),
    openApiOperationHints: z.array(z.string()),
    fioriAnnotationTargets: z.array(z.string()),
    handlerQualifiedNames: z.array(z.string()),
    note: z.string(),
  }),
  importedAt: z.string().min(1),
  cacheKey: z.string().min(1),
  evidence: z.array(z.record(z.string(), z.unknown())),
});

export function validateCsnImportSnapshot(snapshot: CsnImportSnapshot): void {
  const parsed = snapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new Error(
      `Invalid CSN import snapshot: ${parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    );
  }
}

export function isCsnImportSnapshot(value: unknown): value is CsnImportSnapshot {
  return snapshotSchema.safeParse(value).success;
}
