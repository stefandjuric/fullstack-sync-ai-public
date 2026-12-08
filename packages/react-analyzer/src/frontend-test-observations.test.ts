import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { listFrontendFiles, listFrontendTestFiles } from './files.js';
import { extractFrontendTestObservations } from './frontend-test-observations.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixtureWeb = path.join(repoRoot, 'fixtures/test-intelligence-discovery/web');

describe('frontend test discovery (F10.2)', () => {
  it('keeps production listing free of *.test.ts while test listing finds them', () => {
    const production = listFrontendFiles(fixtureWeb);
    const tests = listFrontendTestFiles(fixtureWeb);
    expect(production.every((f) => !/\.(?:test|spec)\./.test(f))).toBe(true);
    expect(tests.some((f) => f.includes('nested-suites.test.ts'))).toBe(true);
    expect(tests.some((f) => f.includes(`${path.sep}__tests__${path.sep}`))).toBe(true);
  });

  it('discovers nested suites and duplicate names with distinct ownership', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const nested = result.files.find((f) => f.file.includes('nested-suites'));
    expect(nested).toBeDefined();
    expect(nested!.frameworks.some((f) => f.id === 'vitest' && f.identity === 'confirmed')).toBe(
      true,
    );
    expect(nested!.suites.length).toBeGreaterThanOrEqual(3);
    const dupes = nested!.testCases.filter((t) => t.name === 'validates duplicate name');
    expect(dupes.length).toBe(2);
    expect(dupes[0]!.suiteLocalId).not.toBe(dupes[1]!.suiteLocalId);

    const assertionsByTest = new Map<string, number>();
    for (const a of nested!.assertions) {
      if (!a.testCaseLocalId) continue;
      assertionsByTest.set(a.testCaseLocalId, (assertionsByTest.get(a.testCaseLocalId) ?? 0) + 1);
    }
    for (const tc of nested!.testCases) {
      const count = assertionsByTest.get(tc.localId) ?? 0;
      expect(count).toBeGreaterThanOrEqual(1);
    }
  });

  it('respects imported aliases and static modifiers', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const aliased = result.files.find((f) => f.file.includes('imported-aliases'));
    expect(aliased?.testCases.some((t) => t.name === 'aliased case')).toBe(true);

    const mods = result.files.find((f) => f.file.includes('skip-only-todo'));
    expect(mods?.testCases.some((t) => t.modifiers.skipped && t.name === 'skipped case')).toBe(
      true,
    );
    expect(mods?.testCases.some((t) => t.modifiers.focused)).toBe(true);
    expect(mods?.testCases.some((t) => t.modifiers.todo)).toBe(true);
    expect(mods?.testCases.some((t) => t.modifiers.concurrent)).toBe(true);
  });

  it('extracts polarity, async modifiers, mocks, and unsupported matchers', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const multi = result.files.find((f) => f.file.includes('multi-assert'));
    expect(multi?.assertions.some((a) => a.polarity === 'negative')).toBe(true);
    expect(multi?.assertions.some((a) => a.asyncModifier === 'resolves')).toBe(true);
    expect(multi?.assertions.some((a) => a.asyncModifier === 'rejects')).toBe(true);

    const mocks = result.files.find((f) => f.file.includes('mock-interactions'));
    expect(mocks?.assertions.some((a) => a.category === 'mock-interaction')).toBe(true);
    expect(mocks?.invocations.some((i) => i.kind === 'mock-setup')).toBe(true);

    const custom = result.files.find((f) => f.file.includes('custom-matcher'));
    expect(custom?.assertions.some((a) => a.category === 'unsupported')).toBe(true);
  });

  it('marks static each rows and leaves dynamic each unresolved', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const params = result.files.find((f) => f.file.includes('parameterized'));
    const staticEach = params?.testCases.find((t) => t.name.startsWith('static each'));
    const dynamicEach = params?.testCases.find((t) => t.name.startsWith('dynamic each'));
    expect(staticEach?.parameterized?.staticRowCount).toBe(2);
    expect(dynamicEach?.parameterized?.unresolvedReason).toMatch(/Dynamic|non-literal/i);
  });

  it('does not treat unrelated local test/expect as framework APIs', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const neg = result.files.find((f) => f.file.includes('unrelated-names'));
    expect(neg?.testCases.length ?? 0).toBe(0);
    expect(neg?.frameworks.every((f) => f.id === 'unknown')).toBe(true);
  });

  it('does not assign helper assertions to every test in the file', () => {
    const result = extractFrontendTestObservations({
      projectRoot: repoRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const helper = result.files.find((f) => f.file.includes('shared-helper'));
    const other = helper?.testCases.find((t) => t.name === 'other case');
    const helperAsserts = helper?.assertions.filter((a) => a.ownership === 'helper-unresolved') ?? [];
    expect(helperAsserts.length).toBeGreaterThanOrEqual(1);
    const otherOwned =
      helper?.assertions.filter((a) => a.testCaseLocalId === other?.localId && a.ownership === 'direct') ??
      [];
    expect(otherOwned.some((a) => a.matcher === 'toBeTruthy')).toBe(true);
    // Helper assertion must not be duplicated onto both tests as direct ownership
    expect(
      helper?.assertions.filter((a) => a.matcher === 'toBeGreaterThan' && a.ownership === 'direct')
        .length ?? 0,
    ).toBe(0);
  });

  it('never executes scanned test modules', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-fe-test-'));
    const web = path.join(root, 'web');
    fs.mkdirSync(path.join(web, 'src'), { recursive: true });
    const sentinel = path.join(root, 'executed.txt');
    fs.writeFileSync(
      path.join(web, 'src/trap.test.ts'),
      `
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(sentinel)}, "executed");
        process.exit(42);
        import { describe, it, expect } from "vitest";
        describe("trap", () => { it("x", () => { expect(1).toBe(1); }); });
      `,
    );
    extractFrontendTestObservations({
      projectRoot: root,
      frontendRoot: web,
    });
    expect(fs.existsSync(sentinel)).toBe(false);
  });
});
