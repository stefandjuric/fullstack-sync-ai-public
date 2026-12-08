#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { SYNPRIVX_COMPACT_EVAL_DATASET, SYNPRIVX_EVAL_DATASET } from './dataset.js';
import { formatEvalJson, formatEvalMarkdown } from './report.js';
import { runProjectBenchmark, type EvalStrategyKey } from './runner.js';
import { createLocalBpeTokenizer } from './tokenizer.js';
import { DEFAULT_EVAL_BUDGETS, type TokenizerEncoding } from './types.js';

interface CliArgs {
  projectRoot: string;
  configPath: string;
  dataset: 'f6-2-v1' | 'compact-v2';
  strategyKeys?: readonly EvalStrategyKey[];
  outputJson?: string;
  outputMd?: string;
  warmupRuns: number;
  measuredRuns: number;
  budgets: number[];
  tokenizerEncoding?: TokenizerEncoding;
  dualTokenizers: boolean;
}

const VALID_STRATEGY_KEYS: readonly EvalStrategyKey[] = [
  'legacy',
  'v2',
  'compact-metadata',
  'compact-snippets',
  'experimental-graph-chunks',
];

function isValidStrategyKey(value: string): value is EvalStrategyKey {
  return (VALID_STRATEGY_KEYS as readonly string[]).includes(value);
}

function parseArgs(argv: readonly string[]): CliArgs {
  let projectRoot = '';
  let configPath = 'fssync.config.json';
  let dataset: 'f6-2-v1' | 'compact-v2' = 'f6-2-v1';
  let strategyKeys: EvalStrategyKey[] | undefined;
  let outputJson: string | undefined;
  let outputMd: string | undefined;
  let warmupRuns = 3;
  let measuredRuns = 20;
  let budgets: number[] = [...DEFAULT_EVAL_BUDGETS];
  let tokenizerEncoding: TokenizerEncoding | undefined;
  let dualTokenizers = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--project' && next) {
      projectRoot = next;
      i += 1;
    } else if (arg === '--config' && next) {
      configPath = next;
      i += 1;
    } else if (arg === '--dataset' && next) {
      if (next !== 'f6-2-v1' && next !== 'compact-v2') {
        throw new Error(`Unsupported dataset "${next}". Use f6-2-v1 or compact-v2.`);
      }
      dataset = next;
      i += 1;
    } else if (arg === '--strategies' && next) {
      strategyKeys = next.split(',').map((item) => {
        const key = item.trim();
        if (!isValidStrategyKey(key)) {
          throw new Error(
            `Unknown strategy "${key}". Valid: ${VALID_STRATEGY_KEYS.join(', ')}.`,
          );
        }
        return key;
      });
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
    } else if (arg === '--tokenizer' && next) {
      if (next !== 'o200k_base' && next !== 'cl100k_base') {
        throw new Error(`Unsupported tokenizer encoding "${next}". Use o200k_base or cl100k_base.`);
      }
      tokenizerEncoding = next;
      i += 1;
    } else if (arg === '--dual-tokenizers') {
      dualTokenizers = true;
    }
  }

  if (!projectRoot) {
    throw new Error(
      'Usage: fssync-eval --project <dir> [--config <path>] [--dataset f6-2-v1|compact-v2] [--strategies v2,compact-metadata,compact-snippets,experimental-graph-chunks] [--output-json <file>] [--output-md <file>] [--warmup <n>] [--runs <n>] [--tokenizer o200k_base|cl100k_base] [--dual-tokenizers]',
    );
  }

  return {
    projectRoot,
    configPath,
    dataset,
    ...(strategyKeys ? { strategyKeys } : {}),
    ...(outputJson ? { outputJson } : {}),
    ...(outputMd ? { outputMd } : {}),
    warmupRuns,
    measuredRuns,
    budgets,
    ...(tokenizerEncoding ? { tokenizerEncoding } : {}),
    dualTokenizers,
  };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const selectedDataset =
    args.dataset === 'compact-v2' ? SYNPRIVX_COMPACT_EVAL_DATASET : SYNPRIVX_EVAL_DATASET;
  const selectedStrategyKeys: readonly EvalStrategyKey[] | undefined =
    args.strategyKeys ??
    (args.dataset === 'compact-v2'
      ? ['v2', 'compact-metadata', 'compact-snippets']
      : undefined);

  const report = runProjectBenchmark({
    dataset: selectedDataset,
    projectRoot: args.projectRoot,
    configPath: args.configPath,
    ...(selectedStrategyKeys ? { strategyKeys: selectedStrategyKeys } : {}),
    budgets: args.budgets,
    warmupRuns: args.warmupRuns,
    measuredRuns: args.measuredRuns,
    ...(args.tokenizerEncoding
      ? { tokenizer: createLocalBpeTokenizer(args.tokenizerEncoding) }
      : {}),
    ...(args.dualTokenizers
      ? {
          dualTokenizers: {
            o200kBase: createLocalBpeTokenizer('o200k_base'),
            cl100kBase: createLocalBpeTokenizer('cl100k_base'),
          },
        }
      : {}),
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
