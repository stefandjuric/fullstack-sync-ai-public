#!/usr/bin/env node
/**
 * F15.3 evaluation-only CSN location enrichment.
 *
 * Compiles local CAP samples with @sap/cds-compiler `withLocations: 'withEndPosition'`
 * using toolchains already installed under `.local/f14-8-eval/tools/`.
 * Writes CSN JSON under `.local/f14-8-eval/generated-locations/`.
 *
 * This script is not a production analysis path. Importers, discovery,
 * orchestration, and MCP tools must not invoke it.
 *
 * Usage (from repo root, after F14.8 provisioning):
 *   node packages/eval/scripts/f15-3-enrich-csn-locations.mjs
 */
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const evalRoot = path.join(repoRoot, '.local/f14-8-eval');
const outRoot = path.join(evalRoot, 'generated-locations');

const TOOLCHAINS = [
  { id: 'cds-v9', dir: path.join(evalRoot, 'tools/cds-v9') },
  { id: 'cds-v10', dir: path.join(evalRoot, 'tools/cds-v10') },
];

const SAMPLES = [
  {
    id: 'bookshop',
    dir: path.join(evalRoot, 'checkouts/bookshop'),
  },
  {
    id: 'procurement',
    dir: path.join(evalRoot, 'samples/procurement'),
    fallback: path.join(repoRoot, 'packages/eval/fixtures/f14-8/samples/procurement'),
  },
];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function countLocations(value, acc) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) countLocations(item, acc);
    return;
  }
  const location = value.$location;
  if (location && typeof location === 'object') {
    acc.locationCount += 1;
    if (typeof location.endLine === 'number' && typeof location.endCol === 'number') {
      acc.locationsWithEnd += 1;
    } else {
      acc.locationsStartOnly += 1;
    }
  }
  for (const key of Object.keys(value)) {
    if (key === '$location') continue;
    countLocations(value[key], acc);
  }
}

function compileSample(toolchain, sampleDir) {
  const require = createRequire(path.join(toolchain.dir, 'package.json'));
  const compiler = require('@sap/cds-compiler');
  const cdsHome = path.join(toolchain.dir, 'node_modules/@sap/cds');
  if (!fs.existsSync(cdsHome)) {
    throw new Error(`Toolchain ${toolchain.id} is missing @sap/cds`);
  }
  const entry = fs.existsSync(path.join(sampleDir, 'index.cds')) ? 'index.cds' : null;
  if (!entry) {
    throw new Error(`Sample has no index.cds: ${path.basename(sampleDir)}`);
  }
  const messages = [];
  const csn = compiler.compileSync([entry], sampleDir, {
    withLocations: 'withEndPosition',
    messages,
    cdsHome,
  });
  return { csn, messageCount: messages.length };
}

function resolveSample(sample) {
  if (fs.existsSync(path.join(sample.dir, 'index.cds'))) return sample.dir;
  if (sample.fallback && fs.existsSync(path.join(sample.fallback, 'index.cds'))) {
    return sample.fallback;
  }
  return null;
}

function main() {
  const available = TOOLCHAINS.filter((tc) => fs.existsSync(path.join(tc.dir, 'package.json')));
  if (available.length === 0) {
    console.error(
      'No F14.8 toolchains under .local/f14-8-eval/tools. Run packages/eval/scripts/f14-8-provision-corpus.mjs first.',
    );
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(outRoot, { recursive: true });
  const outputs = [];

  for (const sample of SAMPLES) {
    const sampleDir = resolveSample(sample);
    if (!sampleDir) {
      outputs.push({ sample: sample.id, skipped: true, reason: 'sample-missing' });
      continue;
    }
    for (const toolchain of available) {
      const destination = path.join(outRoot, sample.id, toolchain.id);
      fs.mkdirSync(destination, { recursive: true });
      const { csn, messageCount } = compileSample(toolchain, sampleDir);
      const modelPath = path.join(destination, 'model.csn.json');
      fs.writeFileSync(modelPath, `${JSON.stringify(csn, null, 2)}\n`);
      const counts = { locationCount: 0, locationsWithEnd: 0, locationsStartOnly: 0 };
      countLocations(csn, counts);
      const summary = {
        sample: sample.id,
        toolchain: toolchain.id,
        withLocations: 'withEndPosition',
        evaluationOnly: true,
        compilerMessageCount: messageCount,
        definitionCount: csn.definitions ? Object.keys(csn.definitions).length : 0,
        ...counts,
        sha256: sha256File(modelPath),
        output: `.local/f14-8-eval/generated-locations/${sample.id}/${toolchain.id}/model.csn.json`,
      };
      fs.writeFileSync(path.join(destination, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
      outputs.push(summary);
      if (counts.locationsWithEnd < 1) {
        throw new Error(`${sample.id}/${toolchain.id} produced no end positions`);
      }
    }
  }

  const manifest = {
    schemaVersion: '1.0.0',
    iteration: 'F15.3',
    evaluationOnly: true,
    withLocations: 'withEndPosition',
    evalRoot: '.local/f14-8-eval',
    outputRoot: '.local/f14-8-eval/generated-locations',
    generatedAt: new Date().toISOString(),
    outputs,
  };
  fs.writeFileSync(path.join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ ok: true, outputs: outputs.map((o) => o.output ?? o.reason) }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
