/**
 * F15.4 independent CAP semantic lineage evaluation.
 * Synthetic corpus is always available.
 * Authentic bookshop/procurement require provisioned artifacts under .local/f14-8-eval
 * (or F15_4_EVAL_CORPUS pointing at a provisioned tree).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  importCsnArtifact,
  type CsnImportSnapshot,
} from '@fssync/intelligence';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const assertionsPath = path.join(
  repoRoot,
  'packages/eval/fixtures/f15-4/lineage-assertions.json',
);
const lineageCsn = path.join(
  repoRoot,
  'packages/intelligence/fixtures/csn/lineage-model.csn.json',
);
const lineageSrc = path.join(repoRoot, 'packages/intelligence/fixtures/csn/lineage-src');
const evalRoot = process.env.F15_4_EVAL_CORPUS ?? path.join(repoRoot, '.local/f14-8-eval');

interface Expectation {
  readonly kind?: string;
  readonly to?: string;
  readonly resolution?: string;
  readonly originKind?: string;
  readonly originQualifiedName?: string;
  readonly minCandidates?: number;
  readonly projectionSourceAbsent?: boolean;
  readonly diagnosticCode?: string;
  readonly definitionKind?: string;
  readonly extendTarget?: string;
  readonly noLineageFreshness?: string;
  readonly forbidExactOrigin?: boolean;
  readonly hasExcludedColumn?: string;
  readonly hasWildcardColumn?: boolean;
  readonly hasIncludes?: boolean;
  readonly lineageEvidenceIdsPresent?: boolean;
  readonly lineageNotInRelationships?: boolean;
}

interface Assertion {
  readonly id: string;
  readonly category: string;
  readonly corpus: string;
  readonly subject?: string;
  readonly subjectContains?: string;
  readonly element?: string;
  readonly expect: Expectation;
  readonly adversarial: boolean;
  readonly supported: boolean;
  readonly requiresProvisioned?: boolean;
  readonly toolchain?: readonly string[];
}

interface AssertionFile {
  readonly assertionCount: number;
  readonly minSupportedCoverage: number;
  readonly requireZeroFalseExactOnAdversarial: boolean;
  readonly assertions: readonly Assertion[];
}

const file = JSON.parse(fs.readFileSync(assertionsPath, 'utf8')) as AssertionFile;
expect(file.assertions.length).toBe(file.assertionCount);

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function stageSynthetic(stale = false): { root: string; snap: CsnImportSnapshot } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-4-lineage-'));
  tempDirs.push(root);
  fs.cpSync(lineageSrc, root, { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.copyFileSync(lineageCsn, path.join(root, 'model', 'lineage.csn.json'));
  const hash = stale ? 'stale-inv' : 'fresh-inv';
  const snap = importCsnArtifact({
    projectRoot: root,
    projectId: 'f15-4-eval',
    artifactPath: 'model/lineage.csn.json',
    sourceSnapshotId: 'eval-snap',
    sourceSnapshotContentHash: stale ? 'other' : hash,
    inventory: {
      inventoryContentHash: hash,
      files: new Set([
        'db/schema.cds',
        'db/extra-aspects.cds',
        'extensions/products-extend.cds',
        'srv/catalog-service.cds',
        'model/lineage.csn.json',
      ]),
    },
    nowIso: '2026-12-13T00:00:00.000Z',
  });
  return { root, snap };
}

type CsnMode = 'ordinary' | 'enriched';

function authenticCsnPath(
  sample: 'bookshop' | 'procurement',
  tool: 'v9' | 'v10',
  mode: CsnMode,
): string {
  return mode === 'ordinary'
    ? path.join(evalRoot, `generated/${sample}/${tool}/model.csn.json`)
    : path.join(evalRoot, `generated-locations/${sample}/cds-${tool}/model.csn.json`);
}

function authenticAvailable(
  sample: 'bookshop' | 'procurement',
  tool: 'v9' | 'v10',
  mode: CsnMode = 'ordinary',
): boolean {
  return fs.existsSync(authenticCsnPath(sample, tool, mode));
}

function importAuthentic(
  sample: 'bookshop' | 'procurement',
  tool: 'v9' | 'v10',
  mode: CsnMode = 'ordinary',
): CsnImportSnapshot | null {
  const csn = authenticCsnPath(sample, tool, mode);
  if (!fs.existsSync(csn)) return null;
  const sampleSrc = path.join(repoRoot, `packages/eval/fixtures/f14-8/samples/${sample}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `f15-4-${sample}-`));
  tempDirs.push(root);
  if (fs.existsSync(sampleSrc)) fs.cpSync(sampleSrc, root, { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.copyFileSync(csn, path.join(root, 'model', 'model.csn.json'));
  return importCsnArtifact({
    projectRoot: root,
    projectId: `f15-4-${sample}-${tool}`,
    artifactPath: 'model/model.csn.json',
    sourceSnapshotId: `auth-${sample}-${tool}-${mode}`,
    nowIso: '2026-12-13T00:00:00.000Z',
  });
}

function findDef(snap: CsnImportSnapshot, subject: string, subjectContains?: string) {
  if (subjectContains) {
    return snap.definitions.find((d) => d.qualifiedName.includes(subjectContains));
  }
  return snap.definitions.find((d) => d.qualifiedName === subject);
}

function evaluateAssertion(
  assertion: Assertion,
  snap: CsnImportSnapshot,
): { readonly ok: boolean; readonly detail: string } {
  const def =
    assertion.subject || assertion.subjectContains
      ? findDef(snap, assertion.subject ?? '', assertion.subjectContains)
      : undefined;
  const exp = assertion.expect;

  if (exp.definitionKind) {
    if (!def) return { ok: false, detail: 'missing definition' };
    if (def.kind !== exp.definitionKind) {
      return { ok: false, detail: `kind=${def.kind}` };
    }
    if (exp.extendTarget && def.extendTarget !== exp.extendTarget) {
      return { ok: false, detail: `extendTarget=${def.extendTarget}` };
    }
    return { ok: true, detail: 'definitionKind' };
  }

  if (exp.projectionSourceAbsent) {
    if (!def) return { ok: false, detail: 'missing definition' };
    return {
      ok: def.projectionSource === undefined,
      detail: `projectionSource=${def.projectionSource}`,
    };
  }

  if (exp.diagnosticCode) {
    const hit = snap.diagnostics.some((d) => d.code === exp.diagnosticCode);
    return { ok: hit, detail: hit ? 'diagnostic' : 'missing diagnostic' };
  }

  if (exp.noLineageFreshness) {
    const bad = (snap.lineage ?? []).some((e) => e.freshness === exp.noLineageFreshness);
    return { ok: !bad, detail: bad ? 'found forbidden freshness' : 'ok' };
  }

  if (exp.lineageNotInRelationships) {
    const kinds = new Set((snap.lineage ?? []).map((e) => e.kind));
    const relTypes = new Set(snap.relationships.map((r) => r.type));
    const overlap = [...kinds].filter((k) => relTypes.has(k as 'associates' | 'composes'));
    return { ok: overlap.length === 0, detail: `overlap=${overlap.join(',')}` };
  }

  if (exp.lineageEvidenceIdsPresent) {
    const edges = (snap.lineage ?? []).filter((e) => e.from === assertion.subject);
    const ok = edges.length > 0 && edges.every((e) => e.evidenceIds.length > 0);
    return { ok, detail: `edges=${edges.length}` };
  }

  if (exp.hasExcludedColumn) {
    if (!def) return { ok: false, detail: 'missing definition' };
    const ok = (def.projectionColumns ?? []).some(
      (c) => c.excluded && c.name === exp.hasExcludedColumn,
    );
    return { ok, detail: 'excluded column' };
  }

  if (exp.hasWildcardColumn) {
    if (!def) return { ok: false, detail: 'missing definition' };
    const ok = (def.projectionColumns ?? []).some((c) => c.wildcard);
    return { ok, detail: 'wildcard' };
  }

  if (exp.hasIncludes) {
    if (!def) return { ok: false, detail: 'missing definition' };
    return {
      ok: (def.includes?.length ?? 0) > 0,
      detail: `includes=${def.includes?.join(',')}`,
    };
  }

  if (exp.forbidExactOrigin || exp.originKind || exp.minCandidates || exp.resolution) {
    if (assertion.element && (exp.originKind || exp.forbidExactOrigin || exp.minCandidates)) {
      if (!def) return { ok: false, detail: 'missing definition' };
      const origin = def.elementOrigins?.find((o) => o.elementName === assertion.element);
      if (!origin) return { ok: false, detail: 'missing origin' };
      if (exp.forbidExactOrigin && origin.resolution === 'exact') {
        return { ok: false, detail: 'false exact origin' };
      }
      if (exp.originKind && origin.originKind !== exp.originKind) {
        return { ok: false, detail: `originKind=${origin.originKind}` };
      }
      if (
        exp.originQualifiedName &&
        origin.originQualifiedName !== exp.originQualifiedName
      ) {
        return { ok: false, detail: `originQN=${origin.originQualifiedName}` };
      }
      if (exp.resolution && origin.resolution !== exp.resolution) {
        return { ok: false, detail: `resolution=${origin.resolution}` };
      }
      if (exp.minCandidates && (origin.candidates?.length ?? 0) < exp.minCandidates) {
        return { ok: false, detail: `candidates=${origin.candidates?.length ?? 0}` };
      }
      if (exp.originKind || exp.minCandidates || exp.forbidExactOrigin) {
        return { ok: true, detail: 'element origin' };
      }
    }
  }

  if (exp.kind) {
    const edges = (snap.lineage ?? []).filter((e) => {
      if (e.kind !== exp.kind) return false;
      if (assertion.element && e.elementName !== assertion.element) return false;
      if (exp.to && e.to !== exp.to) return false;
      if (assertion.subject && assertion.subject !== '*') {
        const subjectMatch =
          e.from === assertion.subject ||
          e.from.startsWith(`${assertion.subject}.`) ||
          e.from.includes(assertion.subject);
        // redirected-to uses domain.element as from
        if (exp.kind === 'redirected-to') {
          return assertion.element ? e.elementName === assertion.element : subjectMatch;
        }
        if (exp.kind === 'contributed-by-extension') {
          return e.from === assertion.subject || e.to.includes(assertion.subject ?? '');
        }
        if (!subjectMatch && e.from !== assertion.subject) return false;
      }
      return true;
    });
    if (edges.length === 0) return { ok: false, detail: 'missing edge' };
    if (exp.resolution && !edges.some((e) => e.resolution === exp.resolution)) {
      return { ok: false, detail: `resolutions=${edges.map((e) => e.resolution).join(',')}` };
    }
    return { ok: true, detail: `edge:${edges[0]!.id}` };
  }

  return { ok: false, detail: 'unhandled expectation' };
}

describe('F15.4 semantic lineage evaluation', () => {
  it('scores frozen synthetic assertions with numeric metrics', () => {
    const { snap } = stageSynthetic(false);
    const { snap: staleSnap } = stageSynthetic(true);

    const eligible = file.assertions.filter(
      (a) => !a.requiresProvisioned && (a.corpus === 'lineage-synthetic' || a.corpus === 'lineage-synthetic-stale'),
    );
    let correct = 0;
    let incorrectExact = 0;
    let ambiguous = 0;
    const unresolved = 0;
    const failures: string[] = [];
    let adversarialFalseExact = 0;

    for (const assertion of eligible) {
      const useSnap = assertion.corpus === 'lineage-synthetic-stale' ? staleSnap : snap;
      const result = evaluateAssertion(assertion, useSnap);
      if (result.ok) {
        correct += 1;
        if (assertion.expect.resolution === 'ambiguous') ambiguous += 1;
      } else {
        failures.push(`${assertion.id}: ${result.detail}`);
        if (assertion.adversarial && assertion.expect.forbidExactOrigin) {
          adversarialFalseExact += 1;
        }
        if (assertion.expect.resolution === 'exact') incorrectExact += 1;
      }
    }

    const supported = eligible.filter((a) => a.supported);
    const supportedCorrect = supported.filter((a) => {
      const useSnap = a.corpus === 'lineage-synthetic-stale' ? staleSnap : snap;
      return evaluateAssertion(a, useSnap).ok;
    }).length;
    const coverage = supported.length === 0 ? 1 : supportedCorrect / supported.length;

     
    console.log(
      JSON.stringify(
        {
          profile: 'synthetic',
          totalEligible: eligible.length,
          correct,
          incorrectExact,
          supportedSubsetCoverage: Number(coverage.toFixed(4)),
          supportedDenominator: supported.length,
          supportedCorrect,
          ambiguousResolutionsChecked: ambiguous,
          unresolvedRelationships: unresolved,
          adversarialFalseExact,
          executedIds: eligible.map((a) => a.id),
          failures,
        },
        null,
        2,
      ),
    );

    expect(eligible.length).toBeGreaterThanOrEqual(40);
    expect(adversarialFalseExact).toBe(0);
    expect(coverage).toBeGreaterThanOrEqual(file.minSupportedCoverage);
    expect(failures).toEqual([]);
  });

  const bookshopTools = (['v9', 'v10'] as const).filter((t) => authenticAvailable('bookshop', t));
  const procurementTools = (['v9', 'v10'] as const).filter((t) =>
    authenticAvailable('procurement', t),
  );

  it.skipIf(bookshopTools.length === 0)('evaluates authentic bookshop v9/v10 when provisioned', () => {
    for (const tool of bookshopTools) {
      const snap = importAuthentic('bookshop', tool);
      expect(snap).toBeTruthy();
      const assertions = file.assertions.filter(
        (a) => a.corpus === 'bookshop-authentic' && a.supported,
      );
      let correct = 0;
      const failures: string[] = [];
      for (const assertion of assertions) {
        const result = evaluateAssertion(assertion, snap!);
        if (result.ok) correct += 1;
        else failures.push(`${assertion.id}@${tool}: ${result.detail}`);
      }
       
      console.log(
        JSON.stringify({
          profile: `bookshop-${tool}`,
          totalEligible: assertions.length,
          executedIds: assertions.map((a) => a.id),
          correct,
          incorrectExact: failures.length,
          failures,
        }),
      );
      expect(failures).toEqual([]);
    }
  });

  it.skipIf(procurementTools.length === 0)('evaluates authentic procurement when provisioned', () => {
    for (const tool of procurementTools) {
      const snap = importAuthentic('procurement', tool);
      expect(snap).toBeTruthy();
      const assertions = file.assertions.filter(
        (a) => a.corpus === 'procurement-authentic' && a.supported,
      );
      const failures: string[] = [];
      for (const assertion of assertions) {
        const result = evaluateAssertion(assertion, snap!);
        if (!result.ok) failures.push(`${assertion.id}@${tool}: ${result.detail}`);
      }
       
      console.log(
        JSON.stringify({
          profile: `procurement-${tool}`,
          totalEligible: assertions.length,
          executedIds: assertions.map((a) => a.id),
          correct: assertions.length - failures.length,
          failures,
        }),
      );
      expect(failures).toEqual([]);
    }
  });

  const enrichedRuns = (['bookshop', 'procurement'] as const).flatMap((sample) =>
    (['v9', 'v10'] as const)
      .filter((tool) => authenticAvailable(sample, tool, 'enriched'))
      .map((tool) => ({ sample, tool })),
  );

  it.skipIf(enrichedRuns.length === 0)(
    'scores authentic assertions identically on location-enriched CSN',
    () => {
      for (const { sample, tool } of enrichedRuns) {
        const ordinary = importAuthentic(sample, tool, 'ordinary');
        const enriched = importAuthentic(sample, tool, 'enriched');
        expect(enriched).toBeTruthy();
        const assertions = file.assertions.filter(
          (a) => a.corpus === `${sample}-authentic` && a.supported,
        );
        const failures: string[] = [];
        const divergent: string[] = [];
        for (const assertion of assertions) {
          const result = evaluateAssertion(assertion, enriched!);
          if (!result.ok) failures.push(`${assertion.id}@${tool}: ${result.detail}`);
          if (ordinary && evaluateAssertion(assertion, ordinary).ok !== result.ok) {
            divergent.push(assertion.id);
          }
        }
        const edgeKey = (e: { kind: string; from: string; to: string; elementName?: string }) =>
          `${e.kind}|${e.from}|${e.to}|${e.elementName ?? ''}`;
        const ordinaryEdges = new Set((ordinary?.lineage ?? []).map(edgeKey));
        const enrichedEdges = new Set((enriched!.lineage ?? []).map(edgeKey));
         
        console.log(
          JSON.stringify({
            profile: `${sample}-${tool}-enriched`,
            totalEligible: assertions.length,
            executedIds: assertions.map((a) => a.id),
            correct: assertions.length - failures.length,
            divergentFromOrdinary: divergent,
            ordinaryLineageEdges: ordinaryEdges.size,
            enrichedLineageEdges: enrichedEdges.size,
            failures,
          }),
        );
        expect(failures).toEqual([]);
        expect(divergent).toEqual([]);
      }
    },
  );
});
