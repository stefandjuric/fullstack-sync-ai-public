import { z } from 'zod';
import {
  CAP_HANDLER_EVENT_KINDS,
  CAP_HANDLER_RESOLUTIONS,
  CAP_HANDLERS_PROVIDER_ID,
  CAP_HANDLERS_SCHEMA_VERSION,
  CAP_SERVICE_BINDING_AUTHORITIES,
  type CapHandlerSnapshot,
} from './types.js';

const span = z.object({
  startLine: z.number().int().min(1),
  startColumn: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
});

const relativePath = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith('/') && !p.split('/').includes('..') && !/^[A-Za-z]:/.test(p), {
    message: 'path must be project-relative',
  });

const selector = z.object({
  form: z.string(),
  values: z.array(z.string()),
  namespace: z.string().optional(),
  text: z.string().max(200),
  unresolvedReason: z.string().optional(),
});

const binding = z.object({
  id: z.string(),
  service: z.string().optional(),
  serviceCandidates: z.array(z.string()).optional(),
  phase: z.enum(['before', 'on', 'after']),
  event: z.string().optional(),
  eventKind: z.enum(CAP_HANDLER_EVENT_KINDS),
  target: z.string().nullable(),
  operation: z.string().optional(),
  operationCandidates: z.array(z.string()).optional(),
  resolution: z.enum(CAP_HANDLER_RESOLUTIONS),
  reason: z.string(),
  related: z
    .object({
      projectionSource: z.string().optional(),
      projectionResolution: z.enum(['exact', 'inferred', 'ambiguous', 'unresolved']).optional(),
      odataEntitySet: z.string().optional(),
      odataOperation: z.string().optional(),
    })
    .optional(),
});

const registration = z.object({
  id: z.string(),
  file: relativePath,
  scopeId: z.string(),
  phase: z.enum(['before', 'on', 'after']),
  receiverKind: z.string(),
  span,
  event: selector,
  target: selector,
  callback: z.object({
    form: z.string(),
    name: z.string().optional(),
    file: relativePath.optional(),
    span: span.optional(),
    importSpecifier: z.string().optional(),
    unresolvedReason: z.string().optional(),
    requestParameter: z.string().optional(),
    reqDataFields: z.array(z.string()),
    reqMembers: z.array(z.string()),
    entityReferences: z.array(z.string()),
  }),
  conditional: z.boolean(),
  inLoop: z.boolean(),
  nestedFunction: z.boolean(),
  bindings: z.array(binding),
});

const authority = z.enum(CAP_SERVICE_BINDING_AUTHORITIES);
const serviceResolution = z.enum(['exact', 'ambiguous', 'unresolved']);

export const capHandlerSnapshotSchema = z.object({
  schemaVersion: z.literal(CAP_HANDLERS_SCHEMA_VERSION),
  providerId: z.literal(CAP_HANDLERS_PROVIDER_ID),
  providerVersion: z.string(),
  projectId: z.string().min(1),
  sourceSnapshotId: z.string().min(1),
  importedAt: z.string(),
  claimClass: z.literal('static-source-observation'),
  runtimeProven: z.literal(false),
  modelBasis: z.object({
    csnAvailable: z.boolean(),
    csnContentHash: z.string().optional(),
    csnSourceSnapshotId: z.string().optional(),
    odataAvailable: z.boolean(),
    odataDefinitionCount: z.number().int().min(0),
  }),
  fileHashes: z.record(z.string(), z.string()),
  configHash: z.string().optional(),
  services: z.array(
    z.object({
      service: z.string(),
      cdsFile: relativePath.optional(),
      resolution: serviceResolution,
      authority: authority.optional(),
      implFile: relativePath.optional(),
      scopeId: z.string().optional(),
      exportKey: z.string().optional(),
      reason: z.string(),
      superseded: z.array(z.object({ file: relativePath, authority })).optional(),
    }),
  ),
  scopes: z.array(
    z.object({
      id: z.string(),
      file: relativePath,
      kind: z.enum(['service-class', 'impl-function']),
      exportForm: z.string(),
      exportKey: z.string().optional(),
      name: z.string().optional(),
      serviceImplWrapper: z.boolean(),
      span,
      serviceResolution,
      services: z.array(z.string()),
      authority: authority.optional(),
      serviceCandidates: z.array(z.string()).optional(),
      reason: z.string(),
    }),
  ),
  registrations: z.array(registration),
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
  completeness: z.enum(['complete', 'partial', 'failed', 'unsupported']),
  freshness: z.enum(['current', 'stale', 'historical', 'unknown']),
  counts: z.object({
    files: z.number().int().min(0),
    scopes: z.number().int().min(0),
    registrations: z.number().int().min(0),
    bindings: z.number().int().min(0),
    byResolution: z.record(z.string(), z.number().int().min(0)),
  }),
  limits: z.record(z.string(), z.number()),
  cacheKey: z.string(),
});

export function validateCapHandlerSnapshot(snapshot: unknown): CapHandlerSnapshot {
  return capHandlerSnapshotSchema.parse(snapshot) as unknown as CapHandlerSnapshot;
}

export function isCapHandlerSnapshot(value: unknown): value is CapHandlerSnapshot {
  return capHandlerSnapshotSchema.safeParse(value).success;
}
