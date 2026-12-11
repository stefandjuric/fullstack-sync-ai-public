import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { EvidenceReference } from '@fssync/docs';
import { sha256OfFileBytes } from '../identity.js';
import { DEFAULT_IMPORT_LIMITS } from '../limits.js';
import { resolveContainedPath } from '../path-safety.js';
import type {
  ProviderDiagnostic,
  ResolvedSourceLocation,
  SourceLocationCandidate,
  SourceSpan,
} from '../types.js';
import {
  buildCdsSourceIndex,
  findIndexedCandidates,
  type CdsIndexedDeclaration,
  type CdsSourceIndex,
} from './cds-source-index.js';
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
  /** Optional index hit used to upgrade to declaration-verified spans. */
  readonly indexedDeclaration?: CdsIndexedDeclaration;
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
  let verified: ResolvedSourceLocation = {
    ...kept,
    resolvedPath: contained.relativePosix,
    resolution: 'resolved',
    sourceFingerprint: cached.fingerprint,
    locationOrigin: 'source-verified',
    locationFreshness: 'current',
    confidence: 'high',
  };

  // Attempt independent declaration-span upgrade when an index hit is supplied.
  if (request.indexedDeclaration?.declarationSpan) {
    const upgraded = applyDeclarationSpan(verified, request.indexedDeclaration);
    verified = upgraded;
  }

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
      verified.spanCompleteness === 'declaration-verified'
        ? 'Declaration identity and body span independently verified against the current CDS fingerprint.'
        : verified.spanCompleteness === 'name-token'
          ? 'Compiler name-token span confirmed against the current CDS fingerprint.'
          : 'Compiler start coordinate confirmed against the current CDS fingerprint.',
    untrustedSourceData: true,
  };

  return { location: verified, evidence };
}

