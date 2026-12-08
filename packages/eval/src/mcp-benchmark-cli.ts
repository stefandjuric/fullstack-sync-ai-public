#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  F6_6B_CHARACTER_BUDGET,
  F6_6B_FROZEN_TASK_IDS,
  formatMcpBenchmarkMarkdown,
  MCP_BENCHMARK_HARD_LIMITS,
  MCP_BENCHMARK_MODE_IDS,
  runMcpBenchmark,
  type McpBenchmarkModeId,
} from './mcp-benchmark.js';

/**
 * Explicit Security Boundary & Execution Model for `mcp-benchmark-cli`:
 *
 * This CLI enforces safe output handling under a trusted local execution model:
 * - Pre-run validation rejects missing/invalid CLI flags, existing files/directories/symlinks
 *   (including dangling symlinks), duplicate canonical output destinations, missing or
 *   symlinked output parent directories, and any output path inside or escaping via symlink
 *   into the evaluation target before benchmark setup or MCP execution begins.
 * - The CLI never recursively creates output directories and never unlinks or truncates
 *   existing artifacts during failure handling.
 * - Files are created with atomic exclusive flags (`O_WRONLY | O_CREAT | O_EXCL`, plus
 *   `O_NOFOLLOW` where supported by the platform).
 *
 * Explicit userspace limitations:
 * - Userspace path validation does NOT guarantee protection against arbitrary concurrent
 *   directory renames, mount-table changes, or peer processes that hold independent write
 *   access to the evaluation target or output parent directories.
 * - Strict evaluation-target isolation must be enforced externally by the execution
 *   environment: a disposable evaluation snapshot, OS/sandbox-enforced read-only target
 *   access, separate writable output storage outside the target, and no untrusted concurrent
 *   writer with authority over the target or output parent directories. (Note: a single
 *   container/Docker read-only bind mount enforces read-only access within that mount
 *   namespace, not global immutability across all host mount namespaces.)
 * - Local single-filesystem runs against a writable target are supported for ordinary
 *   development and testing, and are distinct from strictly isolated benchmark campaigns.
 */

export class McpBenchmarkOutputPathError extends Error {
  override readonly name = 'McpBenchmarkOutputPathError';

  constructor(message: string) {
    super(message);
  }
}

export interface CliArgs {
  projectRoot: string;
  configPath: string;
  characterBudget: number;
  measuredRepetitions: number;
  warmupRunsPerMode: number;
  wallClockCeilingMs: number;
  taskIds: readonly string[];
  modes: readonly McpBenchmarkModeId[];
  serverEntry?: string;
  outputJson?: string;
  outputRaw?: string;
  outputMd?: string;
}

export interface TargetBoundary {
  readonly targetAbs: string;
  readonly targetReal: string;
}

export interface ValidatedOutputDestination {
  readonly optionName: string;
  readonly rawPath: string;
  readonly absolutePath: string;
  readonly canonicalPath: string;
}

const KNOWN_CLI_FLAGS = new Set([
  '--project',
  '--config',
  '--budget',
  '--repetitions',
  '--warmup',
  '--ceiling-ms',
  '--tasks',
  '--modes',
  '--server-entry',
  '--output-json',
  '--output-raw',
  '--output-md',
]);

/**
 * Path-component-aware containment check: returns `true` when `candidate` is equal to
 * or strictly inside `parentDir`. Correctly treats valid child names starting with `..`
 * (such as `..cache` or `..report.json`) as inside `parentDir`, while rejecting `..`
 * parent traversals and sibling prefix paths (such as `target-outputs`).
 */
export function isPathInsideOrEqual(parentDir: string, candidate: string): boolean {
  const rel = path.relative(parentDir, candidate);
  if (rel === '') {
    return true;
  }
  if (path.isAbsolute(rel)) {
    return false;
  }
  return rel !== '..' && !rel.startsWith('../') && !rel.startsWith(`..${path.sep}`);
}

function isInsideTargetBoundary(candidate: string, boundary: TargetBoundary): boolean {
  return (
    isPathInsideOrEqual(boundary.targetReal, candidate) ||
    isPathInsideOrEqual(boundary.targetAbs, candidate)
  );
}

function assertSafeFilenameSegment(segment: string, optionName: string): void {
  if (
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw new McpBenchmarkOutputPathError(
      `Invalid ${optionName} filename segment "${segment}".`,
    );
  }
}

