import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_MAX_SOURCE_FILE_BYTES = 512 * 1024;
export const DEFAULT_MAX_TOTAL_SOURCE_BYTES = 2 * 1024 * 1024;

export type SourceReadStatus =
  | 'ok'
  | 'stale'
  | 'missing'
  | 'rejected-path'
  | 'rejected-sensitive'
  | 'rejected-binary'
  | 'rejected-size-limit'
  | 'unavailable';

export interface SourceFileReadResult {
  status: SourceReadStatus;
  /** Present only when `status === 'ok'`. 1-based line N is `lines[N - 1]`. */
  lines?: readonly string[];
  /** Safe, redacted explanation when `status !== 'ok'`. */
  reason?: string;
}

/**
 * Bounded, read-only source file provider injected into `@fssync/context`.
 * Implementations outside `@fssync/context` handle filesystem access, path safety,
 * and snapshot freshness verification.
 */
export interface SourceSnippetProvider {
  readFile(projectRelativePath: string): SourceFileReadResult;
}

export interface ProjectSourceProviderOptions {
  /** Absolute path to the configured project root. */
  projectRoot: string;
  /**
   * Expected SHA-256 hex digests of analyzed source files keyed by project-relative POSIX path.
   * When provided (or when `requireFreshHash` is true, the default), any missing or mismatched
   * hash fails closed with status `'stale'`.
   */
  fileHashes?: Readonly<Record<string, string>>;
  /**
   * Require a matching SHA-256 entry in `fileHashes` before returning source text.
   * Defaults to `true` so stale AST coordinates are never applied to modified files.
   */
  requireFreshHash?: boolean;
  /** Maximum readable bytes for a single file (default 512 KiB). */
  maxFileBytes?: number;
  /** Maximum cumulative bytes read across all files for one provider instance (default 2 MiB). */
  maxTotalBytes?: number;
}

const SENSITIVE_BASENAMES = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  'id_rsa',
  'id_ed25519',
  'id_ecdsa',
  'id_dsa',
  'credentials.json',
  'secrets.json',
]);

const SENSITIVE_SUFFIXES = ['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.kdbx'];

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Creates a safe, read-only, bounded source provider rooted at `projectRoot`.
 *
 * Safety guarantees:
 * - Accepts only normalized project-relative POSIX paths (no traversal, NUL, or absolute paths).
 * - Resolves `realpathSync` and rejects any symlink escaping `projectRoot`.
 * - Reads regular files only (rejects directories, FIFOs, sockets, devices).
 * - Rejects sensitive filenames (`.env*` except `.env.example`, private keys, credentials, `.git/`).
 * - Rejects binary or invalid UTF-8 content.
 * - Enforces per-file and cumulative byte limits and caches per-file results for the call.
 * - Verifies SHA-256 content freshness against `fileHashes` and fails closed with `'stale'`.
 */
