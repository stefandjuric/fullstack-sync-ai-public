import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  changeImpact,
  compareArms,
  createTempEvalRoot,
  evaluateCacheIdentity,
  evaluatePublicationIntegrity,
  generateSyntheticDataset,
  loadArmA,
  loadArmB,
  loadArmC,
  loadArmD,
  lookupQualified,
  persistAndLoadArmE,
  persistArmA,
  persistArmB,
  persistArmC,
  persistArmD,
} from './storage-eval.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('F14-R8 storage-eval unit', () => {
  it('generates deterministic synthetic datasets with non-uniform structure', () => {
    const a = generateSyntheticDataset({ nodeCount: 200, edgeCount: 800, seed: 42 });
    const b = generateSyntheticDataset({ nodeCount: 200, edgeCount: 800, seed: 42 });
    expect(a.corpusFingerprint).toBe(b.corpusFingerprint);
    expect(a.characteristics.maxOutDegree).toBeGreaterThan(5);
    expect(a.characteristics.ambiguousNameCount).toBeGreaterThan(0);
    expect(a.synthetic).toBe(true);
  });

  it('preserves node/edge equivalence across arms A–D', () => {
    const root = createTempEvalRoot('fssync-r8-eq-');
    tempDirs.push(root);
    const dataset = generateSyntheticDataset({ nodeCount: 120, edgeCount: 400, seed: 7 });
    persistArmA(root, dataset);
    persistArmB(root, dataset);
    persistArmC(root, dataset);
    persistArmD(root, dataset);

    const a = loadArmA(root);
    const b = loadArmB(root);
    const c = loadArmC(root);
    c.lazyLoadEdges?.();
    const d = loadArmD(root);

    const probes = {
      qualifiedNames: dataset.nodes.slice(0, 10).map((n) => n.qualifiedName),
      impactSeeds: dataset.nodes.slice(0, 5).map((n) => n.id),
    };

    for (const other of [b, c, d]) {
      const eq = compareArms(a, other, probes);
      expect(eq.unexplainedDivergences, eq.details.join('; ')).toBe(0);
      expect(eq.nodeIdsEqual).toBe(true);
      expect(eq.edgeSetsEqual).toBe(true);
      expect(eq.impactEqual).toBe(true);
    }
  });

  it('Arm C rejects mixed-generation edge loads', () => {
    const root = createTempEvalRoot('fssync-r8-mix-');
    tempDirs.push(root);
    const dataset = generateSyntheticDataset({ nodeCount: 40, edgeCount: 80, seed: 9 });
    persistArmC(root, dataset);
    const edgesPath = path.join(root, 'C', 'edges.json');
    const edges = JSON.parse(fs.readFileSync(edgesPath, 'utf8')) as { generationId: string };
    edges.generationId = 'tampered';
    fs.writeFileSync(edgesPath, JSON.stringify(edges), 'utf8');
    const loaded = loadArmC(root);
    expect(() => loaded.lazyLoadEdges?.()).toThrow(/mixed-generation/);
  });

  it('publication integrity cases pass on disposable dirs', () => {
    const root = path.join(os.tmpdir(), `fssync-r8-integrity-${process.pid}`);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    tempDirs.push(root);
    const results = evaluatePublicationIntegrity(root);
    for (const r of results) {
      expect(r.passed, `${r.caseId}: ${r.detail}`).toBe(true);
    }
  });

  it('cache identity cases pass', () => {
    for (const r of evaluateCacheIdentity()) {
      expect(r.passed, `${r.caseId}: ${r.detail}`).toBe(true);
    }
  });

  it('optional SQLite research arm preserves lookups when available', () => {
    const root = createTempEvalRoot('fssync-r8-sqlite-');
    tempDirs.push(root);
    const dataset = generateSyntheticDataset({ nodeCount: 80, edgeCount: 200, seed: 11 });
    persistArmA(root, dataset);
    const a = loadArmA(root);
    const e = persistAndLoadArmE(root, dataset);
    if (e.deferredReason) {
      expect(e.deferredReason.length).toBeGreaterThan(0);
      return;
    }
    expect(e.loaded).toBeDefined();
    const probes = {
      qualifiedNames: dataset.nodes.slice(0, 5).map((n) => n.qualifiedName),
      impactSeeds: dataset.nodes.slice(0, 3).map((n) => n.id),
    };
    const eq = compareArms(a, e.loaded!, probes);
    expect(eq.unexplainedDivergences, eq.details.join('; ')).toBe(0);
    expect(lookupQualified(e.loaded!.indexes, probes.qualifiedNames[0]!).length).toBeGreaterThan(0);
    expect(changeImpact(e.loaded!.indexes, probes.impactSeeds[0]!).length).toBeGreaterThanOrEqual(0);
    e.loaded!.close?.();
  });
});
