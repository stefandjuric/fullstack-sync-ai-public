import path from 'node:path';
import { analyzeAspNetCore } from '@fssync/core';
import {
  extractFrontendTestObservations,
  type FrontendTestFileObservation,
} from '@fssync/react-analyzer';
import type { RoslynAnalyzerResponse } from '@fssync/core';
import {
  normalizeObservationsToArtifact,
  normalizeObservationsToSnapshot,
  type NormalizeDiscoveryInput,
} from './normalize.js';
import { validateTestIntelligenceArtifact, validateTestIntelligenceSnapshot } from './validate.js';
import type { TestIntelligenceArtifact, TestIntelligenceSnapshot } from './types.js';

export interface DiscoverTestsOptions {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly frontendRoot?: string;
  readonly frontendTsconfig?: string;
  readonly backendRoot?: string;
  readonly csharpAnalyzer?: 'auto' | 'roslyn' | 'static-subset';
  /**
   * When set, skip analyzer invocation and normalize these observations instead.
   * Used by focused unit tests and offline evaluation.
   */
  readonly frontendObservations?: readonly FrontendTestFileObservation[];
  readonly roslynTests?: RoslynAnalyzerResponse['tests'];
}

export interface DiscoverTestsResult {
  readonly artifact: TestIntelligenceArtifact;
  readonly snapshot: TestIntelligenceSnapshot;
  readonly frontendFilesDiscovered: number;
  readonly frontendFilesAnalyzed: number;
  readonly roslynTestCount: number;
  readonly backendAnalysisMode: string;
  readonly durationMs: number;
}

/**
 * Run static frontend test analysis (+ optional Roslyn backend tests) and
 * normalize into a validated TestIntelligenceArtifact.
 *
 * Safety: does not execute target tests, load test runners, or mutate requirements.
 */
export function discoverTestsToIntelligence(options: DiscoverTestsOptions): DiscoverTestsResult {
  const started = Date.now();
  const projectRoot = path.resolve(options.projectRoot);

  let frontendObservations: readonly FrontendTestFileObservation[] =
    options.frontendObservations ?? [];
  let frontendFilesDiscovered = frontendObservations.length;
  let frontendFilesAnalyzed = frontendObservations.length;

  if (!options.frontendObservations && options.frontendRoot) {
    const feRoot = path.resolve(projectRoot, options.frontendRoot);
    const fe = extractFrontendTestObservations({
      projectRoot,
      frontendRoot: feRoot,
      tsconfigPath: options.frontendTsconfig
        ? path.resolve(projectRoot, options.frontendTsconfig)
        : path.join(feRoot, 'tsconfig.json'),
    });
    frontendObservations = fe.files;
    frontendFilesDiscovered = fe.filesDiscovered;
    frontendFilesAnalyzed = fe.filesAnalyzed;
  }

  let roslynTests: RoslynAnalyzerResponse['tests'] = options.roslynTests ?? [];
  let backendAnalysisMode = options.roslynTests ? 'supplied-observations' : 'skipped';

  if (!options.roslynTests && options.backendRoot) {
    const backendRoot = path.isAbsolute(options.backendRoot)
      ? options.backendRoot
      : path.resolve(projectRoot, options.backendRoot);
    try {
      const analysis = analyzeAspNetCore({
        projectRoot,
        backendRoot,
        csharpAnalyzer: options.csharpAnalyzer ?? 'auto',
      });
      backendAnalysisMode = analysis.analyzerMode;
      if (analysis.roslyn?.tests) {
        roslynTests = analysis.roslyn.tests;
      }
    } catch (error) {
      backendAnalysisMode = `error:${error instanceof Error ? error.message : String(error)}`;
    }
  }

  const input: NormalizeDiscoveryInput = {
    projectId: options.projectId,
    sourceSnapshotId: options.sourceSnapshotId,
    sourceSnapshotContentHash: options.sourceSnapshotContentHash,
    frontendObservations,
    roslynTests,
  };

  const durationMs = Date.now() - started;
  const artifact = normalizeObservationsToArtifact(input, {
    analyzedAt: new Date().toISOString(),
    durationMs,
  });
  const validated = validateTestIntelligenceArtifact(artifact, {
    expectedProjectId: options.projectId,
    expectedSourceSnapshotId: options.sourceSnapshotId,
  });

  return {
    artifact: validated,
    snapshot: validated.snapshot,
    frontendFilesDiscovered,
    frontendFilesAnalyzed,
    roslynTestCount: roslynTests.length,
    backendAnalysisMode,
    durationMs,
  };
}

/** Normalize-only entry for pre-extracted observations (no analyzer I/O). */
export function buildSnapshotFromObservations(
  input: NormalizeDiscoveryInput,
): TestIntelligenceSnapshot {
  const snapshot = normalizeObservationsToSnapshot(input);
  return validateTestIntelligenceSnapshot(snapshot, {
    expectedProjectId: input.projectId,
    expectedSourceSnapshotId: input.sourceSnapshotId,
  });
}
