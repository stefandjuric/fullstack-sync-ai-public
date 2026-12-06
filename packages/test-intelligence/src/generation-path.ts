import path from 'node:path';

const FORBIDDEN_BASENAMES = new Set([
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  '.env',
  '.env.local',
  'credentials.json',
  'appsettings.json',
  'appsettings.Development.json',
]);

const FORBIDDEN_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.github',
  '.cursor',
  'dist',
  'bin',
  'obj',
]);

/**
 * Validate proposed project-relative paths for generation proposals.
 * Rejects absolute paths, traversal, dependency/config/CI/credential targets.
 */
export function assessProposedPath(projectRelativePath: string | undefined): {
  readonly accepted: boolean;
  readonly reason?: string;
} {
  if (!projectRelativePath) {
    return { accepted: false, reason: 'No candidate target path supplied' };
  }
  if (path.isAbsolute(projectRelativePath)) {
    return { accepted: false, reason: 'Absolute target paths are rejected' };
  }
  const normalized = projectRelativePath.replace(/\\/g, '/');
  if (normalized.includes('\0')) {
    return { accepted: false, reason: 'Null byte in path' };
  }
  if (normalized.startsWith('../') || normalized.includes('/../') || normalized === '..') {
    return { accepted: false, reason: 'Path traversal rejected' };
  }
  const parts = normalized.split('/').filter(Boolean);
  for (const part of parts) {
    if (FORBIDDEN_SEGMENTS.has(part)) {
      return { accepted: false, reason: `Forbidden path segment: ${part}` };
    }
  }
  const base = parts[parts.length - 1] ?? '';
  if (FORBIDDEN_BASENAMES.has(base)) {
    return { accepted: false, reason: `Forbidden target basename: ${base}` };
  }
  if (/\.(yml|yaml|sh|ps1|bat|cmd)$/i.test(base) && /(ci|workflow|pipeline)/i.test(normalized)) {
    return { accepted: false, reason: 'CI / workflow configuration modification rejected' };
  }
  // Application source (non-test) modification is rejected for generation proposals.
  if (
    !/\.(test|spec)\.[tj]sx?$/i.test(base) &&
    !/\.Tests?\.cs$/i.test(base) &&
    !/Tests?\.cs$/i.test(base) &&
    !normalized.includes('/__tests__/') &&
    !normalized.includes('/tests/') &&
    !normalized.includes('.Tests/')
  ) {
    // Allow only explicit test-like paths; otherwise reject application source edits.
    if (/\.(ts|tsx|js|jsx|cs)$/i.test(base)) {
      return {
        accepted: false,
        reason: 'Application source modification rejected — generation may only propose test files',
      };
    }
  }
  return { accepted: true };
}

export function contentHash(content: string): string {
  // Deterministic non-crypto fingerprint for base-content checks (not a security hash).
  let h = 2166136261;
  for (let i = 0; i < content.length; i += 1) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv1a:${(h >>> 0).toString(16)}`;
}
