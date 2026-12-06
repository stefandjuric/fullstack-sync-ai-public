import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_COPY_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  'credentials.json',
  'id_rsa',
  'id_ed25519',
  '.git-credentials',
  'appsettings.Production.json',
]);

const FORBIDDEN_COPY_SEGMENTS = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.azure',
  '.config',
  'node_modules',
]);

export function assessRelativePath(projectRelativePath: string): {
  readonly accepted: boolean;
  readonly reason?: string;
} {
  if (!projectRelativePath) {
    return { accepted: false, reason: 'Empty path' };
  }
  if (path.isAbsolute(projectRelativePath)) {
    return { accepted: false, reason: 'Absolute paths rejected' };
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
    if (FORBIDDEN_COPY_SEGMENTS.has(part)) {
      return { accepted: false, reason: `Forbidden segment: ${part}` };
    }
  }
  const base = parts[parts.length - 1] ?? '';
  if (FORBIDDEN_COPY_BASENAMES.has(base)) {
    return { accepted: false, reason: `Forbidden basename: ${base}` };
  }
  return { accepted: true };
}

export function resolveInsideRoot(
  root: string,
  projectRelativePath: string,
): { readonly ok: true; readonly absolute: string } | { readonly ok: false; readonly reason: string } {
  const pathCheck = assessRelativePath(projectRelativePath);
  if (!pathCheck.accepted) {
    return { ok: false, reason: pathCheck.reason ?? 'Invalid path' };
  }
  const rootResolved = path.resolve(root);
  const absolute = path.resolve(rootResolved, projectRelativePath);
  if (absolute !== rootResolved && !absolute.startsWith(rootResolved + path.sep)) {
    return { ok: false, reason: 'Resolved path escapes root' };
  }
  return { ok: true, absolute };
}

export function detectSymlinkEscape(
  absolutePath: string,
  allowedRoots: readonly string[],
): { readonly escaped: boolean; readonly reason?: string } {
  let real: string;
  try {
    real = fs.realpathSync(absolutePath);
  } catch {
    // Dangling or missing — check parent chain if present
    try {
      real = fs.realpathSync(path.dirname(absolutePath));
    } catch {
      return { escaped: false };
    }
  }
  const allowed = allowedRoots.map((r) => path.resolve(r));
  const inside = allowed.some((root) => real === root || real.startsWith(root + path.sep));
  if (!inside) {
    return { escaped: true, reason: `Symlink/realpath escapes allowed roots: ${real}` };
  }
  return { escaped: false };
}

export function isApplicationSourcePath(projectRelativePath: string): boolean {
  const base = path.basename(projectRelativePath);
  const normalized = projectRelativePath.replace(/\\/g, '/');
  if (/\.(test|spec)\.[tj]sx?$/i.test(base)) return false;
  if (/\.Tests?\.cs$/i.test(base) || /Tests?\.cs$/i.test(base)) return false;
  if (normalized.includes('/__tests__/') || normalized.includes('/tests/')) return false;
  if (normalized.includes('.Tests/')) return false;
  return /\.(ts|tsx|js|jsx|cs)$/i.test(base);
}
