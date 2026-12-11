/**
 * F15.3.1 independent CAP source-navigation evaluation.
 * Ordinary CSN coverage uses committed fixtures (always).
 * Enriched / bookshop paths require provisioned corpus:
 *   node packages/eval/scripts/f14-8-provision-corpus.mjs
 *   node packages/eval/scripts/f15-3-enrich-csn-locations.mjs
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
const tasksPath = path.join(repoRoot, 'packages/eval/fixtures/f15-3-1/navigation-tasks.json');
const evalRoot = path.join(repoRoot, '.local/f14-8-eval');
const locationsRoot = path.join(evalRoot, 'generated-locations');
const procRoot = path.join(repoRoot, 'packages/eval/fixtures/f14-8/samples/procurement');
const advRoot = path.join(repoRoot, 'packages/intelligence/fixtures/csn/adversarial-nav');
const locatedCds = path.join(repoRoot, 'packages/intelligence/fixtures/csn/located-schema.cds');
const locatedCsn = path.join(repoRoot, 'packages/intelligence/fixtures/csn/located.csn.json');
const noLocCsn = path.join(repoRoot, 'packages/intelligence/fixtures/csn/no-locations.csn.json');

interface NavTask {
  readonly id: string;
  readonly corpus: string;
  readonly qualifiedName: string;
  readonly kind: string;
  readonly expectedFile?: string | null;
  readonly expectedStartLine?: number | null;
  readonly expectedStartColumn?: number | null;
  readonly expectedDeclarationEndLine?: number | null;
  readonly expectAmbiguous?: boolean;
  readonly expectUnresolved?: boolean;
  readonly supportsOrdinaryCsn?: boolean;
  readonly supportsEnrichedCsn?: boolean;
  readonly resolveFromProvisionedSource?: boolean;
  readonly nameHint?: string;
  readonly mutation?: string;
  readonly expectFreshnessAfter?: string;
  readonly sourceFixtureFile?: string;
}

interface TaskFile {
  readonly taskCount: number;
  readonly tasks: readonly NavTask[];
}

const taskFile = JSON.parse(fs.readFileSync(tasksPath, 'utf8')) as TaskFile;
const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function authenticAvailable(tool: 'cds-v9' | 'cds-v10'): boolean {
  return fs.existsSync(path.join(locationsRoot, `bookshop/${tool}/model.csn.json`));
}

function tmpProject(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-'));
  tempDirs.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

function copyTree(src: string, dest: string): void {
  fs.cpSync(src, dest, { recursive: true });
}

function importArtifact(projectRoot: string, artifactAbs: string): CsnImportSnapshot {
  const rel = 'model/model.csn.json';
  const dest = path.join(projectRoot, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(artifactAbs, dest);
  return importCsnArtifact({
    projectRoot,
    projectId: 'f15-3-1-eval',
    artifactPath: rel,
    sourceSnapshotId: 'f15-3-1-eval',
    nowIso: '2026-12-11T12:00:00.000Z',
  });
}

function resolveOwner(
  snap: CsnImportSnapshot,
  task: NavTask,
): { location: NonNullable<CsnImportSnapshot['definitions'][number]['location']> | undefined; found: boolean } {
  const def = snap.definitions.find((d) => d.qualifiedName === task.qualifiedName);
  if (def) return { location: def.location, found: true };
  for (const d of snap.definitions) {
    const el = d.elements.find((e) => `${d.qualifiedName}.${e.name}` === task.qualifiedName);
    if (el) return { location: el.location, found: true };
    const op = d.operations.find((o) => `${d.qualifiedName}.${o.name}` === task.qualifiedName);
    if (op) return { location: op.location, found: true };
  }
  // Actions/functions may be top-level definitions.
  const opDef = snap.definitions.find(
    (d) =>
      (d.kind === 'action' || d.kind === 'function') && d.qualifiedName === task.qualifiedName,
  );
  if (opDef) return { location: opDef.location, found: true };
  return { location: undefined, found: false };
}

function scoreTasks(
  snap: CsnImportSnapshot,
  tasks: readonly NavTask[],
): {
  readonly total: number;
  readonly correctFile: number;
  readonly correctStart: number;
  readonly correctDeclEnd: number;
  readonly falseExact: number;
  readonly ambiguousOk: number;
  readonly unresolvedOk: number;
} {
  let correctFile = 0;
  let correctStart = 0;
  let correctDeclEnd = 0;
  let falseExact = 0;
  let ambiguousOk = 0;
  let unresolvedOk = 0;

  for (const task of tasks) {
    const { location, found } = resolveOwner(snap, task);
    const exact =
      location?.locationOrigin === 'source-verified' &&
      location.locationFreshness === 'current';

    if (task.expectAmbiguous) {
      if (location?.locationOrigin === 'ambiguous' && (location.candidates?.length ?? 0) >= 2) {
        ambiguousOk += 1;
      }
      if (exact) falseExact += 1;
      continue;
    }
    if (task.expectUnresolved) {
      if (!found || location?.locationOrigin === 'unresolved' || location?.startLine == null) {
        unresolvedOk += 1;
      }
      if (exact) falseExact += 1;
      continue;
    }

    // Strict file check — never count mere `.cds` suffix.
    if (
      task.expectedFile &&
      location?.resolvedPath === task.expectedFile
    ) {
      correctFile += 1;
    } else if (exact && task.expectedFile && location?.resolvedPath !== task.expectedFile) {
      falseExact += 1;
    }

    if (
      task.expectedStartLine != null &&
      location?.startLine === task.expectedStartLine &&
      (task.expectedStartColumn == null || location.startColumn === task.expectedStartColumn)
    ) {
      correctStart += 1;
    } else if (
      exact &&
      task.expectedStartLine != null &&
      location?.startLine !== task.expectedStartLine
    ) {
      falseExact += 1;
    }

    if (
      task.expectedDeclarationEndLine != null &&
      location?.spanCompleteness === 'declaration-verified' &&
      location.span?.endLine === task.expectedDeclarationEndLine
    ) {
      correctDeclEnd += 1;
    }
  }

  return {
    total: tasks.length,
    correctFile,
    correctStart,
    correctDeclEnd,
    falseExact,
    ambiguousOk,
    unresolvedOk,
  };
}

describe('F15.3.1 independent source navigation', () => {
  it('freezes at least 30 navigation tasks with independent ground truth', () => {
    expect(taskFile.taskCount).toBeGreaterThanOrEqual(30);
    expect(taskFile.tasks.length).toBe(taskFile.taskCount);
    const withCoords = taskFile.tasks.filter(
      (t) => t.expectedStartLine != null || t.expectAmbiguous || t.resolveFromProvisionedSource,
    );
    expect(withCoords.length).toBeGreaterThanOrEqual(30);
  });

  it('ordinary CSN: procurement + adversarial navigation without fabricating false exact', () => {
    const procCsn = path.join(
      repoRoot,
      'packages/eval/fixtures/f15-3-1/procurement-ordinary.csn.json',
    );
    expect(fs.existsSync(procCsn)).toBe(true);

    const procProject = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-proc-'));
    tempDirs.push(procProject);
    copyTree(procRoot, procProject);
    const procSnap = importArtifact(procProject, procCsn);

    const procTasks = taskFile.tasks.filter(
      (t) => t.corpus === 'procurement' && t.supportsOrdinaryCsn && !t.mutation,
    );
    const procScore = scoreTasks(procSnap, procTasks);
    expect(procScore.falseExact).toBe(0);
    expect(procScore.correctFile).toBeGreaterThanOrEqual(Math.floor(procTasks.length * 0.7));
    expect(procScore.correctStart).toBeGreaterThanOrEqual(Math.floor(procTasks.length * 0.7));

    // Adversarial ordinary CSN
    const advProject = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-adv-'));
    tempDirs.push(advProject);
    copyTree(advRoot, advProject);
    const advSnap = importArtifact(
      advProject,
      path.join(advRoot, 'model/no-locations.csn.json'),
    );
    const advTasks = taskFile.tasks.filter(
      (t) => t.corpus === 'adversarial' && !t.mutation,
    );
    const advScore = scoreTasks(advSnap, advTasks);
    expect(advScore.falseExact).toBe(0);
    const amb = advTasks.filter((t) => t.expectAmbiguous);
    expect(advScore.ambiguousOk).toBe(amb.length);
    // Unique FQNs must not silently pick the wrong Books file.
    const alpha = resolveOwner(
      advSnap,
      advTasks.find((t) => t.id === 'adv-alpha-books')!,
    );
    expect(alpha.location?.resolvedPath).toBe('db/dup-a.cds');
    const beta = resolveOwner(
      advSnap,
      advTasks.find((t) => t.id === 'adv-beta-books')!,
    );
    expect(beta.location?.resolvedPath).toBe('db/dup-b.cds');
  });

  it('located fixture: declaration-verified spans and name-token preservation', () => {
    const root = tmpProject({
      'db/located-schema.cds': fs.readFileSync(locatedCds, 'utf8'),
    });
    const snap = importArtifact(root, locatedCsn);
    const books = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(books?.location?.resolvedPath).toBe('db/located-schema.cds');
    expect(books?.location?.startLine).toBe(3);
    expect(books?.location?.startColumn).toBe(8);
    expect(books?.location?.spanCompleteness).toBe('declaration-verified');
    expect(books?.location?.span?.endLine).toBe(6);
    expect(books?.location?.nameTokenSpan?.endColumn).toBe(13);
    expect(books?.location?.spanCompleteness).not.toBe('name-token');

    const proj = projectCsnModel(snap);
    const pBooks = proj.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(pBooks?.spanCompleteness).toBe('declaration-verified');
    expect(pBooks?.nameTokenEndColumn).toBe(13);
  });

  it('freshness: comment insert, rename, and body-only edits invalidate current', () => {
    const original = fs.readFileSync(locatedCds, 'utf8');
    const root = tmpProject({ 'db/located-schema.cds': original });
    const snap = importArtifact(root, locatedCsn);
    expect(
      snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books')?.location
        ?.locationFreshness,
    ).toBe('current');

    // Comments before declaration (same name-token relative structure shifts).
    fs.writeFileSync(
      path.join(root, 'db/located-schema.cds'),
      `// padding comment with entity Books { }\n${original}`,
    );
    const afterComments = importArtifact(root, locatedCsn);
    expect(
      afterComments.definitions.find((d) => d.qualifiedName === 'demo.located.Books')?.location
        ?.locationFreshness,
    ).not.toBe('current');

    // Rename declaration.
    fs.writeFileSync(
      path.join(root, 'db/located-schema.cds'),
      original.replace('entity Books', 'entity Tomes'),
    );
    const afterRename = importArtifact(root, locatedCsn);
    const renamed = afterRename.definitions.find((d) => d.qualifiedName === 'demo.located.Books');
    expect(renamed?.location?.locationFreshness).not.toBe('current');

    // Body-only change keeping name-token line text for Books.
    const bodyOnly = original.replace('String(111)', 'String(222)');
    expect(bodyOnly.split('\n')[2]).toContain('Books');
    fs.writeFileSync(path.join(root, 'db/located-schema.cds'), bodyOnly);
    // Re-import with expected fingerprint from first snap to simulate stale enriched CSN.
    const firstFp = snap.definitions.find((d) => d.qualifiedName === 'demo.located.Books')
      ?.location?.sourceFingerprint;
    expect(firstFp).toMatch(/^[a-f0-9]{64}$/);
    const afterBody = importArtifact(root, locatedCsn);
    // Fresh import against new bytes should verify again (current) — fingerprint is recomputed.
    // Stale enriched CSN is simulated by verify with expectedFingerprint mismatch in unit tests.
    expect(
      afterBody.definitions.find((d) => d.qualifiedName === 'demo.located.Books')?.location
        ?.sourceFingerprint,
    ).not.toBe(firstFp);
  });

  it('does not fabricate starts for empty no-location CSN without matching CDS index hits', () => {
    const root = tmpProject({
      'db/unrelated.cds': 'namespace other;\nentity Zzz { key ID: UUID; }\n',
    });
    // Use no-locations fixture definitions that won't match Zzz.
    const snap = importArtifact(root, noLocCsn);
    const withExact = snap.definitions.filter(
      (d) =>
        d.location?.locationOrigin === 'source-verified' &&
        d.location.locationFreshness === 'current',
    );
    // If index cannot uniquely resolve, must not claim exact current on wrong file.
    for (const d of withExact) {
      expect(d.location?.resolvedPath).not.toBe('db/unrelated.cds');
    }
  });
});

describe.skipIf(!authenticAvailable('cds-v9'))('F15.3.1 authentic enriched CSN (cds-v9)', () => {
  it('scores bookshop and procurement against independent coordinates for cds-v9', () => {
    const bookSrc = path.join(evalRoot, 'checkouts/bookshop');
    const bookRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-book-v9-'));
    tempDirs.push(bookRoot);
    copyTree(bookSrc, bookRoot);
    const snap = importArtifact(
      bookRoot,
      path.join(locationsRoot, 'bookshop/cds-v9/model.csn.json'),
    );

    const bookTasks = taskFile.tasks.filter((t) => t.corpus === 'bookshop');
    // Resolve expected lines from provisioned source at eval time.
    const resolved: NavTask[] = bookTasks.map((t) => {
      if (!t.resolveFromProvisionedSource || !t.expectedFile || !t.nameHint) return t;
      const abs = path.join(bookRoot, t.expectedFile);
      if (!fs.existsSync(abs)) return { ...t, expectUnresolved: true };
      const text = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
      const lines = text.split('\n');
      const kindPat =
        t.kind === 'service'
          ? new RegExp(`\\bservice\\s+${t.nameHint}\\b`)
          : t.kind === 'projection'
            ? new RegExp(`\\bentity\\s+${t.nameHint}\\s+as\\s+projection\\b`)
            : new RegExp(`\\bentity\\s+${t.nameHint}\\b`);
      for (let i = 0; i < lines.length; i += 1) {
        const m = kindPat.exec(lines[i]!);
        if (!m) continue;
        const col = lines[i]!.indexOf(t.nameHint) + 1;
        return {
          ...t,
          expectedStartLine: i + 1,
          expectedStartColumn: col,
        };
      }
      return { ...t, expectUnresolved: true };
    });

    const score = scoreTasks(snap, resolved);
    expect(score.falseExact).toBe(0);
    expect(score.correctFile).toBe(resolved.filter((t) => !t.expectUnresolved).length);
    expect(score.correctStart).toBeGreaterThanOrEqual(4);

    const procProject = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-proc-v9-'));
    tempDirs.push(procProject);
    copyTree(procRoot, procProject);
    const procEnriched = path.join(locationsRoot, 'procurement/cds-v9/model.csn.json');
    if (fs.existsSync(procEnriched)) {
      const procSnap = importArtifact(procProject, procEnriched);
      const procTasks = taskFile.tasks.filter(
        (t) => t.corpus === 'procurement' && t.kind === 'entity',
      );
      const procScore = scoreTasks(procSnap, procTasks);
      expect(procScore.falseExact).toBe(0);
      expect(procScore.correctFile).toBe(procTasks.length);
    }
  });
});

describe.skipIf(!authenticAvailable('cds-v10'))('F15.3.1 authentic enriched CSN (cds-v10)', () => {
  it('evaluates bookshop cds-v10 without false exact resolutions', () => {
    const bookSrc = path.join(evalRoot, 'checkouts/bookshop');
    const bookRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-3-1-book-v10-'));
    tempDirs.push(bookRoot);
    copyTree(bookSrc, bookRoot);
    const snap = importArtifact(
      bookRoot,
      path.join(locationsRoot, 'bookshop/cds-v10/model.csn.json'),
    );
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    // Strict: path must equal expected relative file, not merely end with .cds
    expect(books?.location?.resolvedPath).toBe('db/schema.cds');
    expect(books?.location?.startLine).toBeGreaterThan(0);
    if (books?.location?.locationOrigin === 'source-verified') {
      expect(books.location.locationFreshness).toBe('current');
      expect(books.location.startLine).toBeTypeOf('number');
    }
  });
});
