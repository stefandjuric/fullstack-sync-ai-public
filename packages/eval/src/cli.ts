#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { SYNPRIVX_EVAL_DATASET } from './dataset.js';
import { formatEvalJson, formatEvalMarkdown } from './report.js';
import { runProjectBenchmark } from './runner.js';
import { DEFAULT_EVAL_BUDGETS } from './types.js';

interface CliArgs {
  projectRoot: string;
  configPath: string;
  outputJson?: string;
  outputMd?: string;
  warmupRuns: number;
  measuredRuns: number;
  budgets: number[];
}

function parseArgs(argv: readonly string[]): CliArgs {
  let projectRoot = '';
  let configPath = 'fssync.config.json';
  let outputJson: string | undefined;
  let outputMd: string | undefined;
  let warmupRuns = 3;
  let measuredRuns = 20;
  let budgets: number[] = [...DEFAULT_EVAL_BUDGETS];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--project' && next) {
      projectRoot = next;
      i += 1;
    } else if (arg === '--config' && next) {
      configPath = next;
      i += 1;
    } else if (arg === '--output-json' && next) {
      outputJson = next;
      i += 1;
    } else if (arg === '--output-md' && next) {
      outputMd = next;
      i += 1;
    } else if (arg === '--warmup' && next) {
      warmupRuns = Number.parseInt(next, 10);
      i += 1;
    } else if (arg === '--runs' && next) {
      measuredRuns = Number.parseInt(next, 10);
      i += 1;
    } else if (arg === '--budgets' && next) {
      budgets = next
        .split(',')
        .map((item) => Number.parseInt(item.trim(), 10))
        .filter((value) => Number.isFinite(value) && value > 0);
      i += 1;
    }
  }

  if (!projectRoot) {
    throw new Error(
      'Usage: fssync-eval --project <dir> [--config <path>] [--output-json <file>] [--output-md <file>] [--warmup <n>] [--runs <n>]',
    );
  }

  return {
    projectRoot,
    configPath,
    ...(outputJson ? { outputJson } : {}),
    ...(outputMd ? { outputMd } : {}),
    warmupRuns,
    measuredRuns,
    budgets,
  };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const report = runProjectBenchmark({
    dataset: SYNPRIVX_EVAL_DATASET,
    projectRoot: args.projectRoot,
    configPath: args.configPath,
    budgets: args.budgets,
    warmupRuns: args.warmupRuns,
    measuredRuns: args.measuredRuns,
  });

  const json = formatEvalJson(report);
  const md = formatEvalMarkdown(report);

  if (args.outputJson) {
    fs.mkdirSync(path.dirname(path.resolve(args.outputJson)), { recursive: true });
    fs.writeFileSync(args.outputJson, json, 'utf8');
  }
  if (args.outputMd) {
    fs.mkdirSync(path.dirname(path.resolve(args.outputMd)), { recursive: true });
    fs.writeFileSync(args.outputMd, md, 'utf8');
  }

  if (!args.outputMd) {
    process.stdout.write(md);
  }
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
