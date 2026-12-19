/**
 * F15.5 context assertions (X01–X03) plus currency gating for persisted CAP handler
 * evidence packed through `includeIntelligence`. Reads persisted artifacts only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  importCapHandlers,
  importCsnArtifact,
  importODataArtifacts,
  persistCapHandlerSnapshot,
  persistCsnImportSnapshot,
  type CsnImportSnapshot,
} from '@fssync/intelligence';
import {
  assembleTaskContext,
  loadPassiveIntelligenceContribution,
  type IntelligenceCapHandlerItem,
  type IntelligenceContextSection,
} from '@fssync/context';
import type { ProjectGraphSnapshot } from '@fssync/core';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixturesRoot = path.join(repoRoot, 'packages/eval/fixtures/f15-5');
const PROJECT = 'f15-5-context';
const NOW = '2026-12-19T00:00:00.000Z';

interface ContextAssertion {
  readonly id: string;
  readonly kind: string;
  readonly expect: {
    readonly seeds: readonly string[];
    readonly description: string;
    readonly characterBudget: number;
    readonly includeRegistration?: string;
    readonly includeCallbackFile?: string;
    readonly maxChars?: number;
    readonly noDanglingReferences?: boolean;
    readonly capHandlers?: number;
  };
}

const assertions = (
  JSON.parse(fs.readFileSync(path.join(fixturesRoot, 'handler-assertions.json'), 'utf8')) as {
    assertions: ContextAssertion[];
  }
).assertions.filter((a) => a.kind === 'context');

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function stageOrders(): { root: string; csn: CsnImportSnapshot } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-5-context-'));
  tempDirs.push(root);
  fs.cpSync(path.join(fixturesRoot, 'samples/orders-js'), root, { recursive: true });
  const csn = importCsnArtifact({
    projectRoot: root,
    projectId: PROJECT,
    artifactPath: 'model/model.csn.json',
    sourceSnapshotId: 'ctx-snap',
    nowIso: NOW,
  });
  persistCsnImportSnapshot(root, csn);
  importODataArtifacts({
    projectRoot: root,
    projectId: PROJECT,
    artifactPaths: ['model/odata/OrdersService.edmx.xml'],
    sourceSnapshotId: 'ctx-snap',
    nowIso: NOW,
  });
  persistCapHandlerSnapshot(
    root,
    importCapHandlers({ projectRoot: root, projectId: PROJECT, sourceSnapshotId: 'ctx-snap', csn, nowIso: NOW }),
  );
  return { root, csn };
}

function graph(): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 0,
    nodeCount: 1,
    edgeCount: 0,
    linkedCalls: 0,
    nodes: [{ id: 'function:explorePage', type: 'FUNCTION', name: 'ExplorePage', filePath: 'app/explore.ts', location: { line: 1, column: 1 } }],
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

function assemble(
  root: string,
  seeds: readonly string[],
  description: string,
  characterBudget: number,
): { envelope: unknown; section: IntelligenceContextSection | undefined } {
  const contribution = loadPassiveIntelligenceContribution({ projectRoot: root, projectId: PROJECT });
  const envelope = assembleTaskContext(
    graph(),
    { symbols: [...seeds], description, direction: 'dependencies', characterBudget },
    { includeIntelligence: true, intelligence: contribution },
  );
  return { envelope, section: (envelope as { intelligence?: IntelligenceContextSection }).intelligence };
}

function pack(root: string, seeds: readonly string[], description: string, characterBudget: number): IntelligenceContextSection {
  const { section } = assemble(root, seeds, description, characterBudget);
  if (!section) throw new Error('intelligence section omitted');
  return section;
}

/** Every reference in a packed handler item must resolve against the working tree and CSN. */
function invalidReferences(root: string, csn: CsnImportSnapshot, items: readonly IntelligenceCapHandlerItem[]): string[] {
  const defs = new Map(csn.definitions.map((d) => [d.qualifiedName, d]));
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.bindingId)) problems.push(`duplicate ${item.bindingId}`);
    ids.add(item.bindingId);
    for (const file of [item.file, item.callback.file]) {
      if (file && !fs.existsSync(path.join(root, file))) problems.push(`missing file ${file}`);
    }
    if (item.service && !defs.has(item.service)) problems.push(`unknown service ${item.service}`);
    if (item.target && item.resolution !== 'unresolved' && !defs.has(item.target)) problems.push(`unknown target ${item.target}`);
    if (item.operation) {
      const owner = item.operation.slice(0, item.operation.lastIndexOf('.'));
      const name = item.operation.slice(item.operation.lastIndexOf('.') + 1);
      const known = defs.has(item.operation) || defs.get(owner)?.operations.some((o) => o.name === name);
      if (!known) problems.push(`unknown operation ${item.operation}`);
    }
    const lines = fs.readFileSync(path.join(root, item.file), 'utf8').split('\n');
    if (item.startLine > lines.length) problems.push(`span out of range ${item.registrationId}`);
  }
  return problems;
}