function applyDeclarationSpan(
  location: ResolvedSourceLocation,
  indexed: CdsIndexedDeclaration,
): ResolvedSourceLocation {
  const decl = indexed.declarationSpan;
  if (!decl) return location;

  const nameTok = indexed.nameToken;
  const widerThanName =
    decl.endLine > nameTok.endLine ||
    (decl.endLine === nameTok.endLine && decl.endColumn > nameTok.endColumn) ||
    decl.startLine < nameTok.startLine ||
    (decl.startLine === nameTok.startLine && decl.startColumn < nameTok.startColumn);
  // Refuse to label a name-token-sized span as declaration-verified.
  if (!widerThanName) return location;

  const priorNameToken: SourceSpan | undefined =
    location.spanCompleteness === 'name-token' && location.span
      ? location.span
      : (location.nameTokenSpan ?? nameTok);

  const sameLine =
    location.startLine === undefined || location.startLine === nameTok.startLine;
  // Prefer indexed name column when the compiler omitted col (normalized to 1).
  const preferIndexedColumn =
    sameLine &&
    (location.startColumn === undefined ||
      (location.spanCompleteness === 'start-only' && location.startColumn === 1));

  return {
    ...location,
    startLine: location.startLine ?? nameTok.startLine,
    startColumn: preferIndexedColumn ? nameTok.startColumn : (location.startColumn ?? nameTok.startColumn),
    span: decl,
    spanCompleteness: 'declaration-verified',
    nameTokenSpan: priorNameToken,
  };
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

const MAX_AMBIGUOUS_CANDIDATES = 8;

function toCandidate(hit: CdsIndexedDeclaration, reason: string): SourceLocationCandidate {
  return {
    file: hit.file,
    startLine: hit.nameToken.startLine,
    startColumn: hit.nameToken.startColumn,
    endLine: hit.declarationSpan?.endLine ?? hit.nameToken.endLine,
    endColumn: hit.declarationSpan?.endColumn ?? hit.nameToken.endColumn,
    spanCompleteness: hit.declarationSpan ? 'declaration-verified' : 'name-token',
    kind: hit.kind,
    qualifiedName: hit.qualifiedName,
    localName: hit.localName,
    owningScope: hit.owningScope,
    reason,
  };
}

function locationFromIndexed(
  hit: CdsIndexedDeclaration,
  origin: ResolvedSourceLocation['locationOrigin'],
): ResolvedSourceLocation {
  return {
    originalUri: hit.file,
    resolvedPath: hit.file,
    resolution: 'resolved',
    startLine: hit.nameToken.startLine,
    startColumn: hit.nameToken.startColumn,
    span: hit.declarationSpan ?? hit.nameToken,
    spanCompleteness: hit.declarationSpan ? 'declaration-verified' : 'name-token',
    nameTokenSpan: hit.declarationSpan ? hit.nameToken : undefined,
    locationOrigin: origin,
    sourceFingerprint: hit.fingerprint,
    locationFreshness: 'unknown',
    confidence: origin === 'inferred' ? 'medium' : 'low',
  };
}

function selectHitsForOwner(
  index: CdsSourceIndex,
  owner: {
    readonly qualifiedName: string;
    readonly localName: string;
    readonly kind: string;
    readonly fileHint?: string;
    readonly startLine?: number;
  },
): readonly CdsIndexedDeclaration[] {
  const byQualified = findIndexedCandidates(index, {
    qualifiedName: owner.qualifiedName,
    kind: owner.kind,
    file: owner.fileHint,
  });
  if (byQualified.length > 0) {
    if (owner.startLine !== undefined) {
      const lineHits = byQualified.filter((h) => h.nameToken.startLine === owner.startLine);
      if (lineHits.length > 0) return lineHits;
    }
    return byQualified;
  }
  return findIndexedCandidates(index, {
    localName: owner.localName,
    kind: owner.kind,
    file: owner.fileHint,
  });
}

function resolveOneLocation(
  location: ResolvedSourceLocation | undefined,
  owner: {
    readonly qualifiedName: string;
    readonly localName: string;
    readonly kind: string;
    readonly ownerId: string;
  },
  options: {
    readonly projectRoot: string;
    readonly sourceSnapshotId: string;
    readonly maxBytes?: number;
  },
  fileCache: Map<string, CachedSourceFile>,
  index: CdsSourceIndex,
  evidence: EvidenceReference[],
  diagnostics: ProviderDiagnostic[],
): ResolvedSourceLocation | undefined {
  const startLine = location?.startLine ?? location?.span?.startLine;
  const fileHint = location?.resolvedPath ?? location?.originalUri;
  const hits = selectHitsForOwner(index, {
    qualifiedName: owner.qualifiedName,
    localName: owner.localName,
    kind: owner.kind,
    fileHint,
    startLine,
  });

  // Ambiguous: multiple distinct file/line hits — never pick the first.
  if (hits.length > 1) {
    const uniqueKeys = new Set(
      hits.map((h) => `${h.file}:${h.nameToken.startLine}:${h.nameToken.startColumn}`),
    );
    if (uniqueKeys.size > 1) {
      const candidates = hits
        .slice(0, MAX_AMBIGUOUS_CANDIDATES)
        .map((h) => toCandidate(h, 'multiple-plausible-source-declarations'))
        .sort(
          (a, b) =>
            a.file.localeCompare(b.file) ||
            a.startLine - b.startLine ||
            a.startColumn - b.startColumn,
        );
      diagnostics.push({
        code: 'source-location-ambiguous',
        severity: 'info',
        message: `Ambiguous CDS source candidates for ${owner.qualifiedName} (${candidates.length})`,
        stage: 'normalize',
      });
      return {
        ...(location ?? { resolution: 'unresolved' as const }),
        resolution: location?.resolution === 'rejected' ? 'rejected' : 'unresolved',
        locationOrigin: 'ambiguous',
        locationFreshness: 'unknown',
        confidence: 'low',
        candidates,
        startLine: undefined,
        startColumn: undefined,
        span: undefined,
        spanCompleteness: undefined,
        resolvedPath: undefined,
      };
    }
  }

  const primaryHit = hits.length === 1 ? hits[0] : undefined;

  // No compiler location: use single index hit as inferred, then verify.
  if (!location || location.startLine === undefined) {
    if (!primaryHit) {
      if (!location) {
        diagnostics.push({
          code: 'source-location-unresolved',
          severity: 'info',
          message: `No CDS source candidate for ${owner.qualifiedName}`,
          stage: 'normalize',
        });
        return {
          resolution: 'unresolved',
          locationOrigin: 'unresolved',
          locationFreshness: 'unknown',
          confidence: 'low',
        };
      }
      // Keep compiler-declared path without line as unresolved freshness.
      const result = verifyWithCache(
        {
          projectRoot: options.projectRoot,
          location,
          localName: owner.localName,
          sourceSnapshotId: options.sourceSnapshotId,
          ownerId: owner.ownerId,
          maxBytes: options.maxBytes,
          expectedFingerprint: location.sourceFingerprint,
        },
        fileCache,
      );
      if (result.diagnostic) diagnostics.push(result.diagnostic);
      return result.location;
    }

    const inferred = locationFromIndexed(primaryHit, 'inferred');
    const result = verifyWithCache(
      {
        projectRoot: options.projectRoot,
        location: inferred,
        localName: owner.localName,
        sourceSnapshotId: options.sourceSnapshotId,
        ownerId: owner.ownerId,
        maxBytes: options.maxBytes,
        expectedFingerprint: inferred.sourceFingerprint,
        indexedDeclaration: primaryHit,
      },
      fileCache,
    );
    if (result.evidence) evidence.push(result.evidence);
    if (result.diagnostic) diagnostics.push(result.diagnostic);
    return result.location;
  }

  // Compiler location present: verify, optionally aligning with a unique index hit.
  let aligned = location;
  let indexed: CdsIndexedDeclaration | undefined;
  if (primaryHit) {
    indexed = primaryHit;
    // If compiler file/line disagree with the only index hit, keep compiler path and mark via verify.
  } else if (hits.length === 0 && fileHint) {
    // Still verify compiler coords without index upgrade.
    indexed = undefined;
  }

  // Conflicting metadata: compiler points at one place, index has a different unique hit in another file.
  if (
    primaryHit &&
    location.resolvedPath &&
    primaryHit.file !== location.resolvedPath &&
    startLine !== undefined &&
    primaryHit.nameToken.startLine !== startLine
  ) {
    const compilerCandidate: SourceLocationCandidate = {
      file: location.resolvedPath,
      startLine,
      startColumn: location.startColumn ?? 1,
      endLine: location.span?.endLine,
      endColumn: location.span?.endColumn,
      spanCompleteness: location.spanCompleteness,
      kind: owner.kind,
      qualifiedName: owner.qualifiedName,
      localName: owner.localName,
      reason: 'compiler-declared-coordinate',
    };
    const candidates = [compilerCandidate, toCandidate(primaryHit, 'indexed-declaration')].sort(
      (a, b) =>
        a.file.localeCompare(b.file) || a.startLine - b.startLine || a.startColumn - b.startColumn,
    );
    diagnostics.push({
      code: 'source-location-ambiguous',
      severity: 'info',
      message: `Conflicting compiler and indexed CDS locations for ${owner.qualifiedName}`,
      stage: 'normalize',
    });
    return {
      ...location,
      locationOrigin: 'ambiguous',
      locationFreshness: 'unknown',
      confidence: 'low',
      candidates,
      resolution: 'unresolved',
    };
  }

  if (primaryHit && (!location.resolvedPath || location.resolvedPath === primaryHit.file)) {
    aligned = {
      ...location,
      resolvedPath: location.resolvedPath ?? primaryHit.file,
    };
    indexed = primaryHit;
  }

  const result = verifyWithCache(
    {
      projectRoot: options.projectRoot,
      location: aligned,
      localName: owner.localName,
      sourceSnapshotId: options.sourceSnapshotId,
      ownerId: owner.ownerId,
      maxBytes: options.maxBytes,
      expectedFingerprint: aligned.sourceFingerprint,
      indexedDeclaration: indexed,
    },
    fileCache,
  );
  if (result.evidence) evidence.push(result.evidence);
  if (result.diagnostic) diagnostics.push(result.diagnostic);
  return result.location;
}

function mapElements(
  elements: readonly CsnElement[],
  parentQualified: string,
  resolve: (
    location: ResolvedSourceLocation | undefined,
    qualifiedName: string,
    localName: string,
    kind: string,
    ownerId: string,
  ) => ResolvedSourceLocation | undefined,
): CsnElement[] {
  return elements.map((element) => ({
    ...element,
    location: resolve(
      element.location,
      `${parentQualified}.${element.name}`,
      element.name,
      element.associationTarget || element.compositionTarget ? 'element' : 'element',
      element.id,
    ),
    structuredElements: element.structuredElements
      ? mapElements(element.structuredElements, `${parentQualified}.${element.name}`, resolve)
      : element.structuredElements,
  }));
}

function mapOperations(
  operations: readonly CsnOperation[],
  resolve: (
    location: ResolvedSourceLocation | undefined,
    qualifiedName: string,
    localName: string,
    kind: string,
    ownerId: string,
  ) => ResolvedSourceLocation | undefined,
): CsnOperation[] {
  return operations.map((operation) => ({
    ...operation,
    location: resolve(
      operation.location,
      `${operation.parentQualifiedName}.${operation.name}`,
      operation.name,
      operation.kind,
      operation.id,
    ),
  }));
}

/**
 * Attach source-verification / index-resolution results to normalized CSN definitions.
 * Reads project CDS files only. Does not invoke a compiler.
 */
export function enrichCsnSnapshotLocations(
  definitions: readonly CsnDefinition[],
  options: {
    readonly projectRoot: string;
    readonly sourceSnapshotId: string;
    readonly maxBytes?: number;
    /** Injected index for tests; production builds one from project CDS files. */
    readonly sourceIndex?: CdsSourceIndex;
  },
): SourceLocationEnrichment {
  const fileCache = new Map<string, CachedSourceFile>();
  const evidence: EvidenceReference[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const index =
    options.sourceIndex ??
    buildCdsSourceIndex({
      projectRoot: options.projectRoot,
      maxBytesPerFile: options.maxBytes,
    });
  diagnostics.push(...index.diagnostics);

  const resolve = (
    location: ResolvedSourceLocation | undefined,
    qualifiedName: string,
    localName: string,
    kind: string,
    ownerId: string,
  ): ResolvedSourceLocation | undefined =>
    resolveOneLocation(
      location,
      { qualifiedName, localName, kind, ownerId },
      options,
      fileCache,
      index,
      evidence,
      diagnostics,
    );

  const next = definitions.map((definition) => ({
    ...definition,
    location: resolve(
      definition.location,
      definition.qualifiedName,
      definition.localName,
      definition.kind,
      definition.id,
    ),
    elements: mapElements(definition.elements, definition.qualifiedName, resolve),
    operations: mapOperations(definition.operations, resolve),
  }));

  evidence.sort((a, b) => a.id.localeCompare(b.id));
  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || a.message.localeCompare(b.message));

  return { definitions: next, evidence, diagnostics };
}