/**
 * Resolves `absPath` through its deepest existing ancestor with `fs.realpathSync` so
 * symlink aliases and symlink escapes into the evaluation target are detected cleanly
 * even when intermediate or leaf segments do not exist.
 */
function resolveCanonicalPathForContainment(absPath: string, optionName: string): string {
  const trailingSegments: string[] = [];
  let cursor = absPath;

  while (true) {
    let lstat: fs.Stats;
    try {
      lstat = fs.lstatSync(cursor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT') {
        const parent = path.dirname(cursor);
        if (parent === cursor) {
          return path.join(cursor, ...trailingSegments.reverse());
        }
        trailingSegments.push(path.basename(cursor));
        cursor = parent;
        continue;
      }
      throw new McpBenchmarkOutputPathError(
        `Invalid ${optionName} path "${absPath}": cannot inspect "${cursor}" (${code ?? String(error)}).`,
      );
    }

    let resolvedCursor: string;
    try {
      resolvedCursor = fs.realpathSync(cursor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (lstat.isSymbolicLink()) {
        throw new McpBenchmarkOutputPathError(
          `Refusing ${optionName} path "${absPath}": ancestor "${cursor}" is a dangling or cyclic symlink (${code ?? 'unresolvable'}).`,
        );
      }
      throw new McpBenchmarkOutputPathError(
        `Invalid ${optionName} path "${absPath}": cannot resolve "${cursor}" (${code ?? String(error)}).`,
      );
    }

    return trailingSegments.length === 0
      ? resolvedCursor
      : path.join(resolvedCursor, ...trailingSegments.reverse());
  }
}

export function resolveTargetBoundary(projectRoot: string): TargetBoundary {
  const targetAbs = path.resolve(projectRoot);
  let targetReal: string;
  try {
    targetReal = fs.realpathSync(targetAbs);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    throw new McpBenchmarkOutputPathError(
      `Invalid --project target "${projectRoot}": target directory must exist and be resolvable (${code ?? String(error)}).`,
    );
  }

  const targetStat = fs.statSync(targetReal);
  if (!targetStat.isDirectory()) {
    throw new McpBenchmarkOutputPathError(
      `Invalid --project target "${projectRoot}": resolved path "${targetReal}" is not a directory.`,
    );
  }

  return { targetAbs, targetReal };
}

function validateSingleOutputDestination(
  optionName: string,
  rawPath: string,
  boundary: TargetBoundary,
): ValidatedOutputDestination {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    throw new McpBenchmarkOutputPathError(`Refusing empty ${optionName} output path.`);
  }
  if (trimmed.endsWith('/') || trimmed.endsWith(path.sep)) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": output path must name a file, not a directory.`,
    );
  }

  const absolutePath = path.resolve(trimmed);
  const basename = path.basename(absolutePath);
  assertSafeFilenameSegment(basename, optionName);

  // 1. Reject any pre-existing file, directory, or symlink (including dangling symlinks).
  let existingLstat: fs.Stats | null = null;
  try {
    existingLstat = fs.lstatSync(absolutePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ELOOP') {
      throw new McpBenchmarkOutputPathError(
        `Refusing ${optionName} path "${rawPath}": dangling or cyclic symlink encountered (${code}).`,
      );
    }
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw new McpBenchmarkOutputPathError(
        `Cannot inspect ${optionName} path "${rawPath}" (${code ?? String(error)}).`,
      );
    }
  }
  if (existingLstat !== null) {
    const kind = existingLstat.isSymbolicLink()
      ? 'symlink'
      : existingLstat.isDirectory()
        ? 'directory'
        : 'file';
    throw new McpBenchmarkOutputPathError(
      `Refusing to overwrite existing benchmark ${optionName} ${kind} at "${rawPath}" (resolved "${absolutePath}"). Choose a new artifact path.`,
    );
  }

  // 2. Canonicalize through existing ancestors to reject target writes, symlink aliases, and escapes.
  const canonicalPath = resolveCanonicalPathForContainment(absolutePath, optionName);
  if (
    isInsideTargetBoundary(absolutePath, boundary) ||
    isInsideTargetBoundary(canonicalPath, boundary)
  ) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}" (canonical "${canonicalPath}"): benchmark outputs must not be written inside evaluation target "${boundary.targetReal}".`,
    );
  }

  const parentAbs = path.dirname(absolutePath);
  const canonicalParent = path.dirname(canonicalPath);
  if (
    isInsideTargetBoundary(parentAbs, boundary) ||
    isInsideTargetBoundary(canonicalParent, boundary)
  ) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": parent directory "${canonicalParent}" lies inside evaluation target "${boundary.targetReal}".`,
    );
  }

  // 3. Require an existing, real, symlink-free parent directory (do not create directories).
  let parentLstat: fs.Stats;
  try {
    parentLstat = fs.lstatSync(parentAbs);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      throw new McpBenchmarkOutputPathError(
        `Refusing ${optionName} path "${rawPath}": output parent directory "${parentAbs}" does not exist. Create the output directory explicitly before running the benchmark.`,
      );
    }
    throw new McpBenchmarkOutputPathError(
      `Cannot inspect ${optionName} parent directory "${parentAbs}" (${code ?? String(error)}).`,
    );
  }
  if (parentLstat.isSymbolicLink()) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": output parent directory "${parentAbs}" must be a real, symlink-free directory.`,
    );
  }
  if (!parentLstat.isDirectory()) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": output parent "${parentAbs}" is not a directory.`,
    );
  }

  let parentReal: string;
  try {
    parentReal = fs.realpathSync(parentAbs);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    throw new McpBenchmarkOutputPathError(
      `Cannot resolve ${optionName} parent directory "${parentAbs}" (${code ?? String(error)}).`,
    );
  }
  if (parentReal !== parentAbs) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": output parent directory "${parentAbs}" contains a symlink component (resolves to "${parentReal}"). Use a real, symlink-free parent directory.`,
    );
  }
  if (isInsideTargetBoundary(parentReal, boundary)) {
    throw new McpBenchmarkOutputPathError(
      `Refusing ${optionName} path "${rawPath}": parent directory "${parentReal}" lies inside evaluation target "${boundary.targetReal}".`,
    );
  }

  // 4. Reject if canonical path already exists.
  try {
    fs.lstatSync(canonicalPath);
    throw new McpBenchmarkOutputPathError(
      `Refusing to overwrite existing benchmark ${optionName} path at canonical location "${canonicalPath}". Choose a new artifact path.`,
    );
  } catch (error) {
    if (error instanceof McpBenchmarkOutputPathError) throw error;
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'ENOENT') {
      throw new McpBenchmarkOutputPathError(
        `Cannot inspect canonical ${optionName} path "${canonicalPath}" (${code ?? String(error)}).`,
      );
    }
  }

  return {
    optionName,
    rawPath,
    absolutePath,
    canonicalPath,
  };
}

