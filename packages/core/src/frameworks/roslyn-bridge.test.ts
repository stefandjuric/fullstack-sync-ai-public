import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildProjectDependencyGraph } from '../project-graph.js';
import { loadConfig } from '../config.js';
import { analyzeAspNetCore, getRoslynAvailability } from './roslyn-aspnet-adapter.js';
import {
  createRoslynRequest,
  detectDotnetInstallation,
  invokeRoslynAnalyzer,
  resolveRoslynAnalyzerPath,
} from './roslyn-bridge.js';
import { ROSLYN_PROTOCOL_VERSION } from './roslyn-protocol.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/aspnet-roslyn-sample');

describe('Roslyn bridge (F8.6+)', () => {
  it('detects local dotnet without modifying machine config', () => {
    const dotnet = detectDotnetInstallation();
    // Environment may or may not have dotnet; assertion is structural.
    expect(typeof dotnet.available).toBe('boolean');
    expect(typeof dotnet.compatible).toBe('boolean');
    expect(dotnet.detail.length).toBeGreaterThan(0);
  });

  it('resolves analyzer binary when built', () => {
    const analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
    const availability = getRoslynAvailability(repoRoot);
    if (availability.dotnet.compatible && analyzerPath) {
      expect(fs.existsSync(analyzerPath)).toBe(true);
      expect(availability.analyzerPath).toBe(analyzerPath);
    } else {
      expect(analyzerPath === undefined || typeof analyzerPath === 'string').toBe(true);
    }
  });

  it('invokes capabilities over the versioned protocol when analyzer is available', () => {
    const analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
    const dotnet = detectDotnetInstallation();
    if (!dotnet.compatible || !analyzerPath) {
      expect(true).toBe(true);
      return;
    }

    const result = invokeRoslynAnalyzer(
      createRoslynRequest({
        requestId: 'caps',
        command: 'capabilities',
      }),
      { analyzerPath, timeoutMs: 30_000 },
    );
    expect(result.status).toBe('ok');
    expect(result.response?.protocolVersion).toBe(ROSLYN_PROTOCOL_VERSION);
    expect(result.response?.capabilities?.safety).toContain('no-target-execution');
  });

  it('analyzes the aspnet-roslyn-sample fixture with Roslyn when available', () => {
    const analyzerPath = resolveRoslynAnalyzerPath({ repoRootHint: repoRoot });
    const dotnet = detectDotnetInstallation();
    if (!dotnet.compatible || !analyzerPath) {
      const fallback = analyzeAspNetCore({
        projectRoot: fixtureRoot,
        backendRoot: path.join(fixtureRoot, 'apps/api'),
        csharpAnalyzer: 'auto',
      });
      expect(fallback.analyzerMode === 'static-subset-fallback' || fallback.analyzerMode === 'static-subset').toBe(
        true,
      );
      expect(fallback.diagnostics.some((d) => d.code === 'ROSLYN_FALLBACK_STATIC_SUBSET')).toBe(true);
      return;
    }

    const analysis = analyzeAspNetCore({
      projectRoot: fixtureRoot,
      backendRoot: path.join(fixtureRoot, 'apps/api'),
      csharpAnalyzer: 'roslyn',
      analyzerPath,
    });

    expect(analysis.analyzerMode).toBe('roslyn-semantic');
    expect(analysis.routes.some((r) => r.method === 'GET' && r.canonicalPath === '/api/orders/{id}')).toBe(true);
    expect(analysis.routes.some((r) => r.method === 'POST' && r.canonicalPath === '/api/orders')).toBe(true);
    expect(analysis.routes.some((r) => r.controllerName === 'MinimalApi')).toBe(true);
    expect(analysis.diRegistrations.some((d) => d.interfaceName.includes('IOrderService'))).toBe(true);
    expect(analysis.roslyn?.efModels.some((e) => e.entityName === 'OrderEntity')).toBe(true);
    expect(analysis.roslyn?.chunks.every((c) => c.untrustedSourceData !== false)).toBe(true);
  });

  it('never silently downgrades when csharpAnalyzer=roslyn and analyzer is forced missing', () => {
    const analysis = analyzeAspNetCore({
      projectRoot: fixtureRoot,
      backendRoot: path.join(fixtureRoot, 'apps/api'),
      csharpAnalyzer: 'roslyn',
      analyzerPath: path.join(fixtureRoot, 'missing-analyzer.dll'),
    });
    expect(analysis.routes).toHaveLength(0);
    expect(analysis.diagnostics.some((d) => d.code === 'ROSLYN_ANALYZER_REQUIRED')).toBe(true);
    expect(analysis.analyzerMode).toBe('roslyn-semantic');
  });

  it('builds a project graph for the sample without requiring NestJS expansion', () => {
    const config = loadConfig(path.join(fixtureRoot, 'fssync.config.json'));
    const snapshot = buildProjectDependencyGraph({ projectRoot: fixtureRoot, config });
    expect(snapshot.nodeCount).toBeGreaterThan(0);
    const endpointNodes = snapshot.nodes.filter(
      (n) => n.metadata && (n.metadata as Record<string, unknown>).framework === 'aspnet-core',
    );
    expect(endpointNodes.length).toBeGreaterThan(0);
  });
});
