import fs from 'node:fs';
import path from 'node:path';
import { AnalyzerError } from './errors.js';

const EXCLUDED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'generated',
  'fixtures',
  '__fixtures__',
  '.git',
  '.turbo',
  '.cache',
  'storybook-static',
]);

/** Production source analysis excludes declaration tests/specs and ambient defs. */
const PRODUCTION_EXCLUDED_FILE = /\.(?:test|spec)\.tsx?$|\.d\.ts$/;
/** Supported static test-analysis file names (F10.2). */
const TEST_FILE_NAME =
  /\.(?:test|spec)\.(?:tsx?|jsx?)$/;
const MAX_FILE_BYTES = 1_500_000;

export function listFrontendFiles(
  frontendRoot: string,
  include?: string[],
  exclude?: string[],
): string[] {
  return listFrontendFilesInternal(frontendRoot, include, exclude, 'production');
}

/**
 * Explicit test-analysis discovery path. Does not change production source analysis.
 * Finds `*.test|spec.{ts,tsx,js,jsx}` and files under `__tests__` with those extensions.
 */
export function listFrontendTestFiles(
  frontendRoot: string,
  include?: string[],
  exclude?: string[],
): string[] {
  return listFrontendFilesInternal(frontendRoot, include, exclude, 'tests');
}

function listFrontendFilesInternal(
  frontendRoot: string,
  include: string[] | undefined,
  exclude: string[] | undefined,
  mode: 'production' | 'tests',
): string[] {
  if (!fs.existsSync(frontendRoot) || !fs.statSync(frontendRoot).isDirectory()) {
    throw new AnalyzerError(`Frontend root does not exist or is not a directory: ${frontendRoot}`);
  }
  const rootReal = fs.realpathSync(frontendRoot);
  const files: string[] = [];
  walk(rootReal, rootReal, files, mode);
  const includePatterns = (include ?? []).map(globToRegExp);
  const excludePatterns = (exclude ?? []).map(globToRegExp);
  return files.filter((file) => {
    const relative = path.relative(rootReal, file).split(path.sep).join('/');
    if (excludePatterns.some((pattern) => pattern.test(relative))) return false;
    if (includePatterns.length > 0 && !includePatterns.some((pattern) => pattern.test(relative)))
      return false;
    return true;
  });
}

function walk(
  directory: string,
  rootReal: string,
  files: string[],
  mode: 'production' | 'tests',
): void {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      const real = fs.realpathSync(full);
      if (!isInside(rootReal, real)) continue;
      walk(full, rootReal, files, mode);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!isEligibleFile(entry.name, full, mode)) continue;
    const real = fs.realpathSync(full);
    if (!isInside(rootReal, real)) continue;
    const size = fs.statSync(real).size;
    if (size > MAX_FILE_BYTES) continue;
    files.push(real);
  }
}

function isEligibleFile(name: string, fullPath: string, mode: 'production' | 'tests'): boolean {
  if (mode === 'production') {
    return /\.tsx?$/.test(name) && !PRODUCTION_EXCLUDED_FILE.test(name);
  }
  // Test analysis: convention names, or any .ts/.tsx/.js/.jsx under __tests__.
  if (TEST_FILE_NAME.test(name)) return true;
  const parts = fullPath.split(path.sep);
  if (parts.includes('__tests__') && /\.(?:tsx?|jsx?)$/.test(name) && !name.endsWith('.d.ts')) {
    return true;
  }
  return false;
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.split('\\').join('/');
  let source = '^';
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    const next = normalized[index + 1];
    if (char === '*' && next === '*') {
      source += '.*';
      index += 1;
      if (normalized[index + 1] === '/') index += 1;
      continue;
    }
    if (char === '*') {
      source += '[^/]*';
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      continue;
    }
    source += char?.replace(/[.+^${}()|[\]\\]/g, '\\$&') ?? '';
  }
  source += '$';
  return new RegExp(source);
}
