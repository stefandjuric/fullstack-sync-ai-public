import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { TestCompilationDiagnostic, TestCompilationResult } from './types.js';

/**
 * TypeScript compilation validation using the monorepo typescript package.
 * Distinguishes syntax (parse) from type validation. Does not execute code.
 */
export function validateTypeScriptCompilation(input: {
  readonly workspaceRoot: string;
  readonly entryRelativePaths: readonly string[];
}): TestCompilationResult {
  const diagnostics: TestCompilationDiagnostic[] = [];
  let syntaxValidated = true;
  let typeValidated = true;

  const root = path.resolve(input.workspaceRoot);
  const fileNames: string[] = [];
  const sourceMap = new Map<string, string>();

  for (const rel of input.entryRelativePaths) {
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep) && abs !== root) {
      diagnostics.push({
        message: `Path escapes workspace: ${rel}`,
        category: 'other',
        projectRelativePath: rel,
      });
      typeValidated = false;
      continue;
    }
    if (!fs.existsSync(abs)) {
      diagnostics.push({
        message: `Missing file: ${rel}`,
        category: 'other',
        projectRelativePath: rel,
      });
      typeValidated = false;
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.ES2022, true);
    const parseDiags = (sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
    if (parseDiags && parseDiags.length > 0) {
      syntaxValidated = false;
      for (const d of parseDiags) {
        diagnostics.push(toDiag(d, root, 'syntax'));
      }
    }
    fileNames.push(abs);
    sourceMap.set(abs, text);
  }

  if (fileNames.length === 0) {
    return {
      attempted: true,
      syntaxValidated: false,
      typeValidated: false,
      buildSucceeded: false,
      diagnostics,
    };
  }

  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Node16,
    moduleResolution: ts.ModuleResolutionKind.Node16,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
    types: [],
  };

  const host = ts.createCompilerHost(compilerOptions);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError) => {
    const mapped = sourceMap.get(path.resolve(fileName));
    if (mapped !== undefined) {
      return ts.createSourceFile(fileName, mapped, languageVersion, true);
    }
    return originalGetSourceFile(fileName, languageVersion, onError);
  };

  const program = ts.createProgram({
    rootNames: fileNames,
    options: compilerOptions,
    host,
  });
  const programDiags = [
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ];
  for (const d of programDiags) {
    const category = d.category === ts.DiagnosticCategory.Error ? 'type' : 'other';
    if (d.code >= 1000 && d.code < 2000) {
      syntaxValidated = false;
      diagnostics.push(toDiag(d, root, 'syntax'));
    } else {
      typeValidated = false;
      diagnostics.push(toDiag(d, root, category === 'type' ? 'type' : 'other'));
    }
  }

  // Type errors still mean compilation validation failed for "build"
  const ok =
    syntaxValidated &&
    typeValidated &&
    programDiags.filter((d) => d.category === ts.DiagnosticCategory.Error).length === 0;

  return {
    attempted: true,
    syntaxValidated,
    typeValidated: ok,
    buildSucceeded: ok,
    diagnostics,
    proposalIntroducesFailure: !ok,
  };
}

function toDiag(
  d: ts.Diagnostic,
  root: string,
  category: TestCompilationDiagnostic['category'],
): TestCompilationDiagnostic {
  let line: number | undefined;
  let column: number | undefined;
  let projectRelativePath: string | undefined;
  if (d.file && typeof d.start === 'number') {
    const lc = d.file.getLineAndCharacterOfPosition(d.start);
    line = lc.line + 1;
    column = lc.character + 1;
    projectRelativePath = path.relative(root, d.file.fileName);
  }
  return {
    code: `TS${d.code}`,
    message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
    projectRelativePath,
    line,
    column,
    category,
  };
}

export function emptyCompilationNotAttempted(): TestCompilationResult {
  return {
    attempted: false,
    syntaxValidated: false,
    typeValidated: false,
    buildSucceeded: 'not-attempted',
    diagnostics: [],
  };
}
