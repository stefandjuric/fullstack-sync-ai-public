import fs from 'node:fs';
import type { EvidenceReference } from '@fssync/docs';
import { cacheKey, configHash, sha256OfFileBytes } from '../identity.js';
import { resolveContainedPath } from '../path-safety.js';
import type { AnalysisCompleteness, FreshnessState, ProviderDiagnostic } from '../types.js';
import { normalizeODataDocument } from './normalize.js';
import { parseODataXml } from './parse.js';
import type {
  ODataImportLimits,
  ODataImportRequest,
  ODataImportSnapshot,
} from './types.js';
import {
  DEFAULT_ODATA_IMPORT_LIMITS,
  ODATA_PROVIDER_ID,
  ODATA_PROVIDER_VERSION,
  ODATA_SCHEMA_VERSION,
} from './types.js';

function mergeODataLimits(overrides?: Partial<ODataImportLimits>): ODataImportLimits {
  return { ...DEFAULT_ODATA_IMPORT_LIMITS, ...overrides };
}

function computeFreshness(request: ODataImportRequest): FreshnessState {
  if (!request.sourceSnapshotContentHash) return 'unknown';
  return 'current';
}

function failedSnapshot(
  request: ODataImportRequest,
  diagnostics: ProviderDiagnostic[],
  extras?: {
    readonly artifactHash?: string;
    readonly byteLength?: number;
    readonly relativePath?: string;
  },
): ODataImportSnapshot {
  const limits = mergeODataLimits(request.limits);
  const cfg = configHash({
    maxBytes: request.maxBytes ?? limits.maxBytesPerFile,
    schema: ODATA_SCHEMA_VERSION,
    provider: ODATA_PROVIDER_VERSION,
  });
  const artifactHashes =
    extras?.artifactHash !== undefined
      ? [
          {
            path: extras.relativePath ?? request.artifactPath,
            sha256: extras.artifactHash,
            byteLength: extras.byteLength ?? 0,
          },
        ]
      : [];
  return {
    schemaVersion: ODATA_SCHEMA_VERSION,
    providerId: ODATA_PROVIDER_ID,
    providerVersion: ODATA_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    artifactHashes,
    metadataVersion: 'unknown',
    namespaces: [],
    namespaceAliases: {},
    definitions: [],
    relationships: [],
    diagnostics,
    completeness: 'failed',
    freshness: computeFreshness(request),
    claimClass: 'imported-tool-claim',
    unsupported: [],
    annotationOmissionCount: 0,
    importedAt: request.nowIso ?? new Date().toISOString(),
    cacheKey: cacheKey({
      providerVersion: ODATA_PROVIDER_VERSION,
      schemaVersion: ODATA_SCHEMA_VERSION,
      configHash: cfg,
      artifactHashes: artifactHashes.map((a) => a.sha256),
      sourceSnapshotHash: request.sourceSnapshotContentHash,
    }),
    evidence: [],
    runtimeProven: false,
  };
}

/**
 * Passive local OData V4 CSDL/EDMX importer.
 * Does not fetch $metadata, invoke cds, or prove runtime endpoints.
 */
