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
 */
export function openFrontendProject(options: AnalyzeOptions): {
  project: Project;
  files: string[];
} {
  const files = listFrontendFiles(options.frontendRoot, options.include, options.exclude);
  const project = new Project({
    compilerOptions: readCompilerOptions(options.tsconfigPath),
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: false,
  });
  for (const file of files) project.addSourceFileAtPath(file);
  if (files.length > 0) project.getTypeChecker();
  return { project, files };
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
