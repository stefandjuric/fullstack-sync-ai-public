#!/usr/bin/env node
/**
 * F14.8 evaluation-only corpus provisioning.
 *
 * Isolated under `.local/f14-8-eval/` (gitignored). Does not add CAP execution to
 * production importers, discovery, orchestration, or MCP tools.
 *
 * Usage (from repo root):
 *   node packages/eval/scripts/f14-8-provision-corpus.mjs
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const evalRoot = path.join(repoRoot, '.local/f14-8-eval');
const BOOKSHOP_URL = 'https://github.com/capire/bookshop.git';
const BOOKSHOP_SHA = '1807533b3c40f16e92e7b1e26b37e94d346188a8';

const TOOLCHAINS = [
  {
    id: 'cds-v9',
    cds: '9.9.4',
    dk: '9.9.8',
    outKey: 'v9',
  },
  {
    id: 'cds-v10',
    cds: '10.2.2',
    dk: '10.2.1',
    outKey: 'v10',
  },
];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function ensureToolchain(tc) {
  const dir = path.join(evalRoot, 'tools', tc.id);
  fs.mkdirSync(dir, { recursive: true });
  const pkgPath = path.join(dir, 'package.json');
  const desired = {
    name: `fssync-f14-8-${tc.id}`,
    private: true,
    version: '0.0.0',
    dependencies: {
      '@sap/cds': tc.cds,
      '@sap/cds-dk': tc.dk,
    },
  };
  fs.writeFileSync(pkgPath, `${JSON.stringify(desired, null, 2)}\n`);
  execFileSync('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit'], {
    cwd: dir,
    stdio: 'inherit',
  });
  return path.join(dir, 'node_modules/.bin/cds');
}

function ensureBookshop() {
  const checkout = path.join(evalRoot, 'checkouts/bookshop');
  if (!fs.existsSync(path.join(checkout, '.git'))) {
    fs.mkdirSync(path.dirname(checkout), { recursive: true });
    execFileSync('git', ['clone', '--filter=blob:none', BOOKSHOP_URL, checkout], {
      stdio: 'inherit',
    });
  }
  execFileSync('git', ['fetch', '--force'], { cwd: checkout, stdio: 'inherit' });
  execFileSync('git', ['checkout', '--force', BOOKSHOP_SHA], {
    cwd: checkout,
    stdio: 'inherit',
  });
  return checkout;
}

function mirrorProcurement() {
  const src = path.join(repoRoot, 'packages/eval/fixtures/f14-8/samples/procurement');
  const dest = path.join(evalRoot, 'samples/procurement');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}

function compileSample(cdsBin, sampleDir, outDir, services) {
  fs.mkdirSync(outDir, { recursive: true });
  const modelEntry = fs.existsSync(path.join(sampleDir, 'index.cds')) ? 'index.cds' : '.';
  const csnOut = path.join(outDir, 'model.csn.json');
  execFileSync(cdsBin, ['compile', modelEntry, '--to', 'json'], {
    cwd: sampleDir,
    stdio: ['ignore', fs.openSync(csnOut, 'w'), 'inherit'],
  });
  for (const svc of services) {
    const edmxOut = path.join(outDir, `${svc.service}.edmx.xml`);
    execFileSync(
      cdsBin,
      ['compile', svc.cds, '-s', svc.service, '--to', 'edmx'],
      {
        cwd: sampleDir,
        stdio: ['ignore', fs.openSync(edmxOut, 'w'), 'inherit'],
      },
    );
    try {
      const openApiOut = path.join(outDir, `${svc.service}.openapi.json`);
      execFileSync(
        cdsBin,
        ['compile', svc.cds, '-s', svc.service, '--to', 'openapi'],
        {
          cwd: sampleDir,
          stdio: ['ignore', fs.openSync(openApiOut, 'w'), 'inherit'],
        },
      );
    } catch {
      // OpenAPI export is optional when unsupported for a service.
    }
  }
}

function writeFingerprints(sampleOut) {
  const lines = [];
  for (const ver of ['v9', 'v10']) {
    const dir = path.join(sampleOut, ver);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (!fs.statSync(full).isFile()) continue;
      lines.push(`${sha256File(full)}  ${ver}/${name}`);
    }
  }
  fs.writeFileSync(path.join(sampleOut, 'fingerprints.sha256'), `${lines.join('\n')}\n`);
}

function main() {
  fs.mkdirSync(path.join(evalRoot, 'logs'), { recursive: true });
  const bins = Object.fromEntries(TOOLCHAINS.map((tc) => [tc.outKey, ensureToolchain(tc)]));
  const bookshop = ensureBookshop();
  const procurement = mirrorProcurement();

  for (const tc of TOOLCHAINS) {
    compileSample(bins[tc.outKey], bookshop, path.join(evalRoot, 'generated/bookshop', tc.outKey), [
      { cds: 'srv/cat-service.cds', service: 'CatalogService' },
      { cds: 'srv/admin-service.cds', service: 'AdminService' },
    ]);
    compileSample(
      bins[tc.outKey],
      procurement,
      path.join(evalRoot, 'generated/procurement', tc.outKey),
      [
        { cds: 'srv/catalog-service.cds', service: 'ProcurementCatalogService' },
        { cds: 'srv/admin-service.cds', service: 'ProcurementAdminService' },
      ],
    );
  }

  writeFingerprints(path.join(evalRoot, 'generated/bookshop'));
  writeFingerprints(path.join(evalRoot, 'generated/procurement'));

  const manifest = {
    schemaVersion: '1.0.0',
    iteration: 'F14.8',
    provisionedAt: new Date().toISOString(),
    node: process.version,
    evalRoot: '.local/f14-8-eval',
    toolchains: TOOLCHAINS,
    samples: {
      bookshop: {
        url: BOOKSHOP_URL,
        commit: BOOKSHOP_SHA,
        license: 'Apache-2.0 (stated in upstream README)',
      },
      procurement: {
        source: 'packages/eval/fixtures/f14-8/samples/procurement',
        license: 'Apache-2.0',
        authorship: 'independently-authored-for-fssync-eval',
      },
    },
  };
  fs.writeFileSync(
    path.join(evalRoot, 'provision-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  console.log(JSON.stringify({ ok: true, evalRoot, manifest }, null, 2));
}

main();
