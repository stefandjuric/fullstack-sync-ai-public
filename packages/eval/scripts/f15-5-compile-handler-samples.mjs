#!/usr/bin/env node
/* global process, console */
/**
 * F15.5 evaluation-only compilation of the independently authored CAP handler samples.
 *
 * Compiles `packages/eval/fixtures/f15-5/samples/<sample>/index.cds` with the
 * pinned CAP toolchains already provisioned under `.local/f14-8-eval/tools/`
 * (see f14-8-provision-corpus.mjs). Only `.cds` model files are read; handler
 * JS/TS files are never loaded or executed.
 *
 * Outputs (ignored, not committed):
 *   .local/f14-8-eval/generated/f15-5/<sample>/<v9|v10>/model.csn.json          ordinary CSN
 *   .local/f14-8-eval/generated-locations/f15-5-<sample>/<cds-v9|cds-v10>/model.csn.json  location-enriched
 *
 * With `--write-fixtures`, the cds-v10 ordinary CSN is also written to
 * `packages/eval/fixtures/f15-5/samples/<sample>/model/model.csn.json` so the
 * unprovisioned test profile has a compiler-produced model to bind against, and
 * per-service OData V4 EDMX is written to `model/odata/<Service>.edmx.xml`.
 *
 * This script is not a production analysis path.
 */
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const evalRoot = path.join(repoRoot, '.local/f14-8-eval');
const samplesRoot = path.join(repoRoot, 'packages/eval/fixtures/f15-5/samples');
const SAMPLES = ['orders-js', 'catalog-ts'];
const TOOLCHAINS = [
  { id: 'cds-v9', outKey: 'v9', dir: path.join(evalRoot, 'tools/cds-v9') },
  { id: 'cds-v10', outKey: 'v10', dir: path.join(evalRoot, 'tools/cds-v10') },
];

function compile(toolchain, sampleDir, withLocations) {
  const require = createRequire(path.join(toolchain.dir, 'package.json'));
  const compiler = require('@sap/cds-compiler');
  const cdsHome = path.join(toolchain.dir, 'node_modules/@sap/cds');
  const messages = [];
  const csn = compiler.compileSync(['index.cds'], sampleDir, {
    ...(withLocations ? { withLocations: 'withEndPosition' } : {}),
    messages,
    cdsHome,
  });
  const errors = messages.filter((m) => m.severity === 'Error');
  if (errors.length > 0) {
    throw new Error(`${toolchain.id} compile errors: ${errors.map((m) => m.message).join('; ')}`);
  }
  return { csn, messageCount: messages.length };
}

function write(file, csn) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(csn, null, 2)}\n`);
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function main() {
  const writeFixtures = process.argv.includes('--write-fixtures');
  const available = TOOLCHAINS.filter((tc) => fs.existsSync(path.join(tc.dir, 'package.json')));
  if (available.length === 0) {
    console.error('No provisioned CAP toolchains under .local/f14-8-eval/tools.');
    process.exitCode = 1;
    return;
  }
  const outputs = [];
  for (const sample of SAMPLES) {
    const sampleDir = path.join(samplesRoot, sample);
    for (const toolchain of available) {
      const ordinary = compile(toolchain, sampleDir, false);
      const enriched = compile(toolchain, sampleDir, true);
      const ordinaryFile = path.join(evalRoot, 'generated/f15-5', sample, toolchain.outKey, 'model.csn.json');
      const enrichedFile = path.join(
        evalRoot,
        'generated-locations',
        `f15-5-${sample}`,
        toolchain.id,
        'model.csn.json',
      );
      outputs.push({
        sample,
        toolchain: toolchain.id,
        evaluationOnly: true,
        definitionCount: Object.keys(ordinary.csn.definitions ?? {}).length,
        ordinarySha256: write(ordinaryFile, ordinary.csn),
        enrichedSha256: write(enrichedFile, enriched.csn),
        compilerMessageCount: ordinary.messageCount,
      });
      if (writeFixtures && toolchain.id === 'cds-v10') {
        write(path.join(sampleDir, 'model/model.csn.json'), ordinary.csn);
        const require = createRequire(path.join(toolchain.dir, 'package.json'));
        const compiler = require('@sap/cds-compiler');
        const services = Object.entries(ordinary.csn.definitions ?? {})
          .filter(([, def]) => def.kind === 'service')
          .map(([name]) => name)
          .sort();
        for (const service of services) {
          const edmx = compiler.to.edmx(ordinary.csn, { service, odataVersion: 'v4', messages: [] });
          const edmxFile = path.join(sampleDir, 'model/odata', `${service}.edmx.xml`);
          fs.mkdirSync(path.dirname(edmxFile), { recursive: true });
          fs.writeFileSync(edmxFile, edmx.endsWith('\n') ? edmx : `${edmx}\n`);
        }
      }
    }
  }
  console.log(JSON.stringify({ iteration: 'F15.5', outputs }, null, 2));
}

main();
