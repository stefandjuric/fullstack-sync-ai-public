import type { FileClassification, ReleaseExportPolicy, SourceProvenance } from './types.ts';
import { basenameOf, extensionOf, matchGlob, normalizeRelative, pathUnderPrefix } from './paths.ts';

export interface ClassificationResult {
  readonly classification: FileClassification;
  readonly include: boolean;
  readonly exclusionReason?: string;
  readonly reviewRequired: boolean;
  readonly allowedByPolicy: boolean;
}

function matchesAnyGlob(relativePath: string, patterns: readonly string[]): boolean {
  let included = false;
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) {
      if (matchGlob(relativePath, pattern.slice(1))) included = false;
      continue;
    }
    if (matchGlob(relativePath, pattern)) included = true;
  }
  return included;
}

function isExplicitlyExcluded(relativePath: string, policy: ReleaseExportPolicy): string | null {
  const p = normalizeRelative(relativePath);
  for (const dir of policy.excludedDirectories) {
    if (pathUnderPrefix(p, dir) || p === dir) return `excluded directory: ${dir}`;
  }
  for (const prefix of policy.excludedDirectoryPrefixes) {
    if (p.startsWith(normalizeRelative(prefix)) || p.startsWith(prefix)) {
      return `excluded prefix: ${prefix}`;
    }
  }
  if (matchesAnyGlob(p, policy.excludedFilePatterns)) {
    return 'excluded file pattern';
  }
  const markers = policy.privateProjectMarkers.map((m) => m.toLowerCase());
  const lower = p.toLowerCase();
  if (markers.some((m) => lower.includes(m))) {
    return 'private project marker in path';
  }
  return null;
}

function isAllowlistedPath(relativePath: string, policy: ReleaseExportPolicy): {
  allowed: boolean;
  classification: FileClassification;
} {
  const p = normalizeRelative(relativePath);

  if (policy.allowedRootFiles.includes(p) || policy.allowedPackageManifests.includes(p)) {
    return { allowed: true, classification: 'PUBLIC_BUILD_INPUT' };
  }
  if (policy.allowedBuildConfiguration.includes(p) || policy.allowedReleaseMetadata.includes(p)) {
    return { allowed: true, classification: 'PUBLIC_BUILD_INPUT' };
  }
  for (const dir of policy.allowedSourceDirectories) {
    if (pathUnderPrefix(p, dir)) {
      // docs package examples with private markers already excluded by pattern
      if (p.includes('/examples/') && /synprivx|synprivy|synprivx|synprivy/i.test(p)) {
        return { allowed: false, classification: 'PRIVATE_PROJECT_MATERIAL' };
      }
      if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(p) || p.endsWith('.test.ts') || p.endsWith('.test.js')) {
        return { allowed: true, classification: 'PUBLIC_TEST' };
      }
      return { allowed: true, classification: 'PUBLIC_SOURCE' };
    }
  }
  for (const dir of policy.allowedTestDirectories) {
    if (pathUnderPrefix(p, dir) || p === dir) {
      return { allowed: true, classification: 'PUBLIC_TEST' };
    }
  }
  for (const dir of policy.allowedSyntheticFixtures) {
    if (pathUnderPrefix(p, dir) || p === dir) {
      return { allowed: true, classification: 'PUBLIC_SYNTHETIC_FIXTURE' };
    }
  }
  for (const entry of policy.allowedPublicDocumentation) {
    if (p === entry || pathUnderPrefix(p, entry)) {
      return { allowed: true, classification: 'PUBLIC_DOCUMENTATION' };
    }
  }
  for (const entry of policy.allowedPublicExamples) {
    if (p === entry || pathUnderPrefix(p, entry)) {
      return { allowed: true, classification: 'PUBLIC_SOURCE' };
    }
  }

  // Known internal docs that must not silently enter
  if (p.startsWith('docs/iterations/') || p.startsWith('docs/benchmarks/') || p.startsWith('docs/roadmap/')) {
    return { allowed: false, classification: 'INTERNAL_DOCUMENTATION' };
  }
  if (p.startsWith('scripts/')) {
    return { allowed: false, classification: 'PRIVATE_EVALUATION' };
  }
  if (p.startsWith('fixtures/')) {
    return { allowed: false, classification: 'UNKNOWN' };
  }

  return { allowed: false, classification: 'UNKNOWN' };
}

