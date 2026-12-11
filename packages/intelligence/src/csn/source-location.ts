import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { EvidenceReference } from '@fssync/docs';
import { sha256OfFileBytes } from '../identity.js';
import { DEFAULT_IMPORT_LIMITS } from '../limits.js';
import { resolveContainedPath } from '../path-safety.js';
import type { ProviderDiagnostic, ResolvedSourceLocation } from '../types.js';
import type { CsnDefinition, CsnElement, CsnOperation } from './types.js';

/**
 * Lines before and after the compiler start line that may contain the local name.
 * The window stays small so a distant identifier is not treated as confirmation.
 */
const IDENTITY_WINDOW_RADIUS = 2;

interface CachedSourceFile {
  readonly status: 'ok' | 'missing' | 'oversized' | 'unreadable';
  readonly fingerprint?: string;
  readonly lines?: readonly string[];
  readonly byteLength?: number;
}

export interface VerifyDeclarationLocationRequest {
  readonly projectRoot: string;
  readonly location: ResolvedSourceLocation;
  readonly localName: string;
  readonly sourceSnapshotId: string;
  /** Stable owner id used to derive the evidence id. */
  readonly ownerId: string;
  readonly maxBytes?: number;
  /**
   * Previously recorded file hash. A mismatch invalidates a current claim
   * even when the local name is still near the coordinate.
   */
  readonly expectedFingerprint?: string;
}

export interface VerifyDeclarationLocationResult {
  readonly location: ResolvedSourceLocation;
  readonly evidence?: EvidenceReference;
  readonly diagnostic?: ProviderDiagnostic;
}

export interface SourceLocationEnrichment {
  readonly definitions: readonly CsnDefinition[];
  readonly evidence: readonly EvidenceReference[];
  readonly diagnostics: readonly ProviderDiagnostic[];
}

function splitSourceLines(text: string): readonly string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (normalized.length === 0) return [];
  const parts = normalized.split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '' && normalized.endsWith('\n')) {
    parts.pop();
  }
  return parts;
}

