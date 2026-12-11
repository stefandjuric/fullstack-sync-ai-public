#!/usr/bin/env node
/**
 * Builds a self-contained local developer-preview tarball for `fullstack-sync-ai`
 * without publishing to npm or duplicating internal monorepo packages separately.
 *
 * F11.5: includes @fssync/docs, @fssync/test-intelligence, and @fssync/test-execution
 * (passive report surface + supporting modules). F14.7: includes @fssync/intelligence for
 * opt-in unified application context. F13.2b: owner Decision A approved Apache-2.0; preview
 * stamps Apache-2.0 while keeping private:true and NOT_READY_FOR_PUBLICATION. Controlled
 * target execution remains DISABLED_FOR_PUBLIC_ALPHA — no CLI/MCP execute entry points are
 * exposed even though execution source may be present.
 */
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const PREVIEW_VERSION = '0.1.0-preview.1';

const INTERNAL_PACKAGES = [
  { pkgName: '@fssync/openapi', srcDist: 'packages/openapi/dist', destDir: 'dist/internal/openapi' },
  { pkgName: '@fssync/graph', srcDist: 'packages/graph/dist', destDir: 'dist/internal/graph' },
  {
    pkgName: '@fssync/react-analyzer',
    srcDist: 'packages/react-analyzer/dist',
    destDir: 'dist/internal/react-analyzer',
  },
  { pkgName: '@fssync/core', srcDist: 'packages/core/dist', destDir: 'dist/internal/core' },
  { pkgName: '@fssync/context', srcDist: 'packages/context/dist', destDir: 'dist/internal/context' },
  {
    pkgName: '@fssync/retrieval',
    srcDist: 'packages/retrieval/dist',
    destDir: 'dist/internal/retrieval',
  },
  {
    pkgName: '@fssync/reporter',
    srcDist: 'packages/reporter/dist',
    destDir: 'dist/internal/reporter',
  },
  { pkgName: '@fssync/docs', srcDist: 'packages/docs/dist', destDir: 'dist/internal/docs' },
  {
    pkgName: '@fssync/intelligence',
    srcDist: 'packages/intelligence/dist',
    destDir: 'dist/internal/intelligence',
  },
  {
    pkgName: '@fssync/test-intelligence',
    srcDist: 'packages/test-intelligence/dist',
    destDir: 'dist/internal/test-intelligence',
  },
  {
    pkgName: '@fssync/test-execution',
    srcDist: 'packages/test-execution/dist',
    destDir: 'dist/internal/test-execution',
  },
  { pkgName: '@fssync/cli', srcDist: 'apps/cli/dist', destDir: 'dist/cli' },
  { pkgName: '@fssync/mcp-server', srcDist: 'apps/mcp-server/dist', destDir: 'dist/mcp' },
];

const SUBPATH_TARGETS = new Map([
  ['@fssync/context/complete-file', 'dist/internal/context/complete-file-context.js'],
  ['@fssync/retrieval/graph-first', 'dist/internal/retrieval/hybrid-graph-first.js'],
  ['@fssync/test-execution/passive', 'dist/internal/test-execution/passive.js'],
]);

for (const entry of INTERNAL_PACKAGES) {
  SUBPATH_TARGETS.set(entry.pkgName, `${entry.destDir}/index.js`);
}

/** Test/fixture helpers that must not ship in the installable candidate. */
const EXCLUDED_BASENAME_RE =
  /^(prepare-fixture|.*\.(test|spec))\.(js|d\.ts|js\.map|d\.ts\.map)$/;

/**
 * Execution-engine modules kept out of the runtime tarball where feasible.
 * Passive report loading uses passive.js + projections/schema/types/validate only.
 * Source export may still include full test-execution sources; this filter is pack-only.
 */
const EXECUTION_ONLY_BASENAMES = new Set([
  'execute.js',
  'execute.d.ts',
  'isolation.js',
  'isolation.d.ts',
  'authorization.js',
  'authorization.d.ts',
  'workspace.js',
  'workspace.d.ts',
  'process-adapter.js',
  'process-adapter.d.ts',
  'runners.js',
  'runners.d.ts',
  'mutation.js',
  'mutation.d.ts',
  'vitest-runner.js',
  'vitest-runner.d.ts',
  'xunit-runner.js',
  'xunit-runner.d.ts',
  'docker.js',
  'docker.d.ts',
  'capability-matrix.js',
  'capability-matrix.d.ts',
  'budgets.js',
  'budgets.d.ts',
  'compilation.js',
  'compilation.d.ts',
  'execution-evaluation.js',
  'execution-evaluation.d.ts',
]);