function extensionAllowed(relativePath: string, policy: ReleaseExportPolicy): boolean {
  const base = basenameOf(relativePath);
  const ext = extensionOf(relativePath);
  if (!ext) {
    return policy.allowedExtensionlessBasenames.some((b) => base === b || base.startsWith(`${b}.`));
  }
  // dotfiles like .gitignore
  if (base.startsWith('.') && policy.allowedBuildConfiguration.some((f) => f.endsWith(base) || f === base)) {
    return true;
  }
  if (base === '.gitignore' || base === '.prettierignore' || base === '.env.example') return true;
  return policy.allowedTextExtensions.includes(ext);
}

export function classifyPath(
  relativePath: string,
  provenance: SourceProvenance,
  policy: ReleaseExportPolicy,
): ClassificationResult {
  const p = normalizeRelative(relativePath);

  if (provenance === 'IGNORED') {
    return {
      classification: 'GENERATED_ARTIFACT',
      include: false,
      exclusionReason: 'ignored content',
      reviewRequired: false,
      allowedByPolicy: false,
    };
  }

  const excluded = isExplicitlyExcluded(p, policy);
  if (excluded) {
    const classification: FileClassification =
      excluded.includes('private project') || /synprivx|synprivy|synprivx|synprivy/i.test(p)
        ? 'PRIVATE_PROJECT_MATERIAL'
        : excluded.includes('.local')
          ? 'PRIVATE_EVALUATION'
          : excluded.includes('.git')
            ? 'GENERATED_ARTIFACT'
            : /env|credential|secret|\.pem|\.key/i.test(excluded + p)
              ? 'SENSITIVE_OR_REVIEW_REQUIRED'
              : pathUnderPrefix(p, 'docs')
                ? 'INTERNAL_DOCUMENTATION'
                : 'PRIVATE_EVALUATION';
    return {
      classification,
      include: false,
      exclusionReason: excluded,
      reviewRequired: classification === 'SENSITIVE_OR_REVIEW_REQUIRED' || classification === 'PRIVATE_PROJECT_MATERIAL',
      allowedByPolicy: false,
    };
  }

  const allow = isAllowlistedPath(p, policy);
  if (!allow.allowed) {
    return {
      classification: allow.classification,
      include: false,
      exclusionReason:
        allow.classification === 'UNKNOWN'
          ? 'unknown content not on allowlist'
          : `classified ${allow.classification} — not eligible for automatic export`,
      reviewRequired:
        allow.classification === 'UNKNOWN' ||
        allow.classification === 'INTERNAL_DOCUMENTATION' ||
        allow.classification === 'PRIVATE_EVALUATION',
      allowedByPolicy: false,
    };
  }

  if (!extensionAllowed(p, policy)) {
    return {
      classification: 'SENSITIVE_OR_REVIEW_REQUIRED',
      include: false,
      exclusionReason: 'unsupported or unreviewed file type',
      reviewRequired: true,
      allowedByPolicy: false,
    };
  }

  // Untracked files only when explicitly allowlisted
  if (provenance === 'UNTRACKED_ELIGIBLE' && !allow.allowed) {
    return {
      classification: 'UNKNOWN',
      include: false,
      exclusionReason: 'untracked and not explicitly eligible',
      reviewRequired: true,
      allowedByPolicy: false,
    };
  }

  if (provenance === 'UNKNOWN') {
    return {
      classification: 'UNKNOWN',
      include: false,
      exclusionReason: 'unknown provenance',
      reviewRequired: true,
      allowedByPolicy: false,
    };
  }

  return {
    classification: allow.classification,
    include: true,
    reviewRequired: false,
    allowedByPolicy: true,
  };
}

export function isFixturePath(relativePath: string): boolean {
  return normalizeRelative(relativePath).startsWith('fixtures/');
}