/**
 * Validates all configured CLI output destinations BEFORE benchmark setup or MCP execution.
 */
export function validateBenchmarkOutputPaths(params: {
  readonly projectRoot: string;
  readonly outputs: ReadonlyArray<{ readonly optionName: string; readonly rawPath?: string }>;
}): {
  readonly boundary: TargetBoundary;
  readonly destinations: readonly ValidatedOutputDestination[];
} {
  const boundary = resolveTargetBoundary(params.projectRoot);
  const configuredOutputs = params.outputs.filter((item) => item.rawPath !== undefined);
  const destinations: ValidatedOutputDestination[] = [];
  const seenCanonical = new Map<string, string>();

  for (const item of configuredOutputs) {
    const dest = validateSingleOutputDestination(item.optionName, item.rawPath!, boundary);
    const priorOption = seenCanonical.get(dest.canonicalPath);
    if (priorOption !== undefined) {
      throw new McpBenchmarkOutputPathError(
        `Refusing duplicate benchmark output destination: ${priorOption} and ${item.optionName} both resolve to "${dest.canonicalPath}".`,
      );
    }
    seenCanonical.set(dest.canonicalPath, item.optionName);
    destinations.push(dest);
  }

  return { boundary, destinations };
}

/**
 * Writes a single benchmark output artifact using atomic exclusive file creation
 * (`O_WRONLY | O_CREAT | O_EXCL`, plus `O_NOFOLLOW` where supported).
 * Never creates parent directories and never unlinks or truncates existing files on failure.
 */
