import fs from 'node:fs';
import type { EvidenceReference } from '@fssync/docs';
import { cacheKey, configHash, sha256OfFileBytes } from '../identity.js';
import { mergeImportLimits } from '../limits.js';
import { resolveContainedPath } from '../path-safety.js';
import type {
  AnalysisCompleteness,
  FreshnessState,
  ProviderDiagnostic,
  ResolvedSourceLocation,
} from '../types.js';
import { INTELLIGENCE_SCHEMA_VERSION } from '../types.js';
import { defaultAnnotationAllowlist } from './annotations.js';
import { buildCdsSourceIndex } from './cds-source-index.js';
import {
  contributionsFromCdsIndex,
  resolveCsnLineage,
} from './lineage.js';
import { asRecord, normalizeCsnDefinitions } from './normalize.js';
import { enrichCsnSnapshotLocations } from './source-location.js';
import type {
  CsnImportLimits,
  CsnImportRequest,
  CsnImportSnapshot,
} from './types.js';
import {
  CSN_PROVIDER_ID,
  CSN_PROVIDER_VERSION,
  CSN_SCHEMA_VERSION,
} from './types.js';

function mergeCsnLimits(overrides?: Partial<CsnImportLimits>): CsnImportLimits {
  const base = mergeImportLimits(overrides);
  return {
    ...base,
    maxDefinitions: overrides?.maxDefinitions ?? 5_000,
    maxElementsPerDefinition: overrides?.maxElementsPerDefinition ?? 512,
    maxRelationships: overrides?.maxRelationships ?? 20_000,
    maxAnnotationValueBytes: overrides?.maxAnnotationValueBytes ?? 4_096,
    maxAnnotationDepth: overrides?.maxAnnotationDepth ?? 8,
  };
}

function jsonDepth(value: unknown, depth = 0, max = 64): number {
  if (depth > max) return depth;
  if (!value || typeof value !== 'object') return depth;
  let deepest = depth;
  const entries = Array.isArray(value) ? value : Object.values(value as object);
  for (const child of entries) {
    deepest = Math.max(deepest, jsonDepth(child, depth + 1, max));
    if (deepest > max) return deepest;
  }
  return deepest;
}

