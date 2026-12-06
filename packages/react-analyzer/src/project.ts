import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { Project, type SourceFile } from 'ts-morph';
import { AnalyzerError } from './errors.js';
import { listFrontendFiles } from './files.js';
import type { AnalyzeOptions } from './types.js';

/**
 * Opens the same in-memory TypeScript project the call scan uses.
 * `noEmit` stays on, plugins are removed, and files come from the frontend
 * walk rather than from the scanned tsconfig's include list.
 *
 * Each scanned file is read once from disk, hashed from those exact raw bytes,
 * and loaded into the in-memory project from that same buffer so AST spans and
 * `fileHashes` always correspond to identical source bytes.
 */
export function openFrontendProject(options: AnalyzeOptions): {
  project: Project;
  files: string[];
  fileHashesByPath: ReadonlyMap<string, string>;
} {
  const files = listFrontendFiles(options.frontendRoot, options.include, options.exclude);
  const project = new Project({
    compilerOptions: readCompilerOptions(options.tsconfigPath),
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: false,
  });
  const fileHashesByPath = new Map<string, string>();
  for (const file of files) {
    const rawBytes = fs.readFileSync(file);
    fileHashesByPath.set(path.resolve(file), createHash('sha256').update(rawBytes).digest('hex'));
    // Strip a leading UTF-8 BOM so TypeScript AST column offsets on line 1 match
    // TextDecoder('utf-8') in createProjectSourceProvider while fileHashes still hashes raw bytes.
    const text = rawBytes.toString('utf8').replace(/^\uFEFF/, '');
    project.createSourceFile(file, text, { overwrite: true });
  }
  if (files.length > 0) project.getTypeChecker();
  return { project, files, fileHashesByPath };
}

export function relativePosix(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

export function isScannedFile(sourceFile: SourceFile, files: readonly string[]): boolean {
  const filePath = sourceFile.getFilePath();
  return files.some((file) => path.resolve(file) === path.resolve(filePath));
}

export function safeRelativePath(root: string, file: string): string | undefined {
  const relative = relativePosix(root, file);
  if (relative.length === 0 || relative.startsWith('/') || /^[A-Za-z]:\//.test(relative)) {
    return undefined;
  }
  const segments = relative.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '..' || segment === '.')) {
    return undefined;
  }
  return relative;
}

function readCompilerOptions(tsconfigPath: string | undefined): ts.CompilerOptions {
  const defaults: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
    esModuleInterop: true,
  };
  if (!tsconfigPath) return defaults;
  const read = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (read.error) {
    throw new AnalyzerError(`Cannot read TypeScript config: ${diagnosticText(read.error)}`);
  }
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    path.dirname(tsconfigPath),
    undefined,
    tsconfigPath,
  );
  const errors = parsed.errors.filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    throw new AnalyzerError(
      `Invalid TypeScript config: ${errors.map((diagnostic) => diagnosticText(diagnostic)).join('; ')}`,
    );
  }
  const options: ts.CompilerOptions = {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    composite: false,
    skipLibCheck: true,
  };
  delete options.plugins;
  delete options.tsBuildInfoFile;
  options.allowJs = false;
  return options;
}

function diagnosticText(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
}
