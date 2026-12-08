import fs from 'node:fs';
import path from 'node:path';

/** Default artifact paths — must stay aligned with apps/mcp-server loaders. */
export const DEFAULT_DOCUMENTATION_RELATIVE_PATH = '.fssync/documentation/current.json';
export const DEFAULT_ASSOCIATIONS_RELATIVE_PATH = '.fssync/documentation/associations.json';
export const DEFAULT_TI_RELATIVE_PATH = '.fssync/test-intelligence/current.json';
export const DEFAULT_LIFECYCLE_MANIFEST_RELATIVE_PATH = '.fssync/lifecycle/manifest.json';

/** Derived task artifacts are optional and never written by standard refresh. */
export const OPTIONAL_IMPACT_RELATIVE_PATH = '.fssync/test-intelligence/impact-latest.json';
export const OPTIONAL_GAP_RELATIVE_PATH = '.fssync/test-intelligence/gaps-latest.json';
export const OPTIONAL_PLAN_RELATIVE_PATH = '.fssync/test-intelligence/plan-latest.json';
export const OPTIONAL_GENERATION_RELATIVE_PATH = '.fssync/test-intelligence/generation-latest.json';
export const OPTIONAL_EXECUTION_RELATIVE_PATH = '.fssync/test-execution/latest.json';

export const CONTROLLED_EXECUTION_PUBLIC_ALPHA = 'DISABLED_FOR_PUBLIC_ALPHA' as const;

function assertNoNullByte(value: string, label: string): void {
  if (value.includes('\0')) {
    throw new Error(`${label} contains a null byte.`);
  }
}

/** True when `candidate` is `root` or a path strictly under `root` (string containment after resolve). */
export function isPathInsideRoot(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  return (
    resolvedCandidate === resolvedRoot ||
    resolvedCandidate.startsWith(resolvedRoot + path.sep)
  );
}

/**
 * Resolve a project-relative or absolute path and require it to stay under project root.
 * Also rejects symlink escapes by realpath-checking the nearest existing ancestor.
 */
export function resolveContainedPath(
  projectRoot: string,
  relativeOrAbsolute: string,
  label: string,
): string {
  assertNoNullByte(relativeOrAbsolute, label);
  const root = path.resolve(projectRoot);
  const candidate = path.isAbsolute(relativeOrAbsolute)
    ? path.resolve(relativeOrAbsolute)
    : path.resolve(root, relativeOrAbsolute);
  if (!isPathInsideRoot(root, candidate)) {
    throw new Error(
      `${label} escapes project root (paths must resolve under --project). Received: ${relativeOrAbsolute}`,
    );
  }

  let rootReal: string;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    rootReal = root;
  }

  let probe = candidate;
  for (;;) {
    try {
      const real = fs.realpathSync(probe);
      if (!isPathInsideRoot(rootReal, real)) {
        throw new Error(
          `${label} resolves outside project root via symlink or mount. Received: ${relativeOrAbsolute}`,
        );
      }
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        const parent = path.dirname(probe);
        if (parent === probe) break;
        probe = parent;
        continue;
      }
      if (error instanceof Error && error.message.includes('outside project root')) {
        throw error;
      }
      if (code === 'ELOOP') {
        throw new Error(`${label} encounters a cyclic symlink. Received: ${relativeOrAbsolute}`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  return candidate;
}

export function resolveUnderProject(
  projectRoot: string,
  relativeOrAbsolute: string | undefined,
  fallbackRelative: string,
  label: string,
): string {
  const chosen = relativeOrAbsolute ?? fallbackRelative;
  return resolveContainedPath(projectRoot, chosen, label);
}

export function toProjectRelative(projectRoot: string, absolutePath: string): string {
  const rel = path.relative(path.resolve(projectRoot), path.resolve(absolutePath));
  return rel.split(path.sep).join('/');
}
