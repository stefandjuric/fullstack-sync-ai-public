#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  analyzeChangeImpact,
  buildProjectDependencyGraph,
  discoverProject,
  formatError,
  IMPACT_RELATIONS,
  loadConfig,
  runDoctor,
  scanProject,
  type DoctorReport,
  type FssyncConfig,
  type ImpactRelation,
  type ProjectDiscoveryResult,
  type ReportFormat,
  type ScanReport,
} from '@fssync/core';
import { renderJson, renderMarkdown, renderReport } from '@fssync/reporter';
import { lookupExplanation, renderExplanationsConsole } from './explain.js';
import { CLI_VERSION, DEFAULT_CONFIG, HELP } from './help.js';
import { runIntelligenceCommand } from './intelligence/index.js';
import {
  inspectLifecycleStatus,
  refreshLifecycleArtifacts,
  renderLifecycleRefreshConsole,
  renderLifecycleStatusConsole,
  resolveContainedPath,
} from './lifecycle/index.js';

export function resolveMcpEntryPath(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Monorepo workspace build layout: apps/cli/dist -> apps/mcp-server/dist/main.js
    path.resolve(here, '../../mcp-server/dist/main.js'),
    // Bundled developer-preview single-package layout: dist/cli/main.js -> dist/mcp/main.js
    path.resolve(here, '../mcp/main.js'),
    path.resolve(here, './mcp-server.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function run(argv: string[]): number | Promise<number> {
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
        'dry-run': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        debug: { type: 'boolean', default: false },
        node: { type: 'string' },
        operation: { type: 'string' },
        relation: { type: 'string' },
        depth: { type: 'string' },
        limit: { type: 'string' },
        provider: { type: 'string', multiple: true },
        artifact: { type: 'string', multiple: true },
        sarif: { type: 'string', multiple: true },
        csn: { type: 'string' },
        odata: { type: 'string', multiple: true },
        correlate: { type: 'boolean', default: false },
        'skip-correlation': { type: 'boolean', default: false },
        'enable-discovery': { type: 'boolean', default: false },
        'intelligence-config': { type: 'string' },
        'experimental-tools': { type: 'boolean', default: false },
        'authorize-snapshot': { type: 'boolean', default: false },
        'sap-mcp-dir': { type: 'string' },
        queries: { type: 'string' },
        offline: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    console.error(formatError(error));
    console.error(HELP);
    return 2;
  }

  if (parsed.values.version) {
    process.stdout.write(`${CLI_VERSION}\n`);
    return 0;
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

  const extraPositionals = parsed.positionals.slice(1);
  if (command === 'intelligence') {
    if (extraPositionals.length !== 1) {
      console.error(
        'intelligence requires exactly one subcommand: discover, status, import, refresh, correlate, handlers, or acquire-sap-docs.',
      );
      console.error(HELP);
      return 2;
    }
  } else if (command === 'explain') {
    if (extraPositionals.length > 1) {
      console.error(`Unexpected argument "${extraPositionals[1]}".`);
      console.error(HELP);
      return 2;
    }
  } else if (extraPositionals.length > 0) {
    console.error(`Unexpected argument "${extraPositionals[0]}".`);
    console.error(HELP);
    return 2;
  }

  const projectRoot = path.resolve(optionString(parsed.values.project) ?? process.cwd());
  const formatFlag =
    parsed.values.json === true ? 'json' : optionString(parsed.values.format);

  try {
    if (command === 'init') {
      return init(projectRoot, {
        config: optionString(parsed.values.config),
        force: parsed.values.force === true,
        dryRun: parsed.values['dry-run'] === true,
        json: formatFlag?.toLowerCase() === 'json',
      });
    }
    if (command === 'scan') {
      return scan(projectRoot, {
        config: optionString(parsed.values.config),
        format: formatFlag,
        output: optionString(parsed.values.output),
      });
    }
    if (command === 'doctor') {
      return doctor(projectRoot, {
        config: optionString(parsed.values.config),
        format: formatFlag,
        debug: parsed.values.debug === true,
      });
    }
    if (command === 'explain') {
      return explain(extraPositionals[0], formatFlag);
    }
    if (command === 'impact') {
      return impact(projectRoot, {
        config: optionString(parsed.values.config),
        node: optionString(parsed.values.node),
        operation: optionString(parsed.values.operation),
        relation: optionString(parsed.values.relation),
        depth: optionString(parsed.values.depth),
        limit: optionString(parsed.values.limit),
        format: formatFlag,
      });
    }
    if (command === 'status') {
      return statusCommand(projectRoot, {
        config: optionString(parsed.values.config),
        format: formatFlag,
      });
    }
    if (command === 'refresh') {
      return refreshCommand(projectRoot, {
        config: optionString(parsed.values.config),
        force: parsed.values.force === true,
        format: formatFlag,
      });
    }
    if (command === 'intelligence') {
      const format = parseSimpleFormat(formatFlag) ?? 'console';
      const providers = optionStringList(parsed.values.provider);
      return runIntelligenceCommand(extraPositionals[0]!, {
        projectRoot,
        config: optionString(parsed.values.config),
        intelligenceConfig: optionString(parsed.values['intelligence-config']),
        format,
        enableDiscovery: parsed.values['enable-discovery'] === true,
        dryRun: parsed.values['dry-run'] === true,
        force: parsed.values.force === true,
        provider: providers[0],
        providers,
        artifacts: optionStringList(parsed.values.artifact),
        sarif: optionStringList(parsed.values.sarif),
        csn: optionString(parsed.values.csn),
        odata: optionStringList(parsed.values.odata),
        correlate: parsed.values.correlate === true,
        authorizeSnapshot: parsed.values['authorize-snapshot'] === true,
        sapMcpDir: optionString(parsed.values['sap-mcp-dir']),
        queriesFile: optionString(parsed.values.queries),
        offline: parsed.values.offline === true,
        skipCorrelation: parsed.values['skip-correlation'] === true,
      });
    }
    if (command === 'mcp') {
      return startMcp(parsed.values['experimental-tools'] === true);
    }
  } catch (error) {
    console.error(formatError(error));
    return 2;
  }

  console.error(`Unknown command "${command}".`);
  console.error(HELP);
  return 2;
}

function init(
  projectRoot: string,
  options: { config?: string; force: boolean; dryRun: boolean; json: boolean },
): number {
  const target = path.resolve(projectRoot, options.config ?? 'fssync.config.json');
  const exists = fs.existsSync(projectRoot) && fs.statSync(projectRoot).isDirectory();
  const discovery: ProjectDiscoveryResult | undefined = exists
    ? discoverProject(projectRoot)
    : undefined;

  if (discovery?.status === 'ambiguous') {
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            action: 'blocked-ambiguous',
            written: false,
            targetPath: target,
            discovery,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      console.error(
        `Ambiguous project layout in ${projectRoot}. Refusing to guess silently:`,
      );
      for (const line of discovery.guidance) {
        console.error(`  - ${line}`);
      }
      if (discovery.frontendCandidates.length > 0) {
        console.error(
          `  Frontend candidates: ${discovery.frontendCandidates.map((c) => c.root).join(', ')}`,
        );
      }
      if (discovery.openapiCandidates.length > 0) {
        console.error(
          `  OpenAPI candidates: ${discovery.openapiCandidates.map((c) => c.path).join(', ')}`,
        );
      }
      console.error('Create fssync.config.json explicitly or select a single project directory.');
    }
    return 2;
  }

  const configBody =
    discovery?.status === 'confirmed' && discovery.suggestedConfig
      ? `${JSON.stringify(discovery.suggestedConfig, null, 2)}\n`
      : discovery?.status === 'incomplete' && discovery.frontendCandidates[0]
        ? `${JSON.stringify(
            {
              frontend: {
                root:
                  discovery.frontendCandidates[0].root === '.'
                    ? '.'
                    : `./${discovery.frontendCandidates[0].root}`,
                ...(discovery.frontendCandidates[0].tsconfig
                  ? { tsconfig: `./${discovery.frontendCandidates[0].tsconfig}` }
                  : {}),
              },
              backend: {
                openapi: './openapi.json',
              },
              output: {
                format: 'console',
              },
            },
            null,
            2,
          )}\n`
        : DEFAULT_CONFIG;

  if (options.dryRun) {
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            action: 'dry-run',
            written: false,
            targetPath: target,
            wouldOverwrite: fs.existsSync(target),
            discovery,
            previewConfig: JSON.parse(configBody) as unknown,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      process.stdout.write(`Dry run — no files were written.\n`);
      process.stdout.write(`Target config: ${target}\n`);
      if (discovery) {
        process.stdout.write(`Discovery status: ${discovery.status}\n`);
        for (const line of discovery.guidance) {
          process.stdout.write(`  - ${line}\n`);
        }
      }
      process.stdout.write(`\nPreview fssync.config.json:\n${configBody}`);
    }
    return 0;
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target) && !options.force) {
    throw new Error(`Config already exists: ${target}. Pass --force to overwrite.`);
  }
  fs.writeFileSync(target, configBody, 'utf8');

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          action: 'wrote-config',
          written: true,
          targetPath: target,
          discovery,
          config: JSON.parse(configBody) as unknown,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(`Wrote ${target}\n`);
    if (discovery && discovery.status !== 'confirmed') {
      process.stdout.write(`Discovery status: ${discovery.status}\n`);
      for (const line of discovery.guidance) {
        process.stdout.write(`  Note: ${line}\n`);
      }
    }
  }
  return 0;
}

