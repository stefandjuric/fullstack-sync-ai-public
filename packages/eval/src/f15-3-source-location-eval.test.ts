/**
 * F15.3 authentic CAP source-location evaluation.
 * Requires: node packages/eval/scripts/f14-8-provision-corpus.mjs
 *           node packages/eval/scripts/f15-3-enrich-csn-locations.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  importCsnArtifact,
  projectCsnModel,
  type CsnImportSnapshot,
} from '@fssync/intelligence';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const evalRoot = path.join(repoRoot, '.local/f14-8-eval');
const locationsRoot = path.join(evalRoot, 'generated-locations');

function authenticLocationsAvailable(): boolean {
  return fs.existsSync(path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'));
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpCopy(sample: 'bookshop' | 'procurement'): string {
  const src =
    sample === 'bookshop'
      ? path.join(evalRoot, 'checkouts/bookshop')
      : path.join(evalRoot, 'samples/procurement');
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), `f15-3-${sample}-`));
  tempDirs.push(dest);
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}

function importLocated(
  projectRoot: string,
  artifactAbs: string,
): CsnImportSnapshot {
  const rel = 'model/model.csn.json';
  const dest = path.join(projectRoot, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(artifactAbs, dest);
  return importCsnArtifact({
    projectRoot,
    projectId: 'f15-3-eval',
    artifactPath: rel,
    sourceSnapshotId: 'f15-3-eval',
    nowIso: '2026-12-11T10:00:00.000Z',
  });
}

/** Frozen ground-truth navigation tasks (bookshop). */
const BOOKSHOP_TASKS = [
  { id: 'e1', qualified: 'sap.capire.bookshop.Books', kind: 'entity' },
  { id: 'e2', qualified: 'sap.capire.bookshop.Authors', kind: 'entity' },
  { id: 'e3', qualified: 'CatalogService', kind: 'service' },
  { id: 'e4', qualified: 'CatalogService.Books', kind: 'projection' },
  { id: 'e5', qualified: 'AdminService', kind: 'service' },
] as const;

describe.skipIf(!authenticLocationsAvailable())('F15.3 authentic source locations', () => {
  it('resolves bookshop v9 declaration files without fabricating missing starts', () => {
    const root = tmpCopy('bookshop');
    const snap = importLocated(
      root,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );
    const byQ = new Map(snap.definitions.map((d) => [d.qualifiedName, d]));
    let correctFile = 0;
    let verified = 0;
    let startOnlyOrNameToken = 0;
    for (const task of BOOKSHOP_TASKS) {
      const def = byQ.get(task.qualified);
      expect(def, task.qualified).toBeDefined();
      expect(def!.location?.startLine).toBeTypeOf('number');
      expect(def!.location?.resolvedPath).toBeTruthy();
      expect(def!.location?.resolvedPath?.startsWith('/') || def!.location?.resolvedPath?.includes('..')).toBe(
        false,
      );
      if (def!.location?.locationOrigin === 'source-verified') verified += 1;
      // Historical F15.3 weakness: suffix-only file scoring. F15.3.1 evaluates
      // exact relative paths separately (see f15-3-1-source-navigation-eval).
      if (def!.location?.resolvedPath?.endsWith('.cds')) correctFile += 1;
      if (
        def!.location?.spanCompleteness === 'declaration-verified' ||
        def!.location?.spanCompleteness === 'start-only' ||
        def!.location?.spanCompleteness === 'name-token'
      ) {
        // F15.3.1 may upgrade to declaration-verified; count as located span.
        startOnlyOrNameToken += 1;
      }
    }
    expect(correctFile).toBe(BOOKSHOP_TASKS.length);
    expect(verified).toBeGreaterThan(0);
    expect(startOnlyOrNameToken).toBe(BOOKSHOP_TASKS.length);

    const proj = projectCsnModel(snap);
    const books = proj.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.file).toMatch(/\.cds$/);
    expect(books?.startLine).toBeGreaterThan(0);
    expect(books?.origin).toBe('source-verified');
  });

  it('resolves procurement entities and operations with qualified identities', () => {
    const root = tmpCopy('procurement');
    const snap = importLocated(
      root,
      path.join(locationsRoot, 'procurement/cds-v9/model.csn.json'),
    );
    const req = snap.definitions.find((d) =>
      d.qualifiedName.includes('PurchaseRequisitions'),
    );
    expect(req?.location?.resolvedPath).toMatch(/\.cds$/);
    expect(req?.location?.locationFreshness).toBe('current');
    // Bound/unbound ops may appear as nested operations or as action/function defs.
    const nestedOps = snap.definitions.flatMap((d) => d.operations);
    const opDefs = snap.definitions.filter(
      (d) => d.kind === 'action' || d.kind === 'function',
    );
    expect(nestedOps.length + opDefs.length).toBeGreaterThan(0);
    const locatedOps = [
      ...nestedOps.filter((o) => o.location?.startLine != null),
      ...opDefs.filter((d) => d.location?.startLine != null),
    ];
    expect(locatedOps.length).toBeGreaterThan(0);
  });

  it('mutation: insert lines before declaration invalidates current claim', () => {
    const root = tmpCopy('bookshop');
    const snap = importLocated(
      root,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.location?.locationFreshness).toBe('current');
    const file = books!.location!.resolvedPath!;
    const abs = path.join(root, file);
    const original = fs.readFileSync(abs, 'utf8');
    const padding = Array.from({ length: 12 }, (_, i) => `// mutation padding ${i}`).join('\n');
    fs.writeFileSync(abs, `${padding}\n${original}`);
    const again = importLocated(
      root,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );
    const books2 = again.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books2?.location?.locationFreshness).not.toBe('current');
    expect(['stale', 'missing-source', 'unknown']).toContain(books2?.location?.locationFreshness);
  });

  it('mutation: delete source file yields missing-source', () => {
    const root = tmpCopy('bookshop');
    const snap = importLocated(
      root,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    const file = books!.location!.resolvedPath!;
    fs.rmSync(path.join(root, file));
    const again = importLocated(
      root,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );
    const books2 = again.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books2?.location?.locationFreshness).toBe('missing-source');
  });

  it('default F14.8 artifacts without $location resolve via index without false paths', () => {
    const root = tmpCopy('bookshop');
    const defaultArtifact = path.join(evalRoot, 'generated/bookshop/v9/model.csn.json');
    const snap = importLocated(root, defaultArtifact);
    // F15.3.1: ordinary CSN may gain index-backed starts; never invent absolute/escape paths.
    const withStart = snap.definitions.filter((d) => d.location?.startLine != null);
    expect(withStart.length).toBeGreaterThan(0);
    for (const def of withStart) {
      expect(def.location?.resolvedPath?.startsWith('/') || def.location?.resolvedPath?.includes('..')).toBe(
        false,
      );
      expect(def.location?.resolvedPath?.endsWith('.cds')).toBe(true);
    }
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.location?.resolvedPath).toBe('db/schema.cds');
    // Normalize still emits missing-$location diagnostics for definitions lacking compiler coords.
    expect(
      snap.diagnostics.some(
        (d) => d.code === 'source-location-missing' || d.code === 'source-location-unresolved',
      ),
    ).toBe(true);
  });
});
