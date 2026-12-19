/**
 * F15.5 CAP handler performance on a generated synthetic project. Limits are frozen
 * here before measurement and are regression ceilings, not targets to tune toward.
 * Results go to ignored `.local/f15-5-eval/handler-performance.json`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { extractCapHandlerObservations, listCapHandlerFiles } from '@fssync/react-analyzer';
import {
  assessCapHandlerFreshness,
  bindCapHandlers,
  importCapHandlers,
  importCsnArtifact,
  loadCapHandlerSnapshot,
  persistCapHandlerSnapshot,
  persistCsnImportSnapshot,
  readCapConfigImpls,
} from '@fssync/intelligence';
import { assembleTaskContext, loadPassiveIntelligenceContribution } from '@fssync/context';
import type { ProjectGraphSnapshot } from '@fssync/core';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(repoRoot, '.local/f15-5-eval');
const PROJECT = 'f15-5-perf';
const NOW = '2026-12-19T00:00:00.000Z';

const SERVICES = 40;
const REGISTRATIONS_PER_SERVICE = 6;
const UTILITY_FILES = 160;
const RUNS = 15;

/** Frozen p95 ceilings in milliseconds. */
const LIMITS_P95_MS = {
  discovery: 500,
  extraction: 6_000,
  binding: 750,
  importEndToEnd: 8_000,
  persist: 500,
  load: 500,
  noChangeFreshness: 750,
  contextDefault: 1_000,
  contextOptIn: 2_000,
} as const;

function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[Math.max(0, index)]!.toFixed(2));
}

function measure(fn: () => unknown): { cold: number; p50: number; p95: number; n: number } {
  const t0 = performance.now();
  fn();
  const cold = Number((performance.now() - t0).toFixed(2));
  const warm: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const s = performance.now();
    fn();
    warm.push(performance.now() - s);
  }
  return { cold, p50: percentile(warm, 50), p95: percentile(warm, 95), n: RUNS };
}

function generateProject(): { root: string; bytes: number; files: number } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-5-perf-'));
  const definitions: Record<string, unknown> = {
    'perf.Item': { kind: 'entity', elements: { ID: { key: true, type: 'cds.Integer' } } },
  };
  let bytes = 0;
  let files = 0;
  const write = (rel: string, text: string): void => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
    bytes += Buffer.byteLength(text);
    files += 1;
  };
  for (let s = 0; s < SERVICES; s += 1) {
    const svc = `Service${s}`;
    write(`srv/svc-${s}.cds`, `using perf from '../db/schema';\nservice ${svc} {\n  entity Items as projection on perf.Item;\n}\n`);
    definitions[svc] = { kind: 'service', $location: { file: `srv/svc-${s}.cds`, line: 2, col: 9 } };
    definitions[`${svc}.Items`] = {
      kind: 'entity',
      projection: { from: { ref: ['perf.Item'] } },
      elements: { ID: { key: true, type: 'cds.Integer' } },
      actions: { approve: { kind: 'action' } },
    };
    definitions[`${svc}.submit`] = { kind: 'action' };
    const regs = [
      `this.before('CREATE', 'Items', (req) => { if (!req.data.ID) req.error(400) })`,
      `this.before(['UPDATE', 'DELETE'], 'Items', check)`,
      `this.on('approve', 'Items', async (req) => req.reply(req.data))`,
      `this.on('submit', async (req) => req.data.ID)`,
      `this.after('READ', 'Items', (rows) => rows)`,
      `this.on('*', (req, next) => next())`,
    ].slice(0, REGISTRATIONS_PER_SERVICE);
    write(
      `srv/svc-${s}.js`,
      `const cds = require('@sap/cds')\nconst { check } = require('./lib/check-${s}')\nmodule.exports = class ${svc} extends cds.ApplicationService {\n  init() {\n${regs.map((r) => `    ${r}`).join('\n')}\n    return super.init()\n  }\n}\n`,
    );
    write(`srv/lib/check-${s}.js`, `exports.check = (req) => req.data.ID\n`);
  }
  for (let u = 0; u < UTILITY_FILES; u += 1) {
    write(`srv/util/u-${u}.js`, `export function util${u}(x) { return x + ${u} }\n`);
  }
  write('db/schema.cds', 'namespace perf;\nentity Item { key ID : Integer; }\n');
  write('model/model.csn.json', JSON.stringify({ definitions }));
  return { root, bytes, files };
}