function scan(
  projectRoot: string,
  args: { config: string | undefined; format: string | undefined; output: string | undefined },
): number {
  const configPath = path.resolve(projectRoot, args.config ?? 'fssync.config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `Config not found: ${configPath}. Run "fssync init --project <dir>" or "fssync doctor" first.`,
    );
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

function doctor(
  projectRoot: string,
  options: { config?: string; format?: string; debug: boolean },
): number {
  const format = parseSimpleFormat(options.format) ?? 'console';
  const mcpEntryPath = resolveMcpEntryPath();
  const report = runDoctor({
    projectRoot,
    ...(options.config ? { configPath: options.config } : {}),
    ...(mcpEntryPath ? { mcpEntryPath } : {}),
    debug: options.debug,
  });
  if (format === 'json') {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(renderDoctorConsole(report));
  }
  return report.ok ? 0 : 2;
}

function renderDoctorConsole(report: DoctorReport): string {
  const lines: string[] = [
    `FullStack Sync AI Doctor (${report.ok ? 'READY' : 'ISSUES FOUND'})`,
    `Project: ${report.projectRoot}`,
    `Config:  ${report.configPath}`,
    `Node:    ${report.nodeVersion}`,
    `Summary: ${report.summary.ok} ok, ${report.summary.warn} warning(s), ${report.summary.error} error(s) | canScan=${report.canScan}`,
    '',
  ];
  for (const check of report.checks) {
    const tag = check.status === 'ok' ? 'OK  ' : check.status === 'warn' ? 'WARN' : 'ERR ';
    lines.push(`[${tag}] ${check.component} (${check.id}): ${check.problem}`);
    if (check.path) lines.push(`       Path: ${check.path}`);
    if (check.status !== 'ok') {
      lines.push(`       Resolution: ${check.resolution}`);
      lines.push(`       Can continue: ${check.canContinue ? 'yes' : 'no'}`);
    }
    if (check.debug) {
      lines.push(`       Debug: ${check.debug}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function explain(topic: string | undefined, formatFlag: string | undefined): number {
  const format = parseSimpleFormat(formatFlag) ?? 'console';
  const res = lookupExplanation(topic);
  if (!res.found) {
    console.error(
      `Unknown rule or topic "${topic}". Run "fssync explain" with no arguments to list all rules and topics.`,
    );
    return 2;
  }
  if (format === 'json') {
    process.stdout.write(`${JSON.stringify({ query: res.query ?? null, entries: res.entries }, null, 2)}\n`);
  } else {
    process.stdout.write(renderExplanationsConsole(res.entries));
  }
  return 0;
}

function impact(
  projectRoot: string,
  options: {
    config?: string;
    node?: string;
    operation?: string;
    relation?: string;
    depth?: string;
    limit?: string;
    format?: string;
  },
): number {
  if (!options.node && !options.operation) {
    throw new Error(
      'impact requires --node <nodeId> or --operation "<METHOD /path>" (for example --operation "GET /api/orders").',
    );
  }
  if (options.node && options.operation) {
    throw new Error('Pass either --node or --operation, not both.');
  }
  const format = parseSimpleFormat(options.format) ?? 'console';
  const configPath = path.resolve(projectRoot, options.config ?? 'fssync.config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Config not found: ${configPath}. Run "fssync init" first.`);
  }
  const config = loadConfig(configPath);
  const snapshot = buildProjectDependencyGraph({ projectRoot, config });

  let nodeId = options.node;
  if (!nodeId && options.operation) {
    const normalized = options.operation.trim().replace(/\s+/, ' ');
    const opNode = snapshot.nodes.find(
      (n) => n.type === 'API_OPERATION' && n.name.toLowerCase() === normalized.toLowerCase(),
    );
    if (!opNode) {
      const available = snapshot.nodes
        .filter((n) => n.type === 'API_OPERATION')
        .map((n) => n.name)
        .slice(0, 10);
      throw new Error(
        `No API_OPERATION node matched "${options.operation}".${
          available.length > 0 ? ` Available operations: ${available.join(', ')}` : ''
        }`,
      );
    }
    nodeId = opNode.id;
  }

  let relation: ImpactRelation = 'all';
  if (options.relation) {
    const rel = options.relation.toLowerCase() as ImpactRelation;
    if (!(IMPACT_RELATIONS as readonly string[]).includes(rel)) {
      throw new Error(
        `Invalid --relation "${options.relation}". Expected one of: ${IMPACT_RELATIONS.join(', ')}.`,
      );
    }
    relation = rel;
  }
  const maxDepth = options.depth ? parsePositiveInt('--depth', options.depth) : undefined;
  const limit = options.limit ? parsePositiveInt('--limit', options.limit) : undefined;

  const result = analyzeChangeImpact(snapshot, {
    nodeId: nodeId!,
    relation,
    ...(maxDepth !== undefined ? { maxDepth } : {}),
    ...(limit !== undefined ? { limit } : {}),
  });

  if (format === 'json') {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    if (!result.found) {
      console.error(result.message ?? `Node not found: ${nodeId}`);
      return 2;
    }
    const lines: string[] = [
      `Static Change Impact for ${result.start?.name ?? nodeId} (${result.start?.id ?? nodeId})`,
      `Relation: ${result.relation} | Max depth: ${result.maxDepth} | Impacted: ${result.impactedCount} (returned ${result.pagination.returned})`,
      `Note: ${result.note}`,
      '',
    ];
    if (result.impacted.length === 0) {
      lines.push('No static dependents reached within the requested depth and relation.');
    } else {
      for (const item of result.impacted) {
        const loc = item.filePath
          ? `${item.filePath}${item.location ? `:${item.location.line}` : ''}`
          : '(no file)';
        const edges = item.edges.map((e) => e.type).join(' -> ');
        lines.push(`  [d=${item.distance}] ${item.type} ${item.name} (${loc}) via ${edges}`);
      }
    }
    lines.push('');
    process.stdout.write(lines.join('\n'));
  }
  return result.found ? 0 : 2;
}

function statusCommand(
  projectRoot: string,
  options: { config?: string; format?: string },
): number {
  const format = parseSimpleFormat(options.format) ?? 'console';
  const report = inspectLifecycleStatus({
    projectRoot,
    ...(options.config ? { configPath: options.config } : {}),
  });
  const payload =
    format === 'json'
      ? `${JSON.stringify(report, null, 2)}\n`
      : renderLifecycleStatusConsole(report);
  process.stdout.write(payload);
  if (!report.configOk) return 2;
  const blocking = report.artifacts.some(
    (a) =>
      (a.kind === 'documentation' || a.kind === 'test-intelligence') &&
      (a.availability === 'CORRUPT' || a.availability === 'INCOMPATIBLE' || a.availability === 'BLOCKED'),
  );
  return blocking ? 1 : 0;
}

function refreshCommand(
  projectRoot: string,
  options: { config?: string; force: boolean; format?: string },
): number {
  const format = parseSimpleFormat(options.format) ?? 'console';
  const result = refreshLifecycleArtifacts({
    projectRoot,
    ...(options.config ? { configPath: options.config } : {}),
    force: options.force,
  });
  const payload =
    format === 'json'
      ? `${JSON.stringify(result, null, 2)}\n`
      : renderLifecycleRefreshConsole(result);
  process.stdout.write(payload);
  if (result.mode === 'BLOCKED') return 2;
  if (!result.ok) return 1;
  return 0;
}

function startMcp(experimentalTools: boolean): number {
  const mcpEntry = resolveMcpEntryPath();
  if (!mcpEntry) {
    throw new Error(
      'Unable to locate built MCP stdio server entrypoint. Run "pnpm build" or reinstall the FullStack Sync AI package.',
    );
  }
  const args = [mcpEntry, ...(experimentalTools ? ['--experimental-tools'] : [])];
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (res.error) throw res.error;
  return res.status ?? 0;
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
  // V26: scan --output / config output.path must stay under --project (no absolute escape).
  const absolute = resolveContainedPath(projectRoot, output, 'Report output path');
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

function optionStringList(
  value: string | boolean | Array<string | boolean> | undefined,
): string[] {
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.filter((v): v is string => typeof v === 'string');
}

function parsePositiveInt(flag: string, raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < 1 || String(n) !== raw.trim()) {
    throw new Error(`${flag} must be a positive integer (received "${raw}").`);
  }
  return n;
}

function parseFormat(value: string | undefined): ReportFormat | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  if (normalized === 'console' || normalized === 'json' || normalized === 'markdown')
    return normalized;
  throw new Error(`Unknown format "${value}". Expected console, json, or markdown.`);
}

function parseSimpleFormat(value: string | undefined): 'console' | 'json' | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  if (normalized === 'console' || normalized === 'json') return normalized;
  throw new Error(`Unknown format "${value}". Expected console or json.`);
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
  Promise.resolve(run(process.argv.slice(2))).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(formatError(error));
      process.exitCode = 1;
    },
  );
}