export function importODataArtifact(request: ODataImportRequest): ODataImportSnapshot {
  const limits = mergeODataLimits(request.limits);
  const maxBytes = request.maxBytes ?? limits.maxBytesPerFile;
  const diagnostics: ProviderDiagnostic[] = [];

  const contained = resolveContainedPath(request.projectRoot, request.artifactPath);
  if (!contained) {
    return failedSnapshot(request, [
      {
        code: 'ODATA_PATH_REJECTED',
        severity: 'error',
        message: `Artifact path rejected or missing: ${request.artifactPath}`,
        stage: 'collect',
      },
    ]);
  }

  let bytes: Buffer;
  try {
    const st = fs.statSync(contained.absolute);
    if (!st.isFile()) {
      return failedSnapshot(request, [
        {
          code: 'ODATA_NOT_A_FILE',
          severity: 'error',
          message: `Artifact is not a file: ${contained.relativePosix}`,
          stage: 'collect',
        },
      ]);
    }
    if (st.size > maxBytes) {
      return failedSnapshot(request, [
        {
          code: 'ODATA_OVERSIZED',
          severity: 'error',
          message: `Artifact exceeds maxBytes ${maxBytes}`,
          stage: 'validate',
        },
      ]);
    }
    bytes = fs.readFileSync(contained.absolute);
  } catch (error) {
    return failedSnapshot(request, [
      {
        code: 'ODATA_READ_FAILED',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
        stage: 'collect',
      },
    ]);
  }

  const artifactHash = sha256OfFileBytes(bytes);
  const xml = bytes.toString('utf8');
  const parsed = parseODataXml(xml, limits);
  diagnostics.push(...parsed.diagnostics);

  if (parsed.metadataVersion === 'unsupported') {
    return failedSnapshot(
      request,
      diagnostics,
      {
        artifactHash,
        byteLength: bytes.byteLength,
        relativePath: contained.relativePosix,
      },
    );
  }

  if (Object.keys(parsed.root).length === 0) {
    return failedSnapshot(
      request,
      diagnostics.length > 0
        ? diagnostics
        : [
            {
              code: 'ODATA_EMPTY_PARSE',
              severity: 'error',
              message: 'XML parse produced no EDMX root',
              stage: 'validate',
            },
          ],
      {
        artifactHash,
        byteLength: bytes.byteLength,
        relativePath: contained.relativePosix,
      },
    );
  }

  const normalized = normalizeODataDocument(parsed.root, limits);
  diagnostics.push(...normalized.diagnostics);

  let completeness: AnalysisCompleteness = 'complete';
  if (normalized.unsupported.length > 0 || normalized.annotationOmissionCount > 0) {
    completeness = 'partial';
  }
  if (diagnostics.some((d) => d.severity === 'error')) {
    completeness = normalized.definitions.length > 0 ? 'partial' : 'failed';
  }

  const evidence: EvidenceReference[] = [
    {
      id: `ev:odata:${artifactHash.slice(0, 16)}`,
      kind: 'file-span',
      directness: 'direct',
      confidence: 'medium',
      freshness:
        computeFreshness(request) === 'current'
          ? 'current'
          : computeFreshness(request) === 'stale'
            ? 'stale'
            : 'unknown',
      file: contained.relativePosix,
      contentHash: artifactHash,
      sourceSnapshotId: request.sourceSnapshotId,
      note: 'Passive OData metadata import; imported-tool-claim; runtimeProven=false.',
      untrustedSourceData: true,
      redacted: true,
    },
    ...normalized.definitions.slice(0, 200).map(
      (def): EvidenceReference => ({
        id: `ev:odata:${def.id}`,
        kind: 'symbol',
        directness: 'direct',
        confidence: 'medium',
        freshness: 'current',
        file: contained.relativePosix,
        symbolName: def.qualifiedName,
        contentHash: artifactHash,
        sourceSnapshotId: request.sourceSnapshotId,
        note: `imported-tool-claim OData ${def.kind}; runtimeProven=false`,
        untrustedSourceData: true,
        redacted: true,
      }),
    ),
  ];

  const cfg = configHash({
    maxBytes,
    schema: ODATA_SCHEMA_VERSION,
    provider: ODATA_PROVIDER_VERSION,
    limits: {
      maxDefinitions: limits.maxDefinitions,
      maxOperations: limits.maxOperations,
    },
  });

  return {
    schemaVersion: ODATA_SCHEMA_VERSION,
    providerId: ODATA_PROVIDER_ID,
    providerVersion: ODATA_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    artifactHashes: [
      {
        path: contained.relativePosix,
        sha256: artifactHash,
        byteLength: bytes.byteLength,
      },
    ],
    metadataVersion: parsed.metadataVersion,
    namespaces: normalized.namespaces,
    namespaceAliases: normalized.namespaceAliases,
    definitions: normalized.definitions,
    relationships: normalized.relationships,
    diagnostics,
    completeness,
    freshness: computeFreshness(request),
    claimClass: 'imported-tool-claim',
    unsupported: normalized.unsupported,
    annotationOmissionCount: normalized.annotationOmissionCount,
    importedAt: request.nowIso ?? new Date().toISOString(),
    cacheKey: cacheKey({
      providerVersion: ODATA_PROVIDER_VERSION,
      schemaVersion: ODATA_SCHEMA_VERSION,
      configHash: cfg,
      artifactHashes: [artifactHash],
      sourceSnapshotHash: request.sourceSnapshotContentHash,
    }),
    evidence,
    runtimeProven: false,
  };
}

export function importODataArtifactDeterministic(
  request: ODataImportRequest & { readonly nowIso: string },
): ODataImportSnapshot {
  return importODataArtifact(request);
}