function shouldExcludePackFile(entryName, destDir) {
  if (EXCLUDED_BASENAME_RE.test(entryName)) return true;
  if (entryName.endsWith('.map')) return true;
  if (destDir.includes(`${path.sep}test-execution`) || destDir.endsWith('test-execution')) {
    if (EXECUTION_ONLY_BASENAMES.has(entryName)) return true;
    // Keep index.js but rewrite will only resolve /passive for MCP production path.
    // index.js may re-export execute — leave it so accidental imports fail closed at runtime
    // only if execute modules are missing; prefer keeping a stub-free passive-only tree.
    if (entryName === 'index.js' || entryName === 'index.d.ts') return true;
  }
  return false;
}

function copyFilteredDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyFilteredDir(srcPath, destPath);
    } else if (entry.isFile()) {
      if (shouldExcludePackFile(entry.name, destDir)) continue;
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function rewriteInternalSpecifiers(stageRoot, dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rewriteInternalSpecifiers(stageRoot, full);
      continue;
    }
    if (!entry.isFile() || (!entry.name.endsWith('.js') && !entry.name.endsWith('.d.ts'))) {
      continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    if (!content.includes('@fssync/')) continue;

    const rewritten = content.replace(
      /(from\s+['"]|import\s*\(\s*['"]|export\s+[^'"]*from\s+['"])(@fssync\/[^'"]+)(['"])/g,
      (match, prefix, spec, quote) => {
        const targetRel = SUBPATH_TARGETS.get(spec);
        if (!targetRel) {
          throw new Error(`Unmapped internal specifier "${spec}" in ${path.relative(stageRoot, full)}`);
        }
        const targetAbs = path.join(stageRoot, targetRel);
        if (!fs.existsSync(targetAbs) && spec === '@fssync/test-execution') {
          throw new Error(
            `Packaged runtime must not import @fssync/test-execution main entry (use /passive). Offending file: ${path.relative(stageRoot, full)}`,
          );
        }
        if (!fs.existsSync(targetAbs)) {
          throw new Error(
            `Missing rewritten target for "${spec}" -> ${targetRel} (from ${path.relative(stageRoot, full)})`,
          );
        }
        let rel = path.relative(path.dirname(full), targetAbs).replaceAll('\\', '/');
        if (!rel.startsWith('.')) rel = `./${rel}`;
        return `${prefix}${rel}${quote}`;
      },
    );
    fs.writeFileSync(full, rewritten, 'utf8');
  }
}

function parseOutDir(argv) {
  const idx = argv.indexOf('--out-dir');
  if (idx >= 0 && argv[idx + 1]) return path.resolve(argv[idx + 1]);
  return path.join(repoRoot, '.local', 'pack-preview');
}

const outDir = parseOutDir(process.argv.slice(2));
fs.mkdirSync(outDir, { recursive: true });

