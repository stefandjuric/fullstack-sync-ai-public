import fs from 'node:fs';
import path from 'node:path';

export function normalizeRelative(input: string): string {
  return input.replaceAll('\\', '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
}

export function isAbsolutePath(input: string): boolean {
  return path.isAbsolute(input) || /^[A-Za-z]:[\\/]/.test(input);
}

export function assertRelativeSafe(relativePath: string): { ok: true; normalized: string } | { ok: false; reason: string } {
  if (!relativePath) return { ok: false, reason: 'Empty path' };
  if (isAbsolutePath(relativePath)) return { ok: false, reason: 'Absolute paths rejected' };
  if (relativePath.includes('\0')) return { ok: false, reason: 'Null byte in path' };
  const normalized = normalizeRelative(relativePath);
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    return { ok: false, reason: 'Path traversal rejected' };
  }
  if (normalized.split('/').includes('.git')) {
    return { ok: false, reason: 'Forbidden .git segment' };
  }
  return { ok: true, normalized };
}

export function resolveInsideRoot(
  root: string,
  relativePath: string,
): { ok: true; absolute: string; normalized: string } | { ok: false; reason: string } {
  const check = assertRelativeSafe(relativePath);
  if (!check.ok) return check;
  const rootResolved = path.resolve(root);
  const absolute = path.resolve(rootResolved, check.normalized);
  if (absolute !== rootResolved && !absolute.startsWith(rootResolved + path.sep)) {
    return { ok: false, reason: 'Resolved path escapes root' };
  }
  return { ok: true, absolute, normalized: check.normalized };
}

export function detectSymlinkEscape(
  absolutePath: string,
  allowedRoots: readonly string[],
): { escaped: boolean; reason?: string } {
  let real: string;
  try {
    real = fs.realpathSync(absolutePath);
  } catch {
    try {
      real = fs.realpathSync(path.dirname(absolutePath));
    } catch {
      return { escaped: true, reason: 'Dangling or unreadable symlink' };
    }
  }
  const allowed = allowedRoots.map((r) => path.resolve(r));
  const inside = allowed.some((root) => real === root || real.startsWith(root + path.sep));
  if (!inside) {
    return { escaped: true, reason: 'Symlink escapes allowed roots' };
  }
  return { escaped: false };
}

export function hasCaseInsensitiveCollision(paths: readonly string[]): string | null {
  const seen = new Map<string, string>();
  for (const p of paths) {
    const key = p.toLowerCase();
    const prior = seen.get(key);
    if (prior && prior !== p) return `${prior} vs ${p}`;
    seen.set(key, p);
  }
  return null;
}

export function extensionOf(relativePath: string): string {
  const base = path.posix.basename(normalizeRelative(relativePath));
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return '';
  return base.slice(idx).toLowerCase();
}

export function basenameOf(relativePath: string): string {
  return path.posix.basename(normalizeRelative(relativePath));
}

/** Simple glob: supports **, *, and leading ! negation handled by caller. */
export function matchGlob(relativePath: string, pattern: string): boolean {
  const pathNorm = normalizeRelative(relativePath);
  const pat = normalizeRelative(pattern);
  const regex = globToRegExp(pat);
  return regex.test(pathNorm);
}

function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i]!;
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
    } else if (c === '*') {
      out += '[^/]*';
    } else if (c === '?') {
      out += '[^/]';
    } else if ('+|(){}^$'.includes(c)) {
      out += `\\${c}`;
    } else if (c === '.') {
      out += '\\.';
    } else {
      out += c;
    }
  }
  out += '$';
  return new RegExp(out, 'i');
}

export function pathUnderPrefix(relativePath: string, prefix: string): boolean {
  const p = normalizeRelative(relativePath);
  const pre = normalizeRelative(prefix);
  return p === pre || p.startsWith(`${pre}/`);
}
