import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { SourceProvenance, WorkingTreeProvenance } from './types.ts';
import { normalizeRelative } from './paths.ts';

function git(repoRoot: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function readGitIdentity(repoRoot: string): {
  head: string;
  branch: string | null;
  dirty: boolean;
} {
  const head = git(repoRoot, ['rev-parse', 'HEAD']).trim();
  let branch: string | null;
  try {
    branch = git(repoRoot, ['branch', '--show-current']).trim() || null;
  } catch {
    branch = null;
  }
  const dirty = git(repoRoot, ['status', '--porcelain']).trim().length > 0;
  return { head, branch, dirty };
}

export function collectProvenanceMap(repoRoot: string): {
  map: Map<string, SourceProvenance>;
  summary: WorkingTreeProvenance;
  ignoredPaths: Set<string>;
} {
  const identity = readGitIdentity(repoRoot);
  const tracked = new Set(
    git(repoRoot, ['ls-files', '-z'])
      .split('\0')
      .filter(Boolean)
      .map(normalizeRelative),
  );
  const modified = new Set(
    git(repoRoot, ['diff', '--name-only', 'HEAD', '-z'])
      .split('\0')
      .filter(Boolean)
      .map(normalizeRelative),
  );
  // Also include staged modifications
  for (const p of git(repoRoot, ['diff', '--name-only', '--cached', '-z'])
    .split('\0')
    .filter(Boolean)
    .map(normalizeRelative)) {
    modified.add(p);
  }
  const untracked = new Set(
    git(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z'])
      .split('\0')
      .filter(Boolean)
      .map(normalizeRelative),
  );

  const map = new Map<string, SourceProvenance>();
  for (const p of tracked) {
    map.set(p, modified.has(p) ? 'TRACKED_MODIFIED' : 'TRACKED_COMMITTED');
  }
  for (const p of untracked) {
    if (!map.has(p)) map.set(p, 'UNTRACKED_ELIGIBLE');
  }

  // Detect ignored paths that exist on disk under common private roots (for exclusion reporting)
  const ignoredPaths = new Set<string>();
  const probeRoots = ['.local', 'node_modules', '.git'];
  for (const root of probeRoots) {
    const abs = path.join(repoRoot, root);
    if (!fs.existsSync(abs)) continue;
    ignoredPaths.add(normalizeRelative(root));
  }

  const summary: WorkingTreeProvenance = {
    head: identity.head,
    branch: identity.branch,
    dirty: identity.dirty,
    trackedCommittedCount: [...map.values()].filter((v) => v === 'TRACKED_COMMITTED').length,
    trackedModifiedCount: [...map.values()].filter((v) => v === 'TRACKED_MODIFIED').length,
    untrackedEligibleCount: [...map.values()].filter((v) => v === 'UNTRACKED_ELIGIBLE').length,
    ignoredSkippedCount: ignoredPaths.size,
  };

  return { map, summary, ignoredPaths };
}

export function sourceIntegrityFingerprint(repoRoot: string): string {
  // Porcelain status + HEAD: detects accidental mutations without writing anything.
  const head = git(repoRoot, ['rev-parse', 'HEAD']).trim();
  const status = git(repoRoot, ['status', '--porcelain', '-uall']);
  return `${head}\n${status}`;
}