const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-pack-stage-'));
try {
  // 1. Copy compiled runtime dist trees
  for (const pkg of INTERNAL_PACKAGES) {
    const absSrc = path.join(repoRoot, pkg.srcDist);
    if (!fs.existsSync(absSrc)) {
      throw new Error(`Missing built dist directory: ${absSrc}. Run "pnpm build" first.`);
    }
    copyFilteredDir(absSrc, path.join(stageRoot, pkg.destDir));
  }

  // 2. Rewrite internal @fssync/* imports to relative paths inside dist/
  rewriteInternalSpecifiers(stageRoot, path.join(stageRoot, 'dist'));

  // 3. Ensure CLI & MCP entrypoints are executable
  fs.chmodSync(path.join(stageRoot, 'dist/cli/main.js'), 0o755);
  fs.chmodSync(path.join(stageRoot, 'dist/mcp/main.js'), 0o755);

  // 4. Copy schema, docs, and approved license/notice files
  fs.mkdirSync(path.join(stageRoot, 'schemas'), { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, 'schemas/fssync.config.schema.json'),
    path.join(stageRoot, 'schemas/fssync.config.schema.json'),
  );
  if (fs.existsSync(path.join(repoRoot, 'README.md'))) {
    fs.copyFileSync(path.join(repoRoot, 'README.md'), path.join(stageRoot, 'README.md'));
  }
  for (const licenseRel of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
    const abs = path.join(repoRoot, licenseRel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Required license/attribution file missing: ${licenseRel}`);
    }
    fs.copyFileSync(abs, path.join(stageRoot, licenseRel));
  }

  // 5. Write standalone developer-preview package.json
  // private: true prevents accidental npm publish.
  // Decision A approved Apache-2.0; publication remains owner-gated.
  const previewPkg = {
    name: 'fullstack-sync-ai',
    version: PREVIEW_VERSION,
    private: true,
    type: 'module',
    license: 'Apache-2.0',
    description:
      'Local, static, read-only Application Intelligence for React/TypeScript + ASP.NET Core + OpenAPI (Developer Preview). Apache-2.0 selected; package remains private and NOT_READY_FOR_PUBLICATION. Controlled target execution DISABLED_FOR_PUBLIC_ALPHA.',
    engines: {
      node: '>=22',
    },
    bin: {
      'fullstack-sync-ai': './dist/cli/main.js',
      fssync: './dist/cli/main.js',
      'fssync-mcp': './dist/mcp/main.js',
    },
    exports: {
      '.': './dist/internal/core/index.js',
      './schema': './schemas/fssync.config.schema.json',
      './passive-execution': './dist/internal/test-execution/passive.js',
    },
    files: ['dist', 'schemas', 'README.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md'],
    dependencies: {
      '@modelcontextprotocol/client': '2.4.0',
      '@modelcontextprotocol/server': '^2.4.0',
      'fast-xml-parser': '5.12.1',
      'ts-morph': '^28.0.0',
      typescript: '5.9.3',
      zod: '^4.6.0',
    },
    fssyncDistribution: {
      controlledExecution: 'DISABLED_FOR_PUBLIC_ALPHA',
      licenseApproved: true,
      publicationEligibility: 'NOT_READY_FOR_PUBLICATION',
      roslynAnalyzer: 'source-build-prerequisite',
      mcpProductionTools: 19,
    },
  };
  fs.writeFileSync(path.join(stageRoot, 'package.json'), `${JSON.stringify(previewPkg, null, 2)}\n`);

  // 6. Pack local tarball via npm pack (does NOT contact npm registry or publish)
  const packOut = execFileSync('npm', ['pack', '--json', '--pack-destination', outDir], {
    cwd: stageRoot,
    encoding: 'utf8',
  });
  const packInfo = JSON.parse(packOut);
  const entry = Array.isArray(packInfo) ? packInfo[0] : packInfo;
  const tarballPath = path.join(outDir, entry.filename);

  // 7. Audit tarball entries against forbidden patterns
  const tarList = execFileSync('tar', ['-tzf', tarballPath], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const forbidden = tarList.filter((line) =>
    /(\.env|node_modules|fixtures|benchmarks|transcripts|tools\/|packages\/eval|\.test\.|\.spec\.|synprivx|synprivy|prepare-fixture)/i.test(
      line,
    ),
  );
  if (forbidden.length > 0) {
    throw new Error(`Forbidden files detected in preview tarball: ${forbidden.join(', ')}`);
  }

  const requiredMarkers = [
    'dist/internal/docs/',
    'dist/internal/intelligence/',
    'dist/internal/test-intelligence/',
    'dist/internal/test-execution/passive.js',
    'dist/cli/main.js',
    'dist/mcp/main.js',
  ];
  for (const marker of requiredMarkers) {
    if (!tarList.some((line) => line.includes(marker))) {
      throw new Error(`Required runtime path missing from tarball: ${marker}`);
    }
  }
  if (tarList.some((line) => /test-execution\/execute\.js$/.test(line))) {
    throw new Error('Execution-only module execute.js must not appear in preview tarball');
  }

  const stagedPkg = JSON.parse(fs.readFileSync(path.join(stageRoot, 'package.json'), 'utf8'));
  if (stagedPkg.license === 'MIT') {
    throw new Error(`Unapproved MIT license stamp in preview package.json`);
  }
  if (stagedPkg.license !== 'Apache-2.0') {
    throw new Error(`Expected Apache-2.0 license stamp after Decision A; got ${stagedPkg.license}`);
  }
  if (stagedPkg.private !== true) {
    throw new Error('Preview package must remain private: true');
  }
  for (const required of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
    if (!tarList.some((line) => line.endsWith(`/${required}`) || line.endsWith(required))) {
      throw new Error(`Required license/attribution file missing from tarball: ${required}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        tarballPath,
        filename: entry.filename,
        version: PREVIEW_VERSION,
        sizeBytes: entry.size,
        unpackedSizeBytes: entry.unpackedSize,
        fileCount: tarList.length,
        forbiddenMatches: 0,
        license: stagedPkg.license,
        private: stagedPkg.private === true,
        includedRuntimePackages: INTERNAL_PACKAGES.map((p) => p.pkgName),
        publicationEligibility: 'NOT_READY_FOR_PUBLICATION',
      },
      null,
      2,
    ),
  );
} finally {
  fs.rmSync(stageRoot, { recursive: true, force: true });
}