function graph(): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 0,
    nodeCount: 0,
    edgeCount: 0,
    linkedCalls: 0,
    nodes: [],
    edges: [],
    omissions: [],
    diagnostics: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
  } as ProjectGraphSnapshot;
}

const generated = generateProject();
afterAll(() => fs.rmSync(generated.root, { recursive: true, force: true }));

describe('F15.5 CAP handler performance (synthetic)', () => {
  it('stays within frozen p95 ceilings', { timeout: 600_000 }, () => {
    const root = generated.root;
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: PROJECT,
      artifactPath: 'model/model.csn.json',
      sourceSnapshotId: 'perf',
      nowIso: NOW,
    });
    persistCsnImportSnapshot(root, csn);
    const request = { projectRoot: root, projectId: PROJECT, sourceSnapshotId: 'perf', csn, odata: null, nowIso: NOW };

    const observations = extractCapHandlerObservations({ projectRoot: root });
    const snapshot = importCapHandlers(request);
    persistCapHandlerSnapshot(root, snapshot);

    const task = { symbols: ['Service7.Items'], description: 'approve items handler', direction: 'dependencies' as const, characterBudget: 16_000 };
    const results = {
      discovery: measure(() => listCapHandlerFiles(root)),
      extraction: measure(() => extractCapHandlerObservations({ projectRoot: root })),
      binding: measure(() =>
        bindCapHandlers({ observations, csn, odata: null, configImpls: readCapConfigImpls(root).impls }),
      ),
      importEndToEnd: measure(() => importCapHandlers(request)),
      persist: measure(() => persistCapHandlerSnapshot(root, snapshot)),
      load: measure(() => loadCapHandlerSnapshot(root, { expectedProjectId: PROJECT })),
      noChangeFreshness: measure(() => assessCapHandlerFreshness(root, snapshot, { csn })),
      contextDefault: measure(() => assembleTaskContext(graph(), task)),
      contextOptIn: measure(() =>
        assembleTaskContext(graph(), task, {
          includeIntelligence: true,
          intelligence: loadPassiveIntelligenceContribution({ projectRoot: root, projectId: PROJECT }),
        }),
      ),
    };

    const optIn = assembleTaskContext(graph(), task, {
      includeIntelligence: true,
      intelligence: loadPassiveIntelligenceContribution({ projectRoot: root, projectId: PROJECT }),
    });
    const optInChars = JSON.stringify(optIn).length;
    const defaultChars = JSON.stringify(assembleTaskContext(graph(), task)).length;
    const snapshotBytes = fs.statSync(path.join(root, '.fssync/intelligence/providers/sap-cap-handlers/current.json')).size;

    const report = {
      iteration: 'F15.5',
      kind: 'handler-performance',
      environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: os.cpus().length },
      fixture: {
        services: SERVICES,
        files: generated.files,
        sourceBytes: generated.bytes,
        filesDiscovered: observations.filesDiscovered,
        filesParsed: observations.filesParsed,
        registrations: snapshot.counts.registrations,
        bindings: snapshot.counts.bindings,
        snapshotBytes,
      },
      limitsP95Ms: LIMITS_P95_MS,
      results,
      serializedChars: { contextDefault: defaultChars, contextOptIn: optInChars, budget: task.characterBudget },
    };
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'handler-performance.json'), `${JSON.stringify(report, null, 2)}\n`);

    expect(snapshot.counts.registrations).toBe(SERVICES * REGISTRATIONS_PER_SERVICE);
    expect(snapshot.services.every((s) => s.resolution === 'exact')).toBe(true);
    expect(optInChars).toBeLessThanOrEqual(task.characterBudget);
    for (const [key, limit] of Object.entries(LIMITS_P95_MS)) {
      expect(results[key as keyof typeof results].p95, key).toBeLessThanOrEqual(limit);
    }
  });
});