export function writeBenchmarkOutputExclusive(params: {
  readonly optionName: string;
  readonly rawPath: string;
  readonly content: string;
  readonly boundary: TargetBoundary;
}): string {
  const dest = validateSingleOutputDestination(params.optionName, params.rawPath, params.boundary);

  const openFlags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_EXCL |
    (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);

  let fd: number;
  try {
    fd = fs.openSync(dest.canonicalPath, openFlags, 0o644);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'EEXIST' || code === 'ELOOP') {
      throw new McpBenchmarkOutputPathError(
        `Refusing to overwrite existing benchmark ${params.optionName} path "${params.rawPath}" (atomic exclusive create failed: ${code}).`,
      );
    }
    throw new McpBenchmarkOutputPathError(
      `Failed to create benchmark ${params.optionName} file "${params.rawPath}" (${code ?? String(error)}).`,
    );
  }

  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      throw new McpBenchmarkOutputPathError(
        `Refusing ${params.optionName} write: "${dest.canonicalPath}" is not a regular file.`,
      );
    }
    fs.writeFileSync(fd, params.content, 'utf8');
    return dest.canonicalPath;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Writes multiple benchmark output artifacts exclusively in order.
 * If a later artifact fails, all already-written artifacts are preserved intact on disk
 * and explicitly listed in the thrown error message.
 */
export function writeBenchmarkArtifactsExclusive(params: {
  readonly artifacts: ReadonlyArray<{
    readonly optionName: string;
    readonly rawPath: string;
    readonly content: string;
  }>;
  readonly boundary: TargetBoundary;
}): ReadonlyArray<{ readonly optionName: string; readonly writtenPath: string }> {
  const written: Array<{ readonly optionName: string; readonly writtenPath: string }> = [];
  for (const artifact of params.artifacts) {
    try {
      const writtenPath = writeBenchmarkOutputExclusive({
        optionName: artifact.optionName,
        rawPath: artifact.rawPath,
        content: artifact.content,
        boundary: params.boundary,
      });
      written.push({ optionName: artifact.optionName, writtenPath });
    } catch (error) {
      if (written.length > 0) {
        const partialList = written
          .map((item) => `${item.optionName}="${item.writtenPath}"`)
          .join(', ');
        const baseMessage = error instanceof Error ? error.message : String(error);
        throw new McpBenchmarkOutputPathError(
          `${baseMessage} Partial output already written and left intact: ${partialList}.`,
        );
      }
      throw error;
    }
  }
  return written;
}

function parseStrictInteger(flag: string, raw: string): number {
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new McpBenchmarkOutputPathError(`Invalid integer value "${raw}" for ${flag}.`);
  }
  return Number.parseInt(raw.trim(), 10);
}

