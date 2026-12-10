import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { resolveContainedPath } from '../path-safety.js';
import { sha256OfFileBytes } from '../identity.js';
import type { ProviderDiagnostic } from '../types.js';
import type {
  ArtifactCandidate,
  ArtifactCandidateKind,
  CandidateOrigin,
  DetectionConfidence,
  DiscoveryLimits,
  DiscoveryStats,
  LifecycleProviderId,
  ProviderLifecycleConfig,
} from './types.js';
import { DEFAULT_DISCOVERY_LIMITS } from './types.js';

const EXCLUDED_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.local',
  '.cache',
  'coverage',
  '.nyc_output',
  'dist',
  'build',
  'out',
  'tmp',
  'temp',
  '.turbo',
  '.next',
  '.nuxt',
  '.vercel',
  '.idea',
  '.vscode',
  '__pycache__',
  'backup',
  'backups',
  'vendor',
  'bower_components',
]);

/** Default relative roots searched under the project (depth-bounded). */
export const DEFAULT_DISCOVERY_ROOTS = [
  '.',
  'reports',
  'sarif',
  '.sarif',
  'model',
  'db',
  'srv',
  'gen',
  'openapi',
  'docs/api',
  '.fssync/intelligence/providers',
] as const;

function mergeLimits(overrides?: Partial<DiscoveryLimits>): DiscoveryLimits {
  return { ...DEFAULT_DISCOVERY_LIMITS, ...overrides };
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function candidateId(
  providerId: LifecycleProviderId,
  relativePath: string,
  origin: CandidateOrigin,
): string {
  const hex = createHash('sha256')
    .update(`${providerId}\0${relativePath}\0${origin}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return `cand:${hex}`;
}

function diag(
  code: string,
  severity: ProviderDiagnostic['severity'],
  message: string,
  detail?: string,
): ProviderDiagnostic {
  return {
    code,
    severity,
    message,
    stage: 'discover',
    detail,
  };
}

interface DetectionHit {
  readonly providerId: LifecycleProviderId;
  readonly kind: ArtifactCandidateKind;
  readonly confidence: DetectionConfidence;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

/**
 * Filename-based detection only. Separated from validated artifact identification.
 * Never treats every JSON as CSN or every XML as OData.
 */
export function detectArtifactByFilename(relativePosix: string): DetectionHit | null {
  const base = path.posix.basename(relativePosix).toLowerCase();
  const full = relativePosix.toLowerCase();

  if (base.endsWith('.sarif') || base.endsWith('.sarif.json')) {
    return {
      providerId: 'sarif',
      kind: 'sarif',
      confidence: 'high',
      diagnostics: [],
    };
  }

  if (base.endsWith('.csn.json') || base.endsWith('.csn')) {
    return {
      providerId: 'sap-csn',
      kind: 'csn-json',
      confidence: 'high',
      diagnostics: [],
    };
  }

  if (
    base === 'metadata.xml' ||
    base === '$metadata.xml' ||
    base.includes('$metadata') ||
    /(^|\/)[^/]*odata[^/]*\.xml$/.test(full) ||
    /(^|\/)[^/]*edmx[^/]*\.xml$/.test(full)
  ) {
    return {
      providerId: 'sap-odata',
      kind: 'odata-metadata',
      confidence: 'medium',
      diagnostics: [
        diag(
          'ODATA_FILENAME_HINT',
          'info',
          'OData metadata candidate by filename hint only — not validated or imported.',
        ),
      ],
    };
  }

  if (
    /openapi\.(json|ya?ml)$/.test(base) ||
    /\/openapi[^/]*\.(json|ya?ml)$/.test(full) ||
    (/\/gen\//.test(full) && /openapi/.test(base) && /\.(json|ya?ml)$/.test(base))
  ) {
    const kind: ArtifactCandidateKind = base.endsWith('.yaml') || base.endsWith('.yml')
      ? 'openapi-yaml'
      : 'openapi-json';
    return {
      providerId: 'openapi-cap',
      kind,
      confidence: /\/gen\//.test(full) || /\/srv\//.test(full) ? 'medium' : 'low',
      diagnostics: [
        diag(
          'OPENAPI_FILENAME_HINT',
          'info',
          'OpenAPI candidate by filename/path hint — reuse existing OpenAPI stack; not a duplicate importer.',
        ),
      ],
    };
  }

  // Explicit false-positive filters: bare package.json / random json/xml are not candidates.
  if (base === 'package.json' || base === 'tsconfig.json' || base.endsWith('.config.json')) {
    return null;
  }

  return null;
}

/**
 * Optional light content hint. Does not parse XML schemas or evaluate content.
 * Raises or lowers confidence; never marks validated=true.
 */
export function refineConfidenceWithContentHint(
  hit: DetectionHit,
  preview: string,
): DetectionHit {
  if (hit.kind === 'csn-json') {
    const hasDefinitions = /"definitions"\s*:/.test(preview);
    const hasMeta = /"meta"\s*:/.test(preview) && /"version"\s*:/.test(preview);
    if (hasDefinitions || hasMeta) {
      return {
        ...hit,
        confidence: 'high',
        diagnostics: [
          ...hit.diagnostics,
          diag(
            'CSN_CONTENT_HINT',
            'info',
            'Light CSN structural hint observed — still unvalidated for import.',
          ),
        ],
      };
    }
    return {
      ...hit,
      confidence: hit.confidence === 'high' ? 'medium' : hit.confidence,
      diagnostics: [
        ...hit.diagnostics,
        diag(
          'CSN_CONTENT_HINT_WEAK',
          'warning',
          'CSN filename without clear definitions/meta hints — candidate only.',
        ),
      ],
    };
  }

  if (hit.kind === 'sarif') {
    if (/"version"\s*:\s*"2\.1\.0"/.test(preview) || /"runs"\s*:/.test(preview)) {
      return {
        ...hit,
        confidence: 'high',
        diagnostics: [
          ...hit.diagnostics,
          diag('SARIF_CONTENT_HINT', 'info', 'SARIF version/runs hint observed — still unvalidated.'),
        ],
      };
    }
  }

  if (hit.kind === 'odata-metadata') {
    const looksEdmx =
      /edmx:Edmx/i.test(preview) ||
      /EntityContainer/i.test(preview) ||
      /DataServices/i.test(preview);
    if (looksEdmx) {
      return {
        ...hit,
        confidence: 'high',
        diagnostics: [
          ...hit.diagnostics,
          diag(
            'ODATA_CONTENT_HINT',
            'info',
            'EDMX/EntityContainer string hint observed — discovery-only, not imported.',
          ),
        ],
      };
    }
    return {
      ...hit,
      confidence: 'low',
      diagnostics: [
        ...hit.diagnostics,
        diag(
          'ODATA_CONTENT_HINT_WEAK',
          'warning',
          'XML filename without EDMX hints — may be a false positive.',
        ),
      ],
    };
  }

  if (hit.kind === 'openapi-json' || hit.kind === 'openapi-yaml') {
    const looksOpenApi =
      /["']?openapi["']?\s*:/.test(preview) || /["']?swagger["']?\s*:/.test(preview);
    if (looksOpenApi) {
      return {
        ...hit,
        confidence: 'high',
        diagnostics: [
          ...hit.diagnostics,
          diag('OPENAPI_CONTENT_HINT', 'info', 'openapi/swagger key hint observed — not imported here.'),
        ],
      };
    }
  }

  return hit;
}

interface MutableStats {
  examinedPaths: number;
  candidateCount: number;
  rejectedUnsafePaths: number;
  rejectedOversized: number;
  truncatedByDepth: boolean;
  truncatedByPathBudget: boolean;
  truncatedByCandidateBudget: boolean;
  aggregateBytesInspected: number;
}

function readPreview(absolute: string, maxBytes: number): { preview: string; byteLength: number; fingerprint?: string; oversized: boolean } {
  const st = fs.statSync(absolute);
  if (!st.isFile()) {
    return { preview: '', byteLength: 0, oversized: false };
  }
  const byteLength = st.size;
  if (byteLength > maxBytes) {
    return { preview: '', byteLength, oversized: true };
  }
  const fd = fs.openSync(absolute, 'r');
  try {
    const buf = Buffer.alloc(Math.min(byteLength, 4096));
    const read = fs.readSync(fd, buf, 0, buf.length, 0);
    const preview = buf.subarray(0, read).toString('utf8');
    let fingerprint: string | undefined;
    if (byteLength <= maxBytes) {
      const full = fs.readFileSync(absolute);
      fingerprint = sha256OfFileBytes(full);
    }
    return { preview, byteLength, fingerprint, oversized: false };
  } finally {
    fs.closeSync(fd);
  }
}

function pushCandidate(
  out: ArtifactCandidate[],
  stats: MutableStats,
  limits: DiscoveryLimits,
  input: {
    providerId: LifecycleProviderId;
    kind: ArtifactCandidateKind;
    relativePath: string;
    origin: CandidateOrigin;
    confidence: DetectionConfidence;
    diagnostics: readonly ProviderDiagnostic[];
    byteLength?: number;
    contentFingerprint?: string;
  },
): void {
  if (out.length >= limits.maxCandidates) {
    stats.truncatedByCandidateBudget = true;
    return;
  }
  // De-dupe by provider+path
  if (out.some((c) => c.providerId === input.providerId && c.relativePath === input.relativePath)) {
    return;
  }
  out.push({
    id: candidateId(input.providerId, input.relativePath, input.origin),
    providerId: input.providerId,
    kind: input.kind,
    relativePath: input.relativePath,
    origin: input.origin,
    detectionConfidence: input.confidence,
    byteLength: input.byteLength,
    contentFingerprint: input.contentFingerprint,
    validated: false,
    diagnostics: input.diagnostics,
  });
  stats.candidateCount = out.length;
}

function tryConfiguredPath(
  projectRoot: string,
  relativePath: string,
  providerId: LifecycleProviderId,
  kind: ArtifactCandidateKind,
  limits: DiscoveryLimits,
  out: ArtifactCandidate[],
  stats: MutableStats,
  diagnostics: ProviderDiagnostic[],
): void {
  const contained = resolveContainedPath(projectRoot, relativePath, { allowMissing: true });
  if (!contained) {
    stats.rejectedUnsafePaths += 1;
    diagnostics.push(
      diag(
        'CONFIGURED_PATH_REJECTED',
        'error',
        `Configured artifact path rejected (escape/remote/unsafe): ${relativePath}`,
      ),
    );
    // Still record a missing/invalid configured reference without absolute paths.
    pushCandidate(out, stats, limits, {
      providerId,
      kind,
      relativePath: toPosix(relativePath).replace(/^(\.\.\/)+/, ''),
      origin: 'explicit-config',
      confidence: 'rejected',
      diagnostics: [
        diag('CONFIGURED_PATH_UNSAFE', 'error', 'Configured path failed containment checks.'),
      ],
    });
    return;
  }

  if (!fs.existsSync(contained.absolute)) {
    pushCandidate(out, stats, limits, {
      providerId,
      kind,
      relativePath: contained.relativePosix,
      origin: 'explicit-config',
      confidence: 'rejected',
      diagnostics: [
        diag('CONFIGURED_ARTIFACT_MISSING', 'warning', 'Configured artifact path is missing.'),
      ],
    });
    return;
  }

  let previewResult: ReturnType<typeof readPreview>;
  try {
    previewResult = readPreview(contained.absolute, limits.maxBytesPerFile);
  } catch (error) {
    diagnostics.push(
      diag(
        'CONFIGURED_ARTIFACT_UNREADABLE',
        'error',
        `Cannot read configured artifact: ${contained.relativePosix}`,
        error instanceof Error ? error.message : String(error),
      ),
    );
    return;
  }

  stats.examinedPaths += 1;
  if (previewResult.oversized) {
    stats.rejectedOversized += 1;
    pushCandidate(out, stats, limits, {
      providerId,
      kind,
      relativePath: contained.relativePosix,
      origin: 'explicit-config',
      confidence: 'rejected',
      byteLength: previewResult.byteLength,
      diagnostics: [
        diag('ARTIFACT_OVERSIZED', 'error', 'Configured artifact exceeds maxBytesPerFile.'),
      ],
    });
    return;
  }

  stats.aggregateBytesInspected += previewResult.byteLength;
  if (stats.aggregateBytesInspected > limits.maxAggregateBytes) {
    diagnostics.push(
      diag('AGGREGATE_BYTE_BUDGET', 'warning', 'Aggregate inspected bytes budget exceeded.'),
    );
  }

  const filenameHit =
    detectArtifactByFilename(contained.relativePosix) ??
    ({
      providerId,
      kind,
      confidence: 'medium' as const,
      diagnostics: [
        diag(
          'CONFIGURED_KIND_ASSUMED',
          'info',
          'Configured path used; filename did not match default hints.',
        ),
      ],
    } satisfies DetectionHit);

  const refined = refineConfidenceWithContentHint(
    {
      providerId,
      kind: filenameHit.kind === 'unknown' ? kind : filenameHit.kind,
      confidence: filenameHit.confidence,
      diagnostics: filenameHit.diagnostics,
    },
    previewResult.preview,
  );

  pushCandidate(out, stats, limits, {
    providerId,
    kind: refined.kind,
    relativePath: contained.relativePosix,
    origin: 'explicit-config',
    confidence: refined.confidence === 'rejected' ? 'low' : refined.confidence,
    byteLength: previewResult.byteLength,
    contentFingerprint: previewResult.fingerprint,
    diagnostics: refined.diagnostics,
  });
}

function walkDirectory(
  projectRoot: string,
  absoluteDir: string,
  depth: number,
  limits: DiscoveryLimits,
  out: ArtifactCandidate[],
  stats: MutableStats,
  diagnostics: ProviderDiagnostic[],
): void {
  if (stats.truncatedByPathBudget || stats.truncatedByCandidateBudget) return;
  if (depth > limits.maxDepth) {
    stats.truncatedByDepth = true;
    return;
  }
  if (stats.examinedPaths >= limits.maxExaminedPaths) {
    stats.truncatedByPathBudget = true;
    return;
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absoluteDir, { withFileTypes: true });
  } catch {
    return;
  }

  // Deterministic ordering
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (stats.truncatedByPathBudget || stats.truncatedByCandidateBudget) return;
    if (stats.examinedPaths >= limits.maxExaminedPaths) {
      stats.truncatedByPathBudget = true;
      return;
    }

    const name = entry.name;
    if (name === '.' || name === '..') continue;
    if (entry.isDirectory() && EXCLUDED_DIR_NAMES.has(name)) continue;
    if (name.startsWith('.fssync-') && name.endsWith('.tmp')) continue;

    const absolute = path.join(absoluteDir, name);
    let real: string;
    try {
      // lstat first to detect symlink without following
      const lst = fs.lstatSync(absolute);
      if (lst.isSymbolicLink()) {
        try {
          real = fs.realpathSync(absolute);
        } catch {
          stats.rejectedUnsafePaths += 1;
          continue;
        }
        const rootReal = fs.realpathSync(projectRoot);
        if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
          stats.rejectedUnsafePaths += 1;
          diagnostics.push(
            diag(
              'SYMLINK_ESCAPE',
              'warning',
              `Symlink escape rejected at ${toPosix(path.relative(projectRoot, absolute))}`,
            ),
          );
          continue;
        }
      } else {
        real = absolute;
      }
    } catch {
      continue;
    }

    stats.examinedPaths += 1;

    if (entry.isDirectory() || (fs.existsSync(real) && fs.statSync(real).isDirectory())) {
      walkDirectory(projectRoot, real, depth + 1, limits, out, stats, diagnostics);
      continue;
    }

    if (!fs.existsSync(real) || !fs.statSync(real).isFile()) continue;

    const relativePosix = toPosix(path.relative(projectRoot, real));
    const hit = detectArtifactByFilename(relativePosix);
    if (!hit) continue;

    let previewResult: ReturnType<typeof readPreview>;
    try {
      previewResult = readPreview(real, limits.maxBytesPerFile);
    } catch {
      continue;
    }

    if (previewResult.oversized) {
      stats.rejectedOversized += 1;
      continue;
    }

    if (stats.aggregateBytesInspected + previewResult.byteLength > limits.maxAggregateBytes) {
      diagnostics.push(
        diag('AGGREGATE_BYTE_BUDGET', 'warning', 'Stopping discovery — aggregate byte budget exceeded.'),
      );
      stats.truncatedByPathBudget = true;
      return;
    }
    stats.aggregateBytesInspected += previewResult.byteLength;

    const refined = refineConfidenceWithContentHint(hit, previewResult.preview);
    // Drop weak false-positive XML/JSON that failed content hints hard
    if (
      refined.confidence === 'low' &&
      (refined.kind === 'odata-metadata' || refined.kind === 'openapi-json') &&
      refined.diagnostics.some((d) => d.code.endsWith('_WEAK'))
    ) {
      // Keep as candidate but marked low — tests expect false-positive reporting
    }

    pushCandidate(out, stats, limits, {
      providerId: refined.providerId,
      kind: refined.kind,
      relativePath: relativePosix,
      origin: 'automatic-discovery',
      confidence: refined.confidence,
      byteLength: previewResult.byteLength,
      contentFingerprint: previewResult.fingerprint,
      diagnostics: refined.diagnostics,
    });
  }
}

export interface DiscoveryResult {
  readonly candidates: readonly ArtifactCandidate[];
  readonly stats: DiscoveryStats;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

/**
 * Deterministic, bounded, project-root-contained artifact discovery.
 * Passive: never installs/executes scanners, cds, network, or package scripts.
 */
export function discoverProviderArtifacts(input: {
  readonly projectRoot: string;
  readonly config?: ProviderLifecycleConfig;
  readonly enableAutomaticDiscovery?: boolean;
}): DiscoveryResult {
  const limits = mergeLimits(input.config?.limits);
  const out: ArtifactCandidate[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const stats: MutableStats = {
    examinedPaths: 0,
    candidateCount: 0,
    rejectedUnsafePaths: 0,
    rejectedOversized: 0,
    truncatedByDepth: false,
    truncatedByPathBudget: false,
    truncatedByCandidateBudget: false,
    aggregateBytesInspected: 0,
  };

  const root = path.resolve(input.projectRoot);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    return {
      candidates: [],
      stats: { ...stats, candidateCount: 0 },
      diagnostics: [
        diag('PROJECT_ROOT_MISSING', 'error', 'projectRoot is missing or not a directory.'),
      ],
    };
  }

  const cfg = input.config?.providers;

  for (const p of cfg?.sarif?.artifactPaths ?? []) {
    tryConfiguredPath(root, p, 'sarif', 'sarif', limits, out, stats, diagnostics);
  }
  const csnPaths = [
    ...(cfg?.['sap-csn']?.artifactPath ? [cfg['sap-csn'].artifactPath] : []),
    ...(cfg?.['sap-csn']?.artifactPaths ?? []),
  ];
  for (const p of csnPaths) {
    tryConfiguredPath(root, p, 'sap-csn', 'csn-json', limits, out, stats, diagnostics);
  }
  for (const p of cfg?.['sap-odata']?.artifactPaths ?? []) {
    tryConfiguredPath(root, p, 'sap-odata', 'odata-metadata', limits, out, stats, diagnostics);
  }
  for (const p of cfg?.['openapi-cap']?.artifactPaths ?? []) {
    const kind: ArtifactCandidateKind =
      p.toLowerCase().endsWith('.yaml') || p.toLowerCase().endsWith('.yml')
        ? 'openapi-yaml'
        : 'openapi-json';
    tryConfiguredPath(root, p, 'openapi-cap', kind, limits, out, stats, diagnostics);
  }

  if (input.enableAutomaticDiscovery !== false) {
    const roots = [
      ...DEFAULT_DISCOVERY_ROOTS,
      ...(input.config?.discoveryRoots ?? []),
    ];
    const seen = new Set<string>();
    for (const rel of roots) {
      const contained = resolveContainedPath(root, rel, { allowMissing: true });
      if (!contained) {
        stats.rejectedUnsafePaths += 1;
        continue;
      }
      if (!fs.existsSync(contained.absolute)) continue;
      const real = fs.realpathSync(contained.absolute);
      if (seen.has(real)) continue;
      seen.add(real);
      const st = fs.statSync(real);
      if (st.isDirectory()) {
        walkDirectory(root, real, rel === '.' ? 0 : 1, limits, out, stats, diagnostics);
      } else if (st.isFile()) {
        const relativePosix = contained.relativePosix;
        const hit = detectArtifactByFilename(relativePosix);
        if (!hit) continue;
        stats.examinedPaths += 1;
        try {
          const previewResult = readPreview(real, limits.maxBytesPerFile);
          if (previewResult.oversized) {
            stats.rejectedOversized += 1;
            continue;
          }
          stats.aggregateBytesInspected += previewResult.byteLength;
          const refined = refineConfidenceWithContentHint(hit, previewResult.preview);
          pushCandidate(out, stats, limits, {
            providerId: refined.providerId,
            kind: refined.kind,
            relativePath: relativePosix,
            origin: 'automatic-discovery',
            confidence: refined.confidence,
            byteLength: previewResult.byteLength,
            contentFingerprint: previewResult.fingerprint,
            diagnostics: refined.diagnostics,
          });
        } catch {
          // ignore unreadable
        }
      }
    }
  }

  out.sort((a, b) => {
    const p = a.providerId.localeCompare(b.providerId);
    if (p !== 0) return p;
    const o = a.origin.localeCompare(b.origin);
    if (o !== 0) return o;
    return a.relativePath.localeCompare(b.relativePath);
  });

  return {
    candidates: out,
    stats: {
      examinedPaths: stats.examinedPaths,
      candidateCount: out.length,
      rejectedUnsafePaths: stats.rejectedUnsafePaths,
      rejectedOversized: stats.rejectedOversized,
      truncatedByDepth: stats.truncatedByDepth,
      truncatedByPathBudget: stats.truncatedByPathBudget,
      truncatedByCandidateBudget: stats.truncatedByCandidateBudget,
      aggregateBytesInspected: stats.aggregateBytesInspected,
    },
    diagnostics,
  };
}