describe('F15.5 handler context (X01–X03)', () => {
  it('has the three frozen context assertions', () => {
    expect(assertions.map((a) => a.id)).toEqual(['X01', 'X02', 'X03']);
  });

  for (const a of assertions) {
    it(`${a.id}`, () => {
      const { root, csn } = stageOrders();
      const { envelope, section } = assemble(root, a.expect.seeds, a.expect.description, a.expect.characterBudget);
      const items = section?.capHandlers ?? [];
      expect(invalidReferences(root, csn, items)).toEqual([]);
      expect(items.every((i) => i.runtimeProven === false && i.claimClass === 'static-source-observation')).toBe(true);
      if (a.expect.includeRegistration) {
        expect(items.map((i) => i.registrationId)).toContain(a.expect.includeRegistration);
      }
      if (a.expect.includeCallbackFile) {
        expect(items.some((i) => i.callback.file === a.expect.includeCallbackFile)).toBe(true);
      }
      if (a.expect.maxChars !== undefined) {
        expect(JSON.stringify(envelope).length).toBeLessThanOrEqual(a.expect.maxChars);
      }
      if (a.expect.capHandlers !== undefined) expect(items.length).toBe(a.expect.capHandlers);
      console.log(
        JSON.stringify({
          id: a.id,
          envelopeChars: JSON.stringify(envelope).length,
          sectionPresent: section !== undefined,
          capHandlers: items.length,
          omittedCapHandlers: section?.omittedByBudget.capHandlers ?? null,
          compacted: section?.diagnostics.some((d) => d.code === 'INTELLIGENCE_CAP_HANDLER_DETAIL_COMPACTED') ?? false,
        }),
      );
      expect(JSON.stringify(envelope)).not.toMatch(/FSSYNC_SENTINEL|BEGIN PRIVATE KEY/);
    });
  }

  it('never presents handlers from an edited callback file as current', () => {
    const { root } = stageOrders();
    fs.appendFileSync(path.join(root, 'srv/lib/order-handlers.js'), '\n// edited\n');
    const section = pack(root, ['OrdersService.Orders'], 'cancel order', 40_000);
    const ids = (section.capHandlers ?? []).map((i) => i.registrationId);
    expect(ids).not.toContain('srv/orders-service.js#19:3#on');
    expect(ids).not.toContain('srv/orders-service.js#21:3#on');
    expect(ids).toContain('srv/orders-service.js#8:3#before');
    expect(section.diagnostics.map((d) => d.code)).toContain('INTELLIGENCE_CAP_HANDLERS_PARTIALLY_STALE');
  });

  it('gates all handler evidence when the CSN model changed after binding', () => {
    const { root } = stageOrders();
    const csnPath = path.join(root, 'model/model.csn.json');
    const model = JSON.parse(fs.readFileSync(csnPath, 'utf8')) as { definitions: Record<string, unknown> };
    delete model.definitions['OrdersService.countOpen'];
    fs.writeFileSync(csnPath, JSON.stringify(model));
    persistCsnImportSnapshot(
      root,
      importCsnArtifact({ projectRoot: root, projectId: PROJECT, artifactPath: 'model/model.csn.json', sourceSnapshotId: 'ctx-snap-2', nowIso: NOW }),
    );
    const section = pack(root, ['OrdersService.Orders'], 'orders', 40_000);
    expect(section.capHandlers).toEqual([]);
    expect(section.providers.find((p) => p.providerId === 'sap-cap-handlers')?.currency).toBe('stale');
    expect(section.diagnostics.map((d) => d.code)).toContain('INTELLIGENCE_CAP_HANDLERS_GATED');
  });

  it('leaves the section shape unchanged when no handler snapshot exists', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-5-context-none-'));
    tempDirs.push(root);
    const section = pack(root, ['Anything'], 'none', 40_000);
    expect('capHandlers' in section).toBe(false);
    expect('capHandlers' in section.omittedByBudget).toBe(false);
    expect(section.providers.some((p) => p.providerId === 'sap-cap-handlers')).toBe(false);
  });
});
