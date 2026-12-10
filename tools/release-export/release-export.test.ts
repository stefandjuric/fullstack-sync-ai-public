import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { classifyPath } from './src/classify.ts';
import { assessPackageClosure } from './src/closure.ts';
import { defaultStagingDir, executeExport } from './src/export.ts';
import { sha256JsonCanonical } from './src/hash.ts';
import {
  assertRelativeSafe,
  detectSymlinkEscape,
  hasCaseInsensitiveCollision,
  resolveInsideRoot,
} from './src/paths.ts';
import { buildExportPlan } from './src/plan.ts';
import { loadPolicy } from './src/policy.ts';
import { sourceIntegrityFingerprint } from './src/provenance.ts';
import { scanSensitiveContent } from './src/sensitive.ts';
import { verifyExportStaging } from './src/validate.ts';
import type { ReleaseExportPolicy } from './src/types.ts';

const TOOL_ROOT = path.dirname(fileURLToPath(import.meta.url));
const FROZEN = JSON.parse(
  fs.readFileSync(path.join(TOOL_ROOT, 'frozen-verification-manifest.json'), 'utf8'),
) as { scenarios: { id: string }[] };

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

function initSyntheticRepo(): { root: string; policy: ReleaseExportPolicy } {
  const root = tempDir('fssync-release-export-');
  git(root, ['init']);
  git(root, ['config', 'user.email', 'release-export@example.com']);
  git(root, ['config', 'user.name', 'Release Export']);

  const basePolicy = loadPolicy(path.join(TOOL_ROOT, 'policy.v1.json'));
  // Narrow policy copy for synthetic repo (same schema/version).
  // Keep licenseApproved=false so S18 continues to cover the unapproved gate.
  const policy: ReleaseExportPolicy = {
    ...basePolicy,
    productIntent: {
      ...basePolicy.productIntent,
      licenseApproved: false,
    },
    maxFileSizeBytes: 1024 * 64,
    maxExportSizeBytes: 1024 * 1024,
    requiredWorkspacePackages: ['@fssync/test-execution', '@fssync/core'],
    optionalWorkspacePackages: [],
    packagePathByName: {
      '@fssync/test-execution': 'packages/test-execution',
      '@fssync/core': 'packages/core',
    },
    allowedSourceDirectories: ['apps/cli', 'packages/core', 'packages/test-execution', 'tools/release-export'],
    allowedPackageManifests: [
      'package.json',
      'packages/core/package.json',
      'packages/test-execution/package.json',
      'apps/cli/package.json',
    ],
    allowedBuildConfiguration: ['tsconfig.base.json'],
    allowedTestDirectories: ['tests'],
    allowedSyntheticFixtures: ['fixtures/valid-project'],
    allowedPublicDocumentation: ['README.md', 'docs/architecture/open-source-release-export-policy.md'],
    allowedPublicExamples: ['examples/minimal-react-openapi'],
    allowedReleaseMetadata: ['tools/release-export/policy.v1.json'],
    allowedRootFiles: ['package.json', 'README.md', 'tsconfig.base.json', '.gitignore'],
  };

  write(root, '.gitignore', '.local/\nnode_modules/\n.env\n');
  write(root, 'package.json', JSON.stringify({ name: 'fullstack-sync-ai', private: true }, null, 2));
  write(root, 'README.md', '# Synthetic\n');
  write(root, 'tsconfig.base.json', '{}\n');
  write(root, 'packages/core/package.json', JSON.stringify({ name: '@fssync/core', private: true }, null, 2));
  write(root, 'packages/core/src/index.ts', 'export const ok = true;\n');
  write(
    root,
    'packages/test-execution/package.json',
    JSON.stringify(
      {
        name: '@fssync/test-execution',
        private: true,
        exports: { '.': './dist/index.js', './passive': './dist/passive.js' },
      },
      null,
      2,
    ),
  );
  write(root, 'packages/test-execution/src/passive.ts', 'export const passive = true;\n');
  write(root, 'packages/test-execution/src/index.ts', 'export const execute = false;\n');
  write(root, 'apps/cli/package.json', JSON.stringify({ name: '@fssync/cli', private: true }, null, 2));
  write(root, 'apps/cli/src/main.ts', 'console.log("cli");\n');
  write(root, 'fixtures/valid-project/openapi.json', '{"openapi":"3.0.0"}\n');
  write(root, 'tests/smoke.test.ts', 'export {};\n');
  write(root, 'examples/minimal-react-openapi/README.md', 'demo\n');
  write(root, 'docs/architecture/open-source-release-export-policy.md', '# policy\n');
  write(root, 'tools/release-export/policy.v1.json', JSON.stringify(policy, null, 2));
  write(
    root,
    'scripts/pack-preview.mjs',
    "export const preview = { license: 'MIT' };\n// omits @fssync/docs deliberately for S16 packaging notes\n",
  );

  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'init']);
  return { root, policy };
}

