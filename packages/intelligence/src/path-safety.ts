import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface ContainedPath {
  readonly absolute: string;
  readonly relativePosix: string;
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/** Decode a limited set of percent-encodings used in path traversal attempts. */
export function decodePathTraversalTricks(input: string): string {
  return input
    .replace(/%2e/gi, '.')
    .replace(/%2f/gi, '/')
    .replace(/%5c/gi, '/')
    .replace(/\\/g, '/');
}

export function isRemoteUri(uri: string): boolean {
  return /^(https?|ftp|ftps):\/\//i.test(uri.trim());
}

export function isUnsupportedScheme(uri: string): boolean {
  const trimmed = uri.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return !/^(file:|about:blank)/i.test(trimmed) && !path.isAbsolute(trimmed);
  }
  return false;
}

/**
 * Resolve a candidate path under projectRoot. Rejects escapes, symlink escapes,
 * and remote URIs. Returns null when unsafe.
 */
export function resolveContainedPath(
  projectRoot: string,
  candidate: string,
  options?: {
    readonly allowMissing?: boolean;
  },
): ContainedPath | null {
  const root = path.resolve(projectRoot);
  const decoded = decodePathTraversalTricks(candidate.trim());

  if (isRemoteUri(decoded)) {
    return null;
  }

  let withoutScheme = decoded;
  if (/^file:/i.test(decoded)) {
    try {
      withoutScheme = fileUrlToPathSafe(decoded);
    } catch {
      return null;
    }
  }

  if (isUnsupportedScheme(withoutScheme) && !path.isAbsolute(withoutScheme) && !withoutScheme.startsWith('.')) {
    // bare relative ok; schemes other than file already rejected above via isRemoteUri /
    // remaining schemes like data: 
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(withoutScheme)) {
      return null;
    }
  }

  const absolute = path.resolve(root, withoutScheme);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    return null;
  }

  if (!options?.allowMissing) {
    let real: string;
    try {
      real = fs.realpathSync(absolute);
    } catch {
      return null;
    }
    const realRoot = fs.realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      return null;
    }
    return {
      absolute: real,
      relativePosix: toPosix(path.relative(realRoot, real)),
    };
  }

  // For allowMissing, still reject if an existing symlink parent escapes.
  try {
    if (fs.existsSync(absolute)) {
      const real = fs.realpathSync(absolute);
      const realRoot = fs.realpathSync(root);
      if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
        return null;
      }
      return {
        absolute: real,
        relativePosix: toPosix(path.relative(realRoot, real)),
      };
    }
  } catch {
    return null;
  }

  return {
    absolute,
    relativePosix: toPosix(path.relative(root, absolute)),
  };
}

function fileUrlToPathSafe(fileUrl: string): string {
  // Avoid import from 'node:url' fileURLToPath for non-file; validate first.
  if (!/^file:/i.test(fileUrl)) {
    throw new Error('not a file URL');
  }
  // Use WHATWG parsing carefully
  const url = new URL(fileUrl);
  if (url.protocol !== 'file:') {
    throw new Error('not a file URL');
  }
  // On POSIX, URL pathname is the path
  let pathname = decodeURIComponent(url.pathname);
  // Windows file URLs may appear; keep POSIX-oriented for this project.
  if (/^\/[A-Za-z]:\//.test(pathname)) {
    pathname = pathname.slice(1);
  }
  return pathname;
}

export function assertWritePathInsideRoot(filePath: string, rootDir: string): string {
  const absolute = path.resolve(filePath);
  const root = path.resolve(rootDir);
  if (absolute !== root && !absolute.startsWith(root + path.sep)) {
    throw new Error(`Refusing to write intelligence artifact outside rootDir: ${absolute}`);
  }
  return absolute;
}

export function projectRelativePosix(projectRoot: string, absolutePath: string): string {
  return toPosix(path.relative(path.resolve(projectRoot), path.resolve(absolutePath)));
}

export function localFileUri(projectRoot: string, relativePosix: string): string {
  return pathToFileURL(path.resolve(projectRoot, relativePosix)).href;
}