export function parseArgs(argv: readonly string[]): CliArgs {
  let projectRoot = '';
  let configPath = 'fssync.config.json';
  let characterBudget = F6_6B_CHARACTER_BUDGET;
  let measuredRepetitions: number = MCP_BENCHMARK_HARD_LIMITS.maxMeasuredRepetitions;
  let warmupRunsPerMode: number = MCP_BENCHMARK_HARD_LIMITS.maxWarmupRunsPerMode;
  let wallClockCeilingMs: number = MCP_BENCHMARK_HARD_LIMITS.maxWallClockMs;
  let taskIds: readonly string[] = [...F6_6B_FROZEN_TASK_IDS];
  let modes: readonly McpBenchmarkModeId[] = [...MCP_BENCHMARK_MODE_IDS];
  let serverEntry: string | undefined;
  let outputJson: string | undefined;
  let outputRaw: string | undefined;
  let outputMd: string | undefined;

  const requireOptionValue = (flag: string, value: string | undefined): string => {
    if (value === undefined || KNOWN_CLI_FLAGS.has(value)) {
      throw new McpBenchmarkOutputPathError(`Missing value for ${flag}.`);
    }
    return value;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const next = argv[i + 1];
    if (arg === '--project') {
      projectRoot = requireOptionValue(arg, next);
      i += 1;
    } else if (arg === '--config') {
      configPath = requireOptionValue(arg, next);
      i += 1;
    } else if (arg === '--budget') {
      characterBudget = parseStrictInteger(arg, requireOptionValue(arg, next));
      i += 1;
    } else if (arg === '--repetitions') {
      measuredRepetitions = parseStrictInteger(arg, requireOptionValue(arg, next));
      i += 1;
    } else if (arg === '--warmup') {
      warmupRunsPerMode = parseStrictInteger(arg, requireOptionValue(arg, next));
      i += 1;
    } else if (arg === '--ceiling-ms') {
      wallClockCeilingMs = parseStrictInteger(arg, requireOptionValue(arg, next));
      i += 1;
    } else if (arg === '--tasks') {
      taskIds = requireOptionValue(arg, next)
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      i += 1;
    } else if (arg === '--modes') {
      modes = requireOptionValue(arg, next)
        .split(',')
        .map((item) => {
          const trimmed = item.trim();
          if (
            trimmed !== 'production-compact-snippets' &&
            trimmed !== 'experimental-hybrid-compact'
          ) {
            throw new Error(
              `Unknown mode "${trimmed}". Valid: ${MCP_BENCHMARK_MODE_IDS.join(', ')}.`,
            );
          }
          return trimmed;
        });
      i += 1;
    } else if (arg === '--server-entry') {
      serverEntry = requireOptionValue(arg, next);
      i += 1;
    } else if (arg === '--output-json') {
      outputJson = requireOptionValue(arg, next);
      i += 1;
    } else if (arg === '--output-raw') {
      outputRaw = requireOptionValue(arg, next);
      i += 1;
    } else if (arg === '--output-md') {
      outputMd = requireOptionValue(arg, next);
      i += 1;
    } else {
      throw new McpBenchmarkOutputPathError(`Unknown CLI argument "${arg}".`);
    }
  }

  if (!projectRoot) {
    throw new Error(
      'Usage: node packages/eval/dist/mcp-benchmark-cli.js --project <dir> [--config <path>] [--budget 16000] [--repetitions 3] [--warmup 1] [--ceiling-ms 1800000] [--output-json <file>] [--output-raw <file>] [--output-md <file>]',
    );
  }

  return {
    projectRoot,
    configPath,
    characterBudget,
    measuredRepetitions,
    warmupRunsPerMode,
    wallClockCeilingMs,
    taskIds,
    modes,
    ...(serverEntry !== undefined ? { serverEntry } : {}),
    ...(outputJson !== undefined ? { outputJson } : {}),
    ...(outputRaw !== undefined ? { outputRaw } : {}),
    ...(outputMd !== undefined ? { outputMd } : {}),
  };
}

export async function runMcpBenchmarkCli(argv: readonly string[]): Promise<void> {
  const args = parseArgs(argv);

  // Validate all output destinations before starting benchmark setup or MCP execution.
  const { boundary } = validateBenchmarkOutputPaths({
    projectRoot: args.projectRoot,
    outputs: [
      { optionName: '--output-json', rawPath: args.outputJson },
      { optionName: '--output-raw', rawPath: args.outputRaw },
      { optionName: '--output-md', rawPath: args.outputMd },
    ],
  });

  const { report, rawArtifact } = await runMcpBenchmark({
    projectRoot: args.projectRoot,
    configPath: args.configPath,
    characterBudget: args.characterBudget,
    measuredRepetitions: args.measuredRepetitions,
    warmupRunsPerMode: args.warmupRunsPerMode,
    wallClockCeilingMs: args.wallClockCeilingMs,
    taskIds: args.taskIds,
    modes: args.modes,
    ...(args.serverEntry !== undefined ? { serverEntry: args.serverEntry } : {}),
  });

  const md = formatMcpBenchmarkMarkdown(report, {
    ...(args.outputJson !== undefined ? { jsonArtifactPath: args.outputJson } : {}),
    ...(args.outputRaw !== undefined ? { rawArtifactPath: args.outputRaw } : {}),
  });

  const artifacts: Array<{
    readonly optionName: string;
    readonly rawPath: string;
    readonly content: string;
  }> = [];
  if (args.outputJson !== undefined) {
    artifacts.push({
      optionName: '--output-json',
      rawPath: args.outputJson,
      content: `${JSON.stringify(report, null, 2)}\n`,
    });
  }
  if (args.outputRaw !== undefined) {
    artifacts.push({
      optionName: '--output-raw',
      rawPath: args.outputRaw,
      content: `${JSON.stringify(rawArtifact, null, 2)}\n`,
    });
  }
  if (args.outputMd !== undefined) {
    artifacts.push({
      optionName: '--output-md',
      rawPath: args.outputMd,
      content: md,
    });
  }

  if (artifacts.length > 0) {
    writeBenchmarkArtifactsExclusive({
      artifacts,
      boundary,
    });
  } else {
    process.stdout.write(md);
  }
}

function isDirectCliExecution(): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    return fs.realpathSync(invoked) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectCliExecution()) {
  runMcpBenchmarkCli(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
