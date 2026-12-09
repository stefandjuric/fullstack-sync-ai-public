import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectDotnetInstallation,
  resolveRoslynAnalyzerPath,
} from '@fssync/core';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

let ensured = false;

/**
 * F9.2–F9.9 synthetic accuracy gates require Roslyn business-rule observations.
 * `csharpAnalyzer: 'auto'` falls back to static-subset when the analyzer DLL is
 * missing, which silently tanks recall and looks like a product accuracy regression.
 *
 * This helper builds `tools/csharp-analyzer` once per process when the DLL is absent
 * and a compatible .NET SDK is available. It does not download SDKs or mutate
 * scanned fixtures.
 */
export function requireRoslynAnalyzerForAccuracyGates(): {
  readonly repoRoot: string;
  readonly analyzerPath: string;
} {
  if (!ensured) {
    let analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
    if (!analyzerPath) {
      const dotnet = detectDotnetInstallation();
      if (!dotnet.compatible) {
        throw new Error(
          `F9 Documentation Intelligence accuracy gates require .NET SDK >= 8 and a built Roslyn analyzer. ${dotnet.detail}`,
        );
      }
      const sln = path.join(repoRoot, 'tools/csharp-analyzer/Fssync.CSharpAnalyzer.sln');
      const build = spawnSync('dotnet', ['build', sln, '-c', 'Release', '--nologo'], {
        encoding: 'utf8',
        timeout: 180_000,
        cwd: repoRoot,
        env: process.env,
      });
      if (build.status !== 0) {
        throw new Error(
          `Failed to build tools/csharp-analyzer for F9 accuracy gates.\n${build.stdout}\n${build.stderr}`,
        );
      }
      analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
    }
    if (!analyzerPath || !fs.existsSync(analyzerPath)) {
      throw new Error(
        'Roslyn analyzer DLL still missing after build. Expected tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll (or set FSSYNC_CSHARP_ANALYZER).',
      );
    }
    ensured = true;
    return { repoRoot, analyzerPath };
  }
  const analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
  if (!analyzerPath) {
    throw new Error('Roslyn analyzer path unresolved after prior ensure.');
  }
  return { repoRoot, analyzerPath };
}

export function assertRoslynSemanticMode(mode: string | undefined): void {
  if (mode !== 'roslyn-semantic') {
    throw new Error(
      `Expected backendAnalysisMode "roslyn-semantic" for F9 accuracy gates; got ${String(mode)}. ` +
        'Static-subset fallback cannot satisfy frozen Roslyn business-rule expectations. ' +
        'Build tools/csharp-analyzer (dotnet build -c Release) or set FSSYNC_CSHARP_ANALYZER.',
    );
  }
}