function hasUnsafeKeys(value: unknown, depth = 0): string | null {
  if (depth > 64 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const child of value) {
      const hit = hasUnsafeKeys(child, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const key of Object.keys(value as object)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return key;
    }
    const hit = hasUnsafeKeys((value as Record<string, unknown>)[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function failedSnapshot(
  request: CsnImportRequest,
  diagnostics: ProviderDiagnostic[],
  extras?: {
    readonly artifactHash?: string;
    readonly byteLength?: number;
  },
): CsnImportSnapshot {
  const limits = mergeCsnLimits(request.limits);
  const allowlist = request.annotationAllowlist ?? defaultAnnotationAllowlist();
  const artifactHashes =
    extras?.artifactHash !== undefined
      ? [
          {
            path: request.artifactPath,
            sha256: extras.artifactHash,
            byteLength: extras.byteLength ?? 0,
          },
        ]
      : [];
  const cfg = configHash({
    allowlist: [...allowlist].sort(),
    maxBytes: request.maxBytes ?? limits.maxBytesPerFile,
    schema: CSN_SCHEMA_VERSION,
  });
  return {
    schemaVersion: CSN_SCHEMA_VERSION,
    providerId: CSN_PROVIDER_ID,
    providerVersion: CSN_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    inventoryContentHash: request.inventory?.inventoryContentHash,
    artifactHashes,
    modelIdentity: { namespaces: [], definitionCount: 0, contentHash: 'failed' },
    definitions: [],
    relationships: [],
    diagnostics,
    completeness: 'failed',
    freshness: 'unknown',
    claimClass: 'imported-tool-claim',
    unsupported: [],
    annotationOmissionCount: 0,
    correlationHooks: {
      odataEntitySetKeys: [],
      openApiOperationHints: [],
      fioriAnnotationTargets: [],
      handlerQualifiedNames: [],
      note: 'Import failed; correlation hooks empty.',
    },
    importedAt: request.nowIso ?? new Date().toISOString(),
    cacheKey: cacheKey({
      providerVersion: CSN_PROVIDER_VERSION,
      schemaVersion: CSN_SCHEMA_VERSION,
      configHash: cfg,
      artifactHashes: artifactHashes.map((a) => a.sha256),
      sourceSnapshotHash: request.sourceSnapshotContentHash,
    }),
    evidence: [],
  };
}

function computeFreshness(request: CsnImportRequest): FreshnessState {
  if (!request.sourceSnapshotContentHash) return 'unknown';
  const inventoryHash = request.inventory?.inventoryContentHash;
  if (!inventoryHash) return 'unknown';
  return inventoryHash === request.sourceSnapshotContentHash ? 'current' : 'stale';
}

/**
 * Passive CSN JSON importer (compiler-produced artifact only).
 * Does not invoke cds, fetch remotes, or mutate the dependency graph.
 */
export function importCsnArtifact(request: CsnImportRequest): CsnImportSnapshot {
  const limits = mergeCsnLimits(request.limits);
  const maxBytes = request.maxBytes ?? limits.maxBytesPerFile;
  const allowlist = [...(request.annotationAllowlist ?? defaultAnnotationAllowlist())].sort();
  const diagnostics: ProviderDiagnostic[] = [];

  const contained = resolveContainedPath(request.projectRoot, request.artifactPath);
  if (!contained) {
    return failedSnapshot(request, [
      {
        code: 'csn-path-rejected',
        severity: 'error',
        message: `Artifact path rejected or missing: ${request.artifactPath}`,
        stage: 'validate',
      },
    ]);
  }

  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(contained.absolute);
  } catch (error) {
    return failedSnapshot(request, [
      {
        code: 'csn-read-failed',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
        stage: 'collect',
      },
    ]);
  }

  if (bytes.byteLength > maxBytes) {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-oversized',
          severity: 'error',
          message: `Artifact exceeds maxBytes (${bytes.byteLength} > ${maxBytes})`,
          stage: 'validate',
        },
      ],
      { artifactHash: sha256OfFileBytes(bytes), byteLength: bytes.byteLength },
    );
  }

  const artifactHash = sha256OfFileBytes(bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-invalid-json',
          severity: 'error',
          message: 'Artifact is not valid JSON',
          stage: 'validate',
        },
      ],
      { artifactHash, byteLength: bytes.byteLength },
    );
  }

  const unsafe = hasUnsafeKeys(parsed);
  if (unsafe) {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-unsafe-key',
          severity: 'error',
          message: `Unsafe object key rejected: ${unsafe}`,
          stage: 'validate',
        },
      ],
      { artifactHash, byteLength: bytes.byteLength },
    );
  }

  if (jsonDepth(parsed) > limits.maxJsonDepth) {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-json-too-deep',
          severity: 'error',
          message: `JSON depth exceeds maxJsonDepth ${limits.maxJsonDepth}`,
          stage: 'validate',
        },
      ],
      { artifactHash, byteLength: bytes.byteLength },
    );
  }

  const root = asRecord(parsed);
  if (!root) {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-root-not-object',
          severity: 'error',
          message: 'CSN root must be a JSON object',
          stage: 'validate',
        },
      ],
      { artifactHash, byteLength: bytes.byteLength },
    );
  }

  const definitionsMap = asRecord(root.definitions);
  if (!definitionsMap) {
    return failedSnapshot(
      request,
      [
        {
          code: 'csn-missing-definitions',
          severity: 'error',
          message: 'CSN document missing definitions object',
          stage: 'validate',
        },
      ],
      { artifactHash, byteLength: bytes.byteLength },
    );
  }

  const resolveLocation = (file: string): ResolvedSourceLocation | undefined => {
    const resolved = resolveContainedPath(request.projectRoot, file, { allowMissing: true });
    if (!resolved) {
      return {
        originalUri: file,
        resolution: 'rejected',
        rejectionReason: 'path-escape-or-invalid',
      };
    }
    const inventoryFiles = request.inventory?.files;
    const inInventory =
      inventoryFiles === undefined
        ? true
        : inventoryFiles instanceof Set
          ? inventoryFiles.has(resolved.relativePosix)
          : Array.from(inventoryFiles).includes(resolved.relativePosix);
    return {
      originalUri: file,
      resolvedPath: resolved.relativePosix,
      resolution: inInventory ? 'resolved' : 'unresolved',
      rejectionReason: inInventory ? undefined : 'not-in-inventory',
    };
  };

  const normalized = normalizeCsnDefinitions(definitionsMap, {
    limits,
    allowlist,
    resolveLocation,
  });
  diagnostics.push(...normalized.diagnostics);

  const sourceIndex = buildCdsSourceIndex({
    projectRoot: request.projectRoot,
    maxBytesPerFile: maxBytes,
  });
  diagnostics.push(...sourceIndex.diagnostics);

  const enriched = enrichCsnSnapshotLocations(normalized.definitions, {
    projectRoot: request.projectRoot,
    sourceSnapshotId: request.sourceSnapshotId,
    maxBytes,
    sourceIndex,
  });
  diagnostics.push(...enriched.diagnostics);

  const freshness = computeFreshness(request);
  const artifactEvidenceId = `ev:csn:${artifactHash.slice(0, 16)}`;
  const contributions = contributionsFromCdsIndex(sourceIndex.declarations);
  const lineageResult = resolveCsnLineage(enriched.definitions, {
    freshness,
    evidenceIds: [artifactEvidenceId],
    extensionContributions: contributions.extensionContributions,
    annotationContributions: contributions.annotationContributions,
  });
  diagnostics.push(...lineageResult.diagnostics);

  let completeness: AnalysisCompleteness = 'complete';
  if (normalized.unsupported.length > 0 || normalized.annotationOmissionCount > 0) {
    completeness = 'partial';
  }
  if (normalized.definitions.length === 0 && Object.keys(definitionsMap).length > 0) {
    completeness = 'failed';
  }

  const modelContentHash = cacheKey({
    providerVersion: CSN_PROVIDER_VERSION,
    schemaVersion: CSN_SCHEMA_VERSION,
    configHash: 'model',
    artifactHashes: [artifactHash],
  });

  const cfg = configHash({
    allowlist,
    maxBytes,
    schema: CSN_SCHEMA_VERSION,
    intelligenceSchema: INTELLIGENCE_SCHEMA_VERSION,
  });

  const entityNames = lineageResult.definitions
    .filter((d) => d.kind === 'entity' || d.kind === 'projection')
    .map((d) => d.qualifiedName);
  const serviceNames = lineageResult.definitions
    .filter((d) => d.kind === 'service')
    .map((d) => d.qualifiedName);
  const operationHints = lineageResult.definitions.flatMap((d) =>
    d.operations.map((op) => `${d.qualifiedName}.${op.name}`),
  );

  const evidence: EvidenceReference[] = [
    {
      id: artifactEvidenceId,
      kind: 'file-span',
      directness: 'direct',
      confidence: 'medium',
      freshness:
        freshness === 'current' ? 'current' : freshness === 'stale' ? 'stale' : 'unknown',
      file: contained.relativePosix,
      contentHash: artifactHash,
      sourceSnapshotId: request.sourceSnapshotId,
      note: 'Passive CSN import; imported-tool-claim; not runtime-verified.',
      untrustedSourceData: true,
    },
    ...enriched.evidence,
  ];
  const evidenceSafe = evidence;

  return {
    schemaVersion: CSN_SCHEMA_VERSION,
    providerId: CSN_PROVIDER_ID,
    providerVersion: CSN_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    inventoryContentHash: request.inventory?.inventoryContentHash,
    artifactHashes: [
      {
        path: contained.relativePosix,
        sha256: artifactHash,
        byteLength: bytes.byteLength,
      },
    ],
    modelIdentity: {
      namespaces: normalized.namespaces,
      definitionCount: lineageResult.definitions.length,
      contentHash: modelContentHash,
    },
    definitions: lineageResult.definitions,
    relationships: normalized.relationships,
    lineage: lineageResult.lineage,
    diagnostics,
    completeness,
    freshness,
    claimClass: 'imported-tool-claim',
    unsupported: normalized.unsupported,
    annotationOmissionCount: normalized.annotationOmissionCount,
    correlationHooks: {
      odataEntitySetKeys: entityNames,
      openApiOperationHints: operationHints,
      fioriAnnotationTargets: [...entityNames, ...serviceNames],
      handlerQualifiedNames: serviceNames,
      note: 'Hooks only; F14.4 correlation not implemented.',
    },
    importedAt: request.nowIso ?? new Date().toISOString(),
    cacheKey: cacheKey({
      providerVersion: CSN_PROVIDER_VERSION,
      schemaVersion: CSN_SCHEMA_VERSION,
      configHash: cfg,
      artifactHashes: [artifactHash],
      sourceSnapshotHash: request.sourceSnapshotContentHash,
    }),
    evidence: evidenceSafe,
  };
}

export function importCsnArtifactDeterministic(
  request: CsnImportRequest,
  nowIso: string,
): CsnImportSnapshot {
  return importCsnArtifact({ ...request, nowIso });
}