export function createProjectSourceProvider(
  options: ProjectSourceProviderOptions,
): SourceSnippetProvider {
  const requireFreshHash = options.requireFreshHash ?? true;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_SOURCE_FILE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_SOURCE_BYTES;

  let realProjectRoot: string | null = null;
  try {
    realProjectRoot = fs.realpathSync(path.resolve(options.projectRoot));
  } catch {
    realProjectRoot = null;
  }

  const cache = new Map<string, SourceFileReadResult>();
  let totalBytesRead = 0;

  return {
    readFile(projectRelativePath: string): SourceFileReadResult {
      const cached = cache.get(projectRelativePath);
      if (cached) return cached;

      const result = readSafely(projectRelativePath);
      cache.set(projectRelativePath, result);
      return result;
    },
  };

  function readSafely(projectRelativePath: string): SourceFileReadResult {
    if (realProjectRoot === null) {
      return { status: 'unavailable', reason: 'Project root is unavailable.' };
    }

    const normalized = normalizeRelativePosixPath(projectRelativePath);
    if (normalized === null) {
      return {
        status: 'rejected-path',
        reason: 'Path must be a clean project-relative path without traversal.',
      };
    }

    if (isSensitiveRelativePath(normalized)) {
      return {
        status: 'rejected-sensitive',
        reason: 'Sensitive file is excluded from source snippet extraction.',
      };
    }

    const candidate = path.resolve(realProjectRoot, normalized);
    if (!isStrictlyInside(realProjectRoot, candidate)) {
      return {
        status: 'rejected-path',
        reason: 'Resolved path escapes the configured project root.',
      };
    }

    let lstat: fs.Stats;
    try {
      lstat = fs.lstatSync(candidate);
    } catch {
      return { status: 'missing', reason: 'Source file does not exist.' };
    }

    let realFile: string;
    try {
      realFile = fs.realpathSync(candidate);
    } catch {
      return { status: 'missing', reason: 'Source file target cannot be resolved.' };
    }

    if (!isStrictlyInside(realProjectRoot, realFile)) {
      return {
        status: 'rejected-path',
        reason: 'Symlink target escapes the configured project root.',
      };
    }

    let stat: fs.Stats;
    try {
      stat = lstat.isSymbolicLink() ? fs.statSync(realFile) : lstat;
    } catch {
      return { status: 'missing', reason: 'Source file cannot be inspected.' };
    }

    if (!stat.isFile()) {
      return { status: 'rejected-path', reason: 'Target is not a regular file.' };
    }

    const allowedBytes = Math.min(maxFileBytes, maxTotalBytes - totalBytesRead);
    if (allowedBytes < 0 || stat.size > allowedBytes) {
      return {
        status: 'rejected-size-limit',
        reason:
          stat.size > maxFileBytes
            ? `File size (${stat.size} bytes) exceeds per-file snippet limit (${maxFileBytes} bytes).`
            : `Cumulative source read limit (${maxTotalBytes} bytes) exceeded.`,
      };
    }

    const openFlags =
      fs.constants.O_RDONLY |
      (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0) |
      (typeof fs.constants.O_NONBLOCK === 'number' ? fs.constants.O_NONBLOCK : 0);

    let buffer: Buffer;
    try {
      // Open with O_RDONLY | O_NOFOLLOW | O_NONBLOCK so symlink swaps fail atomically (ELOOP)
      // and special files like FIFOs never block the process before fstat validation.
      const fd = fs.openSync(realFile, openFlags);
      try {
        const fstat = fs.fstatSync(fd);
        if (!fstat.isFile()) {
          return { status: 'rejected-path', reason: 'Target is not a regular file.' };
        }
        if (fstat.dev !== stat.dev || fstat.ino !== stat.ino) {
          return {
            status: 'unavailable',
            reason: 'Source file identity changed between validation and open.',
          };
        }
        if (fstat.size > allowedBytes) {
          return {
            status: 'rejected-size-limit',
            reason: 'File size exceeds configured snippet read limits.',
          };
        }
        const bounded = readBoundedFd(fd, allowedBytes);
        if (bounded === null) {
          return {
            status: 'rejected-size-limit',
            reason: 'File grew beyond configured snippet read limits while reading.',
          };
        }
        buffer = bounded;
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ELOOP') {
        return {
          status: 'rejected-path',
          reason: 'Symlink replacement detected while opening source file.',
        };
      }
      if (code === 'ENOENT') {
        return { status: 'missing', reason: 'Source file no longer exists.' };
      }
      return { status: 'unavailable', reason: 'Source file could not be read.' };
    }

    totalBytesRead += buffer.length;

    if (isBinaryBuffer(buffer)) {
      return {
        status: 'rejected-binary',
        reason: 'Binary or non-UTF-8 content is excluded from source snippets.',
      };
    }

    let text: string;
    try {
      text = utf8Decoder.decode(buffer);
    } catch {
      return {
        status: 'rejected-binary',
        reason: 'Non-UTF-8 content is excluded from source snippets.',
      };
    }

    // Verify snapshot freshness before ever returning lines for AST coordinates.
    if (requireFreshHash || options.fileHashes !== undefined) {
      const expectedHash = options.fileHashes?.[normalized];
      if (!expectedHash) {
        return {
          status: 'stale',
          reason: 'No analyzed snapshot hash is recorded for this file.',
        };
      }
      const actualHash = createHash('sha256').update(buffer).digest('hex');
      if (actualHash !== expectedHash) {
        return {
          status: 'stale',
          reason: 'Source file content changed since the dependency graph was analyzed.',
        };
      }
    }

    // Preserve exact 1-based line mapping across LF and CRLF files.
    const lines = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
    return { status: 'ok', lines };
  }
}

function normalizeRelativePosixPath(input: string): string | null {
  if (typeof input !== 'string' || input.length === 0 || input.includes('\0')) return null;
  const posix = input.replaceAll('\\', '/');
  if (posix.startsWith('/') || /^[A-Za-z]:\//.test(posix)) return null;
  const segments = posix.split('/');
  if (segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')) return null;
  return posix;
}

function isStrictlyInside(rootRealPath: string, candidatePath: string): boolean {
  const prefix = rootRealPath.endsWith(path.sep) ? rootRealPath : `${rootRealPath}${path.sep}`;
  return candidatePath.startsWith(prefix);
}

function isSensitiveRelativePath(normalizedPosix: string): boolean {
  const segments = normalizedPosix.split('/');
  if (segments.some((seg) => seg.toLowerCase() === '.git')) return true;
  const base = (segments[segments.length - 1] ?? '').toLowerCase();
  if (SENSITIVE_BASENAMES.has(base)) return true;
  if (base.startsWith('.env.') && base !== '.env.example') return true;
  if (SENSITIVE_SUFFIXES.some((suffix) => base.endsWith(suffix))) return true;
  if (base.includes('secret') || base.includes('credential')) return true;
  return false;
}

function isBinaryBuffer(buffer: Buffer): boolean {
  const sampleLen = Math.min(buffer.length, 8192);
  let suspiciousControls = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const byte = buffer[i]!;
    if (byte === 0) return true;
    // Count non-whitespace ASCII control bytes (0x01..0x08, 0x0E..0x1F).
    if ((byte < 0x09) || (byte > 0x0d && byte < 0x20)) {
      suspiciousControls += 1;
    }
  }
  return sampleLen > 0 && suspiciousControls / sampleLen > 0.1;
}

const READ_CHUNK_BYTES = 64 * 1024;

/**
 * Reads at most `maxBytes` from `fd` in bounded chunks.
 * Returns `null` if the underlying file produces more than `maxBytes` bytes (e.g., concurrent growth),
 * guaranteeing memory and I/O stay bounded to at most `maxBytes + 1` bytes.
 */
function readBoundedFd(fd: number, maxBytes: number): Buffer | null {
  const chunks: Buffer[] = [];
  let total = 0;
  const hardLimit = maxBytes + 1;

  while (total < hardLimit) {
    const toRead = Math.min(READ_CHUNK_BYTES, hardLimit - total);
    const chunk = Buffer.allocUnsafe(toRead);
    const bytesRead = fs.readSync(fd, chunk, 0, toRead, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) {
      return null;
    }
    chunks.push(bytesRead === toRead ? chunk : chunk.subarray(0, bytesRead));
  }

  return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
}