describe('F11.2 frozen verification S01–S24', () => {
  it('frozen manifest lists S01–S24', () => {
    const ids = FROZEN.scenarios.map((s) => s.id);
    for (let i = 1; i <= 24; i += 1) {
      expect(ids).toContain(`S${String(i).padStart(2, '0')}`);
    }
  });

  it('S01 approved source included', () => {
    const { root, policy } = initSyntheticRepo();
    const plan = buildExportPlan(root, policy);
    const hit = plan.candidates.find((c) => c.relativePath === 'packages/core/src/index.ts');
    expect(hit?.include).toBe(true);
    expect(hit?.classification).toBe('PUBLIC_SOURCE');
    expect(hit?.sha256.length).toBe(64);
  });

  it('S02 required package manifest included', () => {
    const { root, policy } = initSyntheticRepo();
    const plan = buildExportPlan(root, policy);
    expect(plan.candidates.find((c) => c.relativePath === 'packages/core/package.json')?.include).toBe(true);
    expect(plan.packageClosure.requiredMissing).toEqual([]);
  });

  it('S03 explicitly eligible uncommitted source included', () => {
    const { root, policy } = initSyntheticRepo();
    write(root, 'packages/core/src/new-feature.ts', 'export const n = 1;\n');
    const plan = buildExportPlan(root, policy);
    const hit = plan.candidates.find((c) => c.relativePath === 'packages/core/src/new-feature.ts');
    expect(hit?.include).toBe(true);
    expect(hit?.provenance).toBe('UNTRACKED_ELIGIBLE');
  });

  it('S04 unknown untracked file excluded', () => {
    const { root, policy } = initSyntheticRepo();
    write(root, 'scratch/unknown-notes.txt', 'should not ship\n');
    const plan = buildExportPlan(root, policy);
    const included = plan.candidates.filter((c) => c.include).map((c) => c.relativePath);
    expect(included).not.toContain('scratch/unknown-notes.txt');
    // classifyPath direct check
    const c = classifyPath('scratch/unknown-notes.txt', 'UNTRACKED_ELIGIBLE', policy);
    expect(c.include).toBe(false);
    expect(c.classification).toBe('UNKNOWN');
  });

  it('S05 private evaluation artifact excluded', () => {
    const { root, policy } = initSyntheticRepo();
    write(root, 'scripts/f9-3-synprivx-feature-eval.mjs', 'export {};\n');
    const c = classifyPath('scripts/f9-3-synprivx-feature-eval.mjs', 'UNTRACKED_ELIGIBLE', policy);
    expect(c.include).toBe(false);
  });

  it('S06 .local snapshot excluded', () => {
    const { root, policy } = initSyntheticRepo();
    write(root, '.local/synprivx/snapshot.json', '{"private":true}\n');
    const c = classifyPath('.local/synprivx/snapshot.json', 'IGNORED', policy);
    expect(c.include).toBe(false);
    const plan = buildExportPlan(root, policy);
    expect(plan.candidates.some((x) => x.include && x.relativePath.startsWith('.local/'))).toBe(false);
  });

  it('S07 .git history excluded from staging', () => {
    const { root, policy } = initSyntheticRepo();
    const staging = path.join(root, '.local/release-export/candidate');
    const result = executeExport({ repoRoot: root, policy, stagingDir: staging });
    expect(fs.existsSync(path.join(staging, '.git'))).toBe(false);
    expect(result.copiedFileCount).toBeGreaterThan(0);
    const verify = verifyExportStaging(staging);
    expect(verify.findings.some((f) => f.category === 'GIT_HISTORY')).toBe(false);
  });

  it('S08 environment file containing credentials rejected', () => {
    const findings = scanSensitiveContent({
      relativePath: 'apps/cli/.env',
      text: 'API_KEY=super-secret-value-123456\n',
      isBinary: false,
    });
    expect(findings.some((f) => f.category === 'ENVIRONMENT_CREDENTIALS')).toBe(true);
    const dumped = JSON.stringify(findings);
    expect(dumped).not.toContain('super-secret-value-123456');
  });

  it('S09 synthetic secret sentinel detected without disclosure', () => {
    const sentinel = 'fssync_syn_secret_SYNTHETIC_SENTINEL_DO_NOT_USE_0099';
    const findings = scanSensitiveContent({
      relativePath: 'packages/core/src/leak.ts',
      text: `const token = "${sentinel}";\n`,
      isBinary: false,
    });
    expect(findings.some((f) => f.category === 'HEURISTIC_SECRET_INDICATOR')).toBe(true);
    expect(JSON.stringify(findings)).not.toContain(sentinel);
  });

  it('S10 developer-specific absolute path detected', () => {
    const findings = scanSensitiveContent({
      relativePath: 'tests/path.ts',
      text: 'const root = "/home/alice/projects/demo-app";\n',
      isBinary: false,
    });
    expect(findings.some((f) => f.category === 'ABSOLUTE_DEVELOPER_PATH')).toBe(true);
  });

  it('S10b synthetic fixtures and detector docs do not block; live paths still do', () => {
    const fixture = scanSensitiveContent({
      relativePath: 'packages/intelligence/fixtures/sarif-project/reports/multi-run.sarif',
      text: 'token sk_test_EXAMPLEONLY00000000000000000000 found\n',
      isBinary: false,
    });
    expect(fixture.some((f) => f.category === 'HEURISTIC_SECRET_INDICATOR')).toBe(true);
    expect(fixture.every((f) => !f.blocksPublication)).toBe(true);

    const prose = scanSensitiveContent({
      relativePath: 'docs/guide.md',
      text: 'exercising redaction / bearer / PEM / credential-assignment detectors.\n',
      isBinary: false,
    });
    expect(prose.some((f) => f.category === 'HEURISTIC_SECRET_INDICATOR')).toBe(false);

    const live = scanSensitiveContent({
      relativePath: 'apps/cli/src/config.ts',
      text: 'const token = "sk_live_THIS_WOULD_BE_A_REAL_LOOKING_VALUE_001";\n',
      isBinary: false,
    });
    expect(live.some((f) => f.category === 'HEURISTIC_SECRET_INDICATOR' && f.blocksPublication)).toBe(
      true,
    );
    expect(JSON.stringify(live)).not.toContain('sk_live_THIS_WOULD_BE_A_REAL_LOOKING_VALUE_001');

    const personal = scanSensitiveContent({
      relativePath: 'docs/iterations/example-report.md',
      text: 'Worktree: /home/devuser/Desktop/fssync-worktrees/example\n',
      isBinary: false,
    });
    expect(
      personal.some((f) => f.category === 'ABSOLUTE_DEVELOPER_PATH' && f.blocksPublication),
    ).toBe(true);
  });

  it('S11 private project material excluded', () => {
    const { policy } = initSyntheticRepo();
    const c = classifyPath('packages/docs/examples/f9-3-synprivx-feature-discovery.json', 'TRACKED_COMMITTED', policy);
    expect(c.include).toBe(false);
    expect(c.classification).toBe('PRIVATE_PROJECT_MATERIAL');
  });

  it('S12 path traversal rejected', () => {
    expect(assertRelativeSafe('../etc/passwd').ok).toBe(false);
    expect(assertRelativeSafe('packages/core/../../.env').ok).toBe(false);
    expect(resolveInsideRoot('/tmp/repo', '../outside').ok).toBe(false);
  });

  it('S13 external symlink rejected', () => {
    const { root, policy } = initSyntheticRepo();
    const outside = tempDir('fssync-outside-');
    write(outside, 'secret.txt', 'nope\n');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'packages/core/src/link.ts'));
    const escape = detectSymlinkEscape(path.join(root, 'packages/core/src/link.ts'), [root]);
    expect(escape.escaped).toBe(true);
    const plan = buildExportPlan(root, policy);
    const hit = plan.candidates.find((c) => c.relativePath === 'packages/core/src/link.ts');
    expect(hit?.include).toBe(false);
    expect(plan.findings.some((f) => f.category === 'EXTERNAL_SYMLINK')).toBe(true);
  });

  it('S14 destination collision rejected', () => {
    expect(hasCaseInsensitiveCollision(['Foo.ts', 'foo.ts'])).toContain('vs');
    expect(hasCaseInsensitiveCollision(['a.ts', 'b.ts'])).toBeNull();
  });

  it('S15 unsafe destination rejected', () => {
    const { root, policy } = initSyntheticRepo();
    const outside = tempDir('fssync-bad-stage-');
    const result = executeExport({ repoRoot: root, policy, stagingDir: outside });
    expect(result.status).toBe('BLOCKED');
    expect(result.plan.findings.some((f) => f.category === 'UNSAFE_DESTINATION')).toBe(true);

    const unrelated = path.join(root, '.local/release-export/unrelated');
    fs.mkdirSync(unrelated, { recursive: true });
    write(unrelated, 'other.txt', 'keep\n');
    const result2 = executeExport({ repoRoot: root, policy, stagingDir: unrelated });
    expect(result2.plan.findings.some((f) => f.category === 'UNSAFE_DESTINATION')).toBe(true);
  });

  it('S16 missing required workspace dependency detected', () => {
    const { root, policy } = initSyntheticRepo();
    fs.rmSync(path.join(root, 'packages/core'), { recursive: true, force: true });
    const plan = buildExportPlan(root, policy);
    expect(plan.packageClosure.requiredMissing).toContain('@fssync/core');
    expect(plan.findings.some((f) => f.category === 'MISSING_WORKSPACE_DEPENDENCY')).toBe(true);
  });

  it('S17 unknown fixture provenance requires review', () => {
    const { policy } = initSyntheticRepo();
    const c = classifyPath('fixtures/customer-app/openapi.json', 'TRACKED_COMMITTED', policy);
    expect(c.include).toBe(false);
    expect(c.classification).toBe('UNKNOWN');
    expect(c.reviewRequired).toBe(true);
  });

  it('S18 unapproved license blocks publication eligibility', () => {
    const { root, policy } = initSyntheticRepo();
    const plan = buildExportPlan(root, policy);
    expect(plan.publicationEligibility).toBe('NOT_READY_FOR_PUBLICATION');
    expect(plan.licenseStatus.approved).toBe(false);
    expect(plan.findings.some((f) => f.category === 'UNAPPROVED_LICENSE')).toBe(true);
  });

  it('S19 identical source and policy produce identical content manifests', () => {
    const { root, policy } = initSyntheticRepo();
    const a = buildExportPlan(root, policy);
    const b = buildExportPlan(root, policy);
    const filesA = a.candidates
      .filter((c) => c.include)
      .map((c) => ({ path: c.relativePath, sha256: c.sha256, sizeBytes: c.sizeBytes }))
      .sort((x, y) => x.path.localeCompare(y.path));
    const filesB = b.candidates
      .filter((c) => c.include)
      .map((c) => ({ path: c.relativePath, sha256: c.sha256, sizeBytes: c.sizeBytes }))
      .sort((x, y) => x.path.localeCompare(y.path));
    expect(sha256JsonCanonical(filesA)).toBe(sha256JsonCanonical(filesB));
  });

  it('S20 source repository remains unchanged by export operations', () => {
    const { root, policy } = initSyntheticRepo();
    const before = sourceIntegrityFingerprint(root);
    const staging = defaultStagingDir(root, policy);
    executeExport({ repoRoot: root, policy, stagingDir: staging });
    const after = sourceIntegrityFingerprint(root);
    expect(after).toBe(before);
  });

  it('S21 passive execution-report dependency is not accidentally omitted', () => {
    const { root, policy } = initSyntheticRepo();
    const plan = buildExportPlan(root, policy);
    expect(plan.packageClosure.passiveImportPathPresent).toBe(true);
    expect(plan.candidates.find((c) => c.relativePath === 'packages/test-execution/src/passive.ts')?.include).toBe(
      true,
    );
    const included = new Set(plan.candidates.filter((c) => c.include).map((c) => c.relativePath));
    const closure = assessPackageClosure(root, policy, included);
    expect(closure.passiveImportPathPresent).toBe(true);
  });

  it('S22 private metadata is absent from public-facing manifest', () => {
    const { root, policy } = initSyntheticRepo();
    // Inject absolute path into an included file to create findings, ensure public manifest stays clean
    write(root, 'packages/core/src/index.ts', 'export const p = "/home/alice/projects/demo-app";\n');
    const staging = defaultStagingDir(root, policy);
    const result = executeExport({ repoRoot: root, policy, stagingDir: staging });
    const publicRaw = fs.readFileSync(path.join(staging, 'release-export-manifest.public.json'), 'utf8');
    expect(publicRaw).not.toMatch(/\/home\/alice\/projects\/demo-app/);
    expect(publicRaw).not.toMatch(/\/home\/stefan/);
    expect(result.publicManifest.publicationEligibility).toBe('NOT_READY_FOR_PUBLICATION');
    expect(result.publicManifest.findingCategories.length).toBeGreaterThan(0);
  });

  it('S23 oversized or unsupported file type rejected', () => {
    const { root, policy } = initSyntheticRepo();
    const big = 'x'.repeat(policy.maxFileSizeBytes + 10);
    write(root, 'packages/core/src/huge.ts', big);
    const binPath = path.join(root, 'packages/core/src/blob.dat');
    // .dat not allowlisted extension via classify under source dir — also write binary with null
    fs.writeFileSync(binPath, Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]));
    // Force allowlist walk to see .dat by renaming to .ts binary content
    write(root, 'packages/core/src/binary.ts', '');
    fs.writeFileSync(path.join(root, 'packages/core/src/binary.ts'), Buffer.from([0, 1, 2, 3, 255]));
    const plan = buildExportPlan(root, policy);
    expect(plan.candidates.find((c) => c.relativePath === 'packages/core/src/huge.ts')?.include).toBe(false);
    expect(plan.candidates.find((c) => c.relativePath === 'packages/core/src/binary.ts')?.include).toBe(false);
    expect(plan.findings.some((f) => f.category === 'OVERSIZED_FILE' || f.category === 'UNSUPPORTED_FILE_TYPE')).toBe(
      true,
    );
  });

  it('S24 unknown content cannot silently enter the candidate', () => {
    const { root, policy } = initSyntheticRepo();
    write(root, 'mystery/backdoor.ts', 'export {};\n');
    write(root, 'docs/iterations/secret-eval.md', '# private\n');
    const plan = buildExportPlan(root, policy);
    for (const c of plan.candidates) {
      if (!c.include) continue;
      const allowed =
        c.relativePath.startsWith('packages/') ||
        c.relativePath.startsWith('apps/') ||
        c.relativePath.startsWith('fixtures/valid-project') ||
        c.relativePath.startsWith('tests/') ||
        c.relativePath.startsWith('examples/') ||
        c.relativePath.startsWith('tools/release-export') ||
        c.relativePath.startsWith('docs/architecture/') ||
        ['package.json', 'README.md', 'tsconfig.base.json', '.gitignore'].includes(c.relativePath);
      expect(allowed).toBe(true);
    }
    expect(plan.candidates.some((c) => c.include && c.relativePath.startsWith('mystery/'))).toBe(false);
    expect(plan.candidates.some((c) => c.include && c.relativePath.startsWith('docs/iterations/'))).toBe(false);
  });
});

describe('policy invariants', () => {
  it('loads versioned policy with Apache-2.0 approved and publication still blocked', () => {
    const policy = loadPolicy(path.join(TOOL_ROOT, 'policy.v1.json'));
    expect(policy.schemaVersion).toBe('1.0.0');
    expect(policy.policyVersion).toBe('1.0.0');
    expect(policy.productIntent.licenseApproved).toBe(true);
    expect(policy.productIntent.preferredLicenseCandidate).toBe('Apache-2.0');
    expect(policy.productIntent.publicationEligibilityDefault).toBe('NOT_READY_FOR_PUBLICATION');
    expect(policy.requiredWorkspacePackages).toContain('@fssync/docs');
    expect(policy.requiredWorkspacePackages).toContain('@fssync/test-intelligence');
    expect(policy.requiredWorkspacePackages).toContain('@fssync/test-execution');
    expect(policy.bestPublicDemoFixtureCandidate).toBe('fixtures/valid-project');
  });
});
