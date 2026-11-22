import fs from 'node:fs';
import path from 'node:path';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeFrontend } from '@fssync/react-analyzer';
import { evaluateCalls, sortFindings } from './compare.js';
import type { FssyncConfig } from './config.js';
import { ScanError } from './errors.js';
import { REPORT_SCHEMA_VERSION, type Finding, type ReportCall, type ScanReport } from './model.js';
import { redactList, redactText } from './redact.js';

const MAX_OPENAPI_BYTES = 5_000_000;

export interface ScanProjectOptions {
  projectRoot: string;
  config: FssyncConfig;
}

export interface ScanLayout {
  projectRoot: string;
  frontendRoot: string;
  openapiPath: string;
  tsconfigPath: string | undefined;
  include: string[] | undefined;
  exclude: string[] | undefined;
}

export function resolveScanLayout(options: ScanProjectOptions): ScanLayout {
  const projectRoot = path.resolve(options.projectRoot);
  const frontendRoot = path.resolve(projectRoot, options.config.frontend.root);
  const openapiPath = path.resolve(projectRoot, options.config.backend.openapi);
  assertReadableDocument(openapiPath, options.config.backend.openapi);
  if (!fs.existsSync(frontendRoot) || !fs.statSync(frontendRoot).isDirectory()) {
    throw new ScanError(`Frontend root does not exist: ${options.config.frontend.root}`);
  }
  const tsconfigRel = options.config.frontend.tsconfig;
  const tsconfigPath = tsconfigRel ? path.resolve(projectRoot, tsconfigRel) : undefined;
  if (tsconfigPath && !fs.existsSync(tsconfigPath)) {
    throw new ScanError(`TypeScript config does not exist: ${tsconfigRel}`);
  }
  return {
    projectRoot,
    frontendRoot,
    openapiPath,
    tsconfigPath,
    include: options.config.frontend.include,
    exclude: options.config.frontend.exclude,
  };
}

export function scanProject(options: ScanProjectOptions): ScanReport {
  const layout = resolveScanLayout(options);
  const openapiText = fs.readFileSync(layout.openapiPath, 'utf8');
  const contract = parseOpenApi(openapiText);
  const analysis = analyzeFrontend(analyzeOptions(layout));
  const evaluated = evaluateCalls(contract, analysis.calls);
  const findings = sortFindings(evaluated.flatMap((result) => result.findings)).map(redactFinding);
  const calls: ReportCall[] = evaluated.map((result) => ({
    method:
      result.call.methods && result.call.methods.length > 1
        ? result.call.methods.join(' | ')
        : result.call.method,
    path: result.call.path,
    file: result.call.file,
    line: result.call.line,
    column: result.call.column,
    unresolved:
      result.resolution === 'unresolved' ||
      result.call.unresolved ||
      result.findings.some((item) => item.ruleId === 'UNRESOLVED_CALL'),
    unresolvedReason: result.call.unresolvedReason,
    client: result.call.client,
    confidence: result.call.confidence,
    evidence: redactList(result.call.evidence),
    matched: result.matched,
    responseCompared: result.responseCompared,
    resolution: result.resolution,
    requestCheck: result.requestCheck,
    responseCheck: result.responseCheck,
  }));
  const operations = new Set(evaluated.flatMap((result) => result.operations));

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: 'fullstack-sync-ai',
    summary: {
      totalCalls: calls.length,
      matchedCalls: calls.filter((call) => call.matched).length,
      unresolvedCalls: calls.filter((call) => call.unresolved).length,
      errors: findings.filter((finding) => finding.severity === 'error').length,
      warnings: findings.filter((finding) => finding.severity === 'warning').length,
      infos: findings.filter((finding) => finding.severity === 'info').length,
      filesScanned: analysis.filesScanned.length,
      fullyResolvedCalls: evaluated.filter((result) => result.resolution === 'full').length,
      partiallyResolvedCalls: evaluated.filter((result) => result.resolution === 'partial').length,
      operationsMatched: operations.size,
      requestBodiesChecked: evaluated.filter((result) => result.requestCheck === 'checked').length,
      requestBodiesPartial: evaluated.filter((result) => result.requestCheck === 'partial').length,
      responseSchemasChecked: evaluated.filter((result) => result.responseCheck === 'checked')
        .length,
      responseSchemasPartial: evaluated.filter((result) => result.responseCheck === 'partial')
        .length,
      unsupportedPatterns: findings.filter((finding) => finding.ruleId === 'UNRESOLVED_CALL')
        .length,
    },
    filesScanned: analysis.filesScanned,
    calls,
    findings,
  };
}

export function analyzeOptions(layout: ScanLayout) {
  return {
    projectRoot: layout.projectRoot,
    frontendRoot: layout.frontendRoot,
    ...(layout.tsconfigPath ? { tsconfigPath: layout.tsconfigPath } : {}),
    ...(layout.include ? { include: layout.include } : {}),
    ...(layout.exclude ? { exclude: layout.exclude } : {}),
  };
}

function redactFinding(finding: Finding): Finding {
  return {
    ...finding,
    description: redactText(finding.description),
    expected: finding.expected === null ? null : redactText(finding.expected),
    observed: finding.observed === null ? null : redactText(finding.observed),
    suggestion: redactText(finding.suggestion),
    evidence: redactList(finding.evidence),
  };
}

function assertReadableDocument(filePath: string, displayPath: string): void {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(displayPath)) {
    throw new ScanError(
      'Remote OpenAPI URLs are not fetched. Point backend.openapi at a local JSON file.',
    );
  }
  const base = path.basename(filePath);
  if (base === '.env' || base.startsWith('.env.') || base === '.npmrc' || base === '.netrc') {
    throw new ScanError(`Refusing to read sensitive file "${base}".`);
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new ScanError(`OpenAPI document does not exist: ${displayPath}`);
  }
  if (fs.statSync(filePath).size > MAX_OPENAPI_BYTES) {
    throw new ScanError('OpenAPI document exceeds the 5 MB read limit.');
  }
}