function identifierRegex(localName: string): RegExp {
  const escaped = localName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^A-Za-z0-9_])${escaped}(?=$|[^A-Za-z0-9_])`);
}

/** Exact start-line identity — required for source-verified / current claims. */
function identifierOnExactLine(
  lines: readonly string[],
  startLine: number,
  localName: string,
): boolean {
  if (!localName || startLine < 1 || startLine > lines.length) return false;
  return identifierRegex(localName).test(lines[startLine - 1] ?? '');
}

/**
 * Nearby-window presence used only to distinguish "moved nearby" stale from
 * completely missing identity evidence.
 */
function identifierInWindow(
  lines: readonly string[],
  startLine: number,
  localName: string,
): boolean {
  if (!localName || startLine < 1 || lines.length === 0) return false;
  const from = Math.max(1, startLine - IDENTITY_WINDOW_RADIUS);
  const to = Math.min(lines.length, startLine + IDENTITY_WINDOW_RADIUS);
  if (from > lines.length) return false;
  const window = lines.slice(from - 1, to).join('\n');
  return identifierRegex(localName).test(window);
}

function locationEvidenceId(ownerId: string): string {
  const hex = createHash('sha256').update(ownerId, 'utf8').digest('hex').slice(0, 16);
  return `ev:csn-loc:${hex}`;
}

function loadSourceFile(absolute: string, maxBytes: number): CachedSourceFile {
  let size = 0;
  try {
    const stat = fs.statSync(absolute);
    if (!stat.isFile()) return { status: 'missing' };
    size = stat.size;
  } catch {
    return { status: 'missing' };
  }
  if (size > maxBytes) return { status: 'oversized', byteLength: size };
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(absolute);
  } catch {
    return { status: 'unreadable' };
  }
  if (bytes.byteLength > maxBytes) {
    return { status: 'oversized', byteLength: bytes.byteLength };
  }
  return {
    status: 'ok',
    fingerprint: sha256OfFileBytes(bytes),
    lines: splitSourceLines(bytes.toString('utf8')),
    byteLength: bytes.byteLength,
  };
}

function unverified(
  location: ResolvedSourceLocation,
  patch: Partial<ResolvedSourceLocation>,
  diagnostic?: ProviderDiagnostic,
): VerifyDeclarationLocationResult {
  return {
    location: {
      ...location,
      ...patch,
    },
    diagnostic,
  };
}

function verifyWithCache(
  request: VerifyDeclarationLocationRequest,
  fileCache: Map<string, CachedSourceFile>,
): VerifyDeclarationLocationResult {
  const { location, localName } = request;
  const maxBytes = request.maxBytes ?? DEFAULT_IMPORT_LIMITS.maxBytesPerFile;

  if (location.resolution === 'rejected') {
    return unverified(
      location,
      {
        locationOrigin: 'unresolved',
        locationFreshness: 'unknown',
        confidence: 'low',
      },
      {
        code: 'source-location-rejected',
        severity: 'warning',
        message: `CDS location path rejected for ${localName}`,
        stage: 'validate',
        detail: location.rejectionReason,
      },
    );
  }

  const candidate = location.resolvedPath ?? location.originalUri;
  if (!candidate) {
    return unverified(location, {
      locationOrigin: 'unresolved',
      locationFreshness: 'unknown',
      confidence: 'low',
    });
  }

  const contained = resolveContainedPath(request.projectRoot, candidate, { allowMissing: true });
  if (!contained) {
    return unverified(
      location,
      {
        resolution: 'rejected',
        rejectionReason: 'path-escape-or-invalid',
        locationOrigin: 'unresolved',
        locationFreshness: 'unknown',
        confidence: 'low',
      },
      {
        code: 'source-location-rejected',
        severity: 'warning',
        message: `CDS location path rejected for ${localName}`,
        stage: 'validate',
        detail: 'path-escape-or-invalid',
      },
    );
  }

  if (!contained.relativePosix.toLowerCase().endsWith('.cds')) {
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        locationOrigin: location.locationOrigin ?? 'compiler-declared',
        locationFreshness: 'unknown',
        confidence: 'low',
      },
      {
        code: 'source-location-not-cds',
        severity: 'info',
        message: `Location for ${localName} is not a CDS file (${contained.relativePosix})`,
        stage: 'validate',
      },
    );
  }

  let cached = fileCache.get(contained.relativePosix);
  if (!cached) {
    cached = loadSourceFile(contained.absolute, maxBytes);
    fileCache.set(contained.relativePosix, cached);
  }

  if (cached.status === 'missing') {
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        locationOrigin: 'compiler-declared',
        locationFreshness: 'missing-source',
        confidence: 'low',
      },
      {
        code: 'source-location-missing-file',
        severity: 'info',
        message: `CDS source missing for ${localName} (${contained.relativePosix})`,
        stage: 'validate',
      },
    );
  }

  if (cached.status === 'oversized') {
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        resolution: 'rejected',
        rejectionReason: 'source-oversized',
        locationOrigin: 'unresolved',
        locationFreshness: 'unknown',
        confidence: 'low',
      },
      {
        code: 'source-location-oversized',
        severity: 'error',
        message: `CDS source exceeds maxBytes for ${localName} (${contained.relativePosix})`,
        stage: 'validate',
      },
    );
  }

  if (cached.status === 'unreadable' || !cached.fingerprint || !cached.lines) {
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        locationOrigin: 'unresolved',
        locationFreshness: 'unknown',
        confidence: 'low',
      },
      {
        code: 'source-location-unreadable',
        severity: 'warning',
        message: `CDS source unreadable for ${localName} (${contained.relativePosix})`,
        stage: 'validate',
      },
    );
  }

  const startLine = location.startLine ?? location.span?.startLine;
  const fingerprintMismatch =
    request.expectedFingerprint !== undefined &&
    request.expectedFingerprint !== cached.fingerprint;

  if (fingerprintMismatch) {
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        locationOrigin: 'compiler-declared',
        locationFreshness: 'stale',
        confidence: 'low',
        sourceFingerprint: cached.fingerprint,
      },
      {
        code: 'source-location-stale',
        severity: 'warning',
        message: `CDS fingerprint no longer matches ${localName} (${contained.relativePosix})`,
        stage: 'validate',
      },
    );
  }

  if (startLine === undefined) {
    return unverified(location, {
      resolvedPath: contained.relativePosix,
      sourceFingerprint: cached.fingerprint,
      locationOrigin: 'compiler-declared',
      locationFreshness: 'unknown',
      confidence: 'low',
    });
  }

  if (!identifierOnExactLine(cached.lines, startLine, localName)) {
    const nearby = identifierInWindow(cached.lines, startLine, localName);
    return unverified(
      location,
      {
        resolvedPath: contained.relativePosix,
        // Preserve compiler-declared origin; freshness carries the invalidation.
        locationOrigin: 'compiler-declared',
        locationFreshness: 'stale',
        confidence: 'low',
        sourceFingerprint: cached.fingerprint,
      },
      {
        code: 'source-location-stale',
        severity: 'warning',
        message: nearby
          ? `CDS identity for ${localName} moved off ${contained.relativePosix}:${startLine}`
          : `CDS source does not contain ${localName} at ${contained.relativePosix}:${startLine}`,
        stage: 'validate',
      },
    );
  }

  const { rejectionReason: _dropped, ...kept } = location;
  const verified: ResolvedSourceLocation = {
    ...kept,
    resolvedPath: contained.relativePosix,
    resolution: 'resolved',
    sourceFingerprint: cached.fingerprint,
    locationOrigin: 'source-verified',
    locationFreshness: 'current',
    confidence: 'high',
  };

  const evidence: EvidenceReference = {
    id: locationEvidenceId(request.ownerId),
    kind: 'file-span',
    directness: 'direct',
    confidence: 'high',
    freshness: 'current',
    file: contained.relativePosix,
    symbolName: localName,
    span: verified.span,
    contentHash: cached.fingerprint,
    sourceFileHash: cached.fingerprint,
    sourceSnapshotId: request.sourceSnapshotId,
    note:
      verified.spanCompleteness === 'name-token'
        ? 'Compiler name-token span confirmed against the current CDS fingerprint.'
        : 'Compiler start coordinate confirmed against the current CDS fingerprint.',
    untrustedSourceData: true,
  };

  return { location: verified, evidence };
}

/**
 * Confirm one compiler coordinate against a project CDS file.
 * Read-only. Does not parse CDS and does not execute a compiler.
 */
export function verifyDeclarationLocation(
  request: VerifyDeclarationLocationRequest,
): VerifyDeclarationLocationResult {
  return verifyWithCache(request, new Map());
}

function mapElements(
  elements: readonly CsnElement[],
  check: (
    location: ResolvedSourceLocation | undefined,
    localName: string,
    ownerId: string,
  ) => ResolvedSourceLocation | undefined,
): CsnElement[] {
  return elements.map((element) => ({
    ...element,
    location: check(element.location, element.name, element.id),
    structuredElements: element.structuredElements
      ? mapElements(element.structuredElements, check)
      : element.structuredElements,
  }));
}

function mapOperations(
  operations: readonly CsnOperation[],
  check: (
    location: ResolvedSourceLocation | undefined,
    localName: string,
    ownerId: string,
  ) => ResolvedSourceLocation | undefined,
): CsnOperation[] {
  return operations.map((operation) => ({
    ...operation,
    location: check(operation.location, operation.name, operation.id),
  }));
}

/**
 * Attach source-verification results to normalized CSN definitions.
 * Reads project CDS files only. Does not invoke a compiler.
 */
export function enrichCsnSnapshotLocations(
  definitions: readonly CsnDefinition[],
  options: {
    readonly projectRoot: string;
    readonly sourceSnapshotId: string;
    readonly maxBytes?: number;
  },
): SourceLocationEnrichment {
  const fileCache = new Map<string, CachedSourceFile>();
  const evidence: EvidenceReference[] = [];
  const diagnostics: ProviderDiagnostic[] = [];

  const check = (
    location: ResolvedSourceLocation | undefined,
    localName: string,
    ownerId: string,
  ): ResolvedSourceLocation | undefined => {
    if (!location) return undefined;
    const result = verifyWithCache(
      {
        projectRoot: options.projectRoot,
        location,
        localName,
        sourceSnapshotId: options.sourceSnapshotId,
        ownerId,
        maxBytes: options.maxBytes,
        expectedFingerprint: location.sourceFingerprint,
      },
      fileCache,
    );
    if (result.evidence) evidence.push(result.evidence);
    if (result.diagnostic) diagnostics.push(result.diagnostic);
    return result.location;
  };

  const next = definitions.map((definition) => ({
    ...definition,
    location: check(definition.location, definition.localName, definition.id),
    elements: mapElements(definition.elements, check),
    operations: mapOperations(definition.operations, check),
  }));

  evidence.sort((a, b) => a.id.localeCompare(b.id));
  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || a.message.localeCompare(b.message));

  return { definitions: next, evidence, diagnostics };
}
