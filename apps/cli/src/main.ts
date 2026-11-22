#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  formatError,
  loadConfig,
  scanProject,
  type FssyncConfig,
  type ReportFormat,
  type ScanReport,
} from '@fssync/core';
import { renderJson, renderMarkdown, renderReport } from '@fssync/reporter';
import { DEFAULT_CONFIG, HELP } from './help.js';

export function run(argv: string[]): number {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        project: { type: 'string' },
        config: { type: 'string' },
        format: { type: 'string' },
        output: { type: 'string' },
        force: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    console.error(formatError(error));
    console.error(HELP);
    return 2;
  }

  if (parsed.values.help) {
    process.stdout.write(HELP);
    return 0;
  }

  const command = parsed.positionals[0];
  if (!command) {
    process.stdout.write(HELP);
    return 0;
  }
  if (parsed.positionals.length > 1) {
    console.error(`Unexpected argument "${parsed.positionals[1]}".`);
    console.error(HELP);
    return 2;
  }

  const projectRoot = path.resolve(optionString(parsed.values.project) ?? process.cwd());
  try {
    if (command === 'init') return init(projectRoot, parsed.values.force === true);
    if (command === 'scan') {
      return scan(projectRoot, {
        config: optionString(parsed.values.config),
        format: optionString(parsed.values.format),
        output: optionString(parsed.values.output),
      });
    }
  } catch (error) {
    console.error(formatError(error));
    return 2;
  }

  console.error(`Unknown command "${command}".`);
  console.error(HELP);
  return 2;
}

function init(projectRoot: string, force: boolean): number {
  fs.mkdirSync(projectRoot, { recursive: true });
  const target = path.join(projectRoot, 'fssync.config.json');
  if (fs.existsSync(target) && !force) {
    throw new Error(`Config already exists: ${target}. Pass --force to overwrite.`);
  }
  fs.writeFileSync(target, DEFAULT_CONFIG);
  console.log(`Wrote ${target}`);
  return 0;
}

function scan(
  projectRoot: string,
  args: { config: string | undefined; format: string | undefined; output: string | undefined },
): number {
  const configPath = path.resolve(projectRoot, args.config ?? 'fssync.config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Config not found: ${configPath}. Run "fssync init" in the project first.`);
  }
  const config = loadConfig(configPath);
  const format = parseFormat(args.format) ?? config.output?.format ?? 'console';
  const report = scanProject({ projectRoot, config });
  const rendered = renderReport(format, report);
  const output = args.output ?? config.output?.path;
  if (output) writeReport(projectRoot, config, configPath, output, format, report, rendered);
  process.stdout.write(rendered.endsWith('\n') ? rendered : `${rendered}\n`);
  return report.summary.errors > 0 ? 1 : 0;
}

function writeReport(
  projectRoot: string,
  config: FssyncConfig,
  configPath: string,
  output: string,
  format: ReportFormat,
  report: ScanReport,
  rendered: string,
): void {
  const absolute = path.resolve(projectRoot, output);
  const frontendRoot = path.resolve(projectRoot, config.frontend.root);
  const openapiPath = path.resolve(projectRoot, config.backend.openapi);
  if (absolute === path.resolve(configPath) || absolute === openapiPath) {
    throw new Error('Refusing to overwrite the config or the OpenAPI document with the report.');
  }
  const relativeToFrontend = path.relative(frontendRoot, absolute);
  if (
    relativeToFrontend === '' ||
    (!relativeToFrontend.startsWith('..') && !path.isAbsolute(relativeToFrontend))
  ) {
    throw new Error('Refusing to write the report inside the frontend source root.');
  }
  const base = path.basename(absolute);
  if (base === '.env' || base.startsWith('.env.')) {
    throw new Error('Refusing to write the report to an env file.');
  }
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, reportFileContents(absolute, format, report, rendered));
}

function reportFileContents(
  filePath: string,
  format: ReportFormat,
  report: ScanReport,
  rendered: string,
): string {
  if (filePath.endsWith('.json') || (format === 'console' && filePath.endsWith('.json')))
    return renderJson(report);
  if (filePath.endsWith('.md') || filePath.endsWith('.markdown')) return renderMarkdown(report);
  return rendered.endsWith('\n') ? rendered : `${rendered}\n`;
}

function optionString(
  value: string | boolean | Array<string | boolean> | undefined,
): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function parseFormat(value: string | undefined): ReportFormat | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  if (normalized === 'console' || normalized === 'json' || normalized === 'markdown')
    return normalized;
  throw new Error(`Unknown format "${value}". Expected console, json, or markdown.`);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  process.exitCode = run(process.argv.slice(2));
}
