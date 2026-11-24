import fs from 'node:fs';
import path from 'node:path';
import {
  assembleTaskContext,
  TaskContextError,
  type TaskContextEnvelope,
  type TaskContextRequest,
} from '@fssync/context';
import {
  analyzeChangeImpact,
  buildProjectDependencyGraph,
  formatError,
  loadConfig,
  pathSpecificity,
  pathsMatch,
  projectGraphFingerprint,
  redactText,
  scanProject,
  type Finding,
  type ImpactQuery,
  type ProjectGraphSnapshot,
  type ScanReport,
  type Severity,
} from '@fssync/core';
import {
  HTTP_METHODS,
  parseOpenApi,
  type ApiContract,
  type ContractOperation,
  type HttpMethod,
} from '@fssync/openapi';
import { pageGraph, type GraphPage, type GraphQuery } from './graph-page.js';
import { presentImpact, type ImpactPage } from './impact-page.js';
import { resolveConfigPath, resolveProjectPath, ToolInputError } from './paths.js';

export interface ScanState {
  projectPath: string;
  configPath: string;
  report: ScanReport;
  contract: ApiContract;
  durationMs: number;
}

export interface FindingQuery {
  severity?: Severity;
  ruleId?: string;
  limit?: number;
}

const DEFAULT_FINDING_LIMIT = 50;
const MAX_FINDING_LIMIT = 100;

interface GraphCache {
  projectPath: string;
  configPath: string;
  fingerprint: string;
  snapshot: ProjectGraphSnapshot;
  contract: ApiContract;
}

export class ScanSession {
  private state: ScanState | null = null;
  private graphCache: GraphCache | null = null;

  scan(projectPath: string, configPath: string | undefined): Record<string, unknown> {
    const projectRoot = resolveProjectPath(projectPath);
    const resolvedConfig = resolveConfigPath(projectRoot, configPath);
    const config = loadConfig(resolvedConfig);
    const started = Date.now();
    const report = scanProject({ projectRoot, config });
    const durationMs = Date.now() - started;
    const openapiPath = path.resolve(projectRoot, config.backend.openapi);
    const contract = parseOpenApi(fs.readFileSync(openapiPath, 'utf8'));
    this.state = {
      projectPath: projectRoot,
      configPath: resolvedConfig,
      report,
      contract,
      durationMs,
    };
    return scanPayload(this.state);
  }

  findings(query: FindingQuery): Record<string, unknown> {
    const state = this.requireScan();
    const limit = clampLimit(query.limit);
    const matched = state.report.findings.filter((finding) => {
      if (query.severity && finding.severity !== query.severity) return false;
      if (query.ruleId && finding.ruleId !== query.ruleId) return false;
      return true;
    });
    const returned = matched.slice(0, limit).map(publicFinding);
    return {
      scanned: true,
      projectPath: state.projectPath,
      total: matched.length,
      returned: returned.length,
      truncated: matched.length > returned.length,
      omittedFindings: Math.max(0, matched.length - returned.length),
      findings: returned,
    };
  }

  operation(method: string, requestPath: string): Record<string, unknown> {
    const state = this.requireScan();
    const normalized = method.trim().toUpperCase();
    if (!isHttpMethod(normalized)) {
      throw new ToolInputError(`method must be one of ${HTTP_METHODS.join(', ')}.`);
    }
    if (requestPath.trim().length === 0) {
      throw new ToolInputError('path must be a non-empty OpenAPI or concrete path.');
    }
    const matches = state.contract.operations.filter(
      (operation) => operation.method === normalized && pathsMatch(operation.path, requestPath),
    );
    if (matches.length === 0) {
      return {
        scanned: true,
        found: false,
        method: normalized,
        path: requestPath,
        message: `No ${normalized} operation matches ${requestPath}.`,
      };
    }
    const ranked = [...matches].sort(
      (left, right) =>
        pathSpecificity(right.path, requestPath) - pathSpecificity(left.path, requestPath),
    );
    const best = ranked[0];
    const next = ranked[1];
    if (
      best &&
      next &&
      pathSpecificity(best.path, requestPath) === pathSpecificity(next.path, requestPath) &&
      best.path !== next.path
    ) {
      return {
        scanned: true,
        found: false,
        ambiguous: true,
        method: normalized,
        path: requestPath,
        candidates: ranked.map((operation) => operation.path),
        message:
          'More than one operation matches with the same specificity. Pass the OpenAPI path.',
      };
    }
    if (!best) {
      return {
        scanned: true,
        found: false,
        method: normalized,
        path: requestPath,
        message: `No ${normalized} operation matches ${requestPath}.`,
      };
    }
    return {
      scanned: true,
      found: true,
      operation: publicOperation(best),
    };
  }

  /**
   * Assembles a task context from the cached project graph.
   * A cache hit does not analyze the frontend again.
   */
  taskContext(
    projectPath: string,
    configPath: string | undefined,
    request: TaskContextRequest,
    maxOutputChars: number,
  ): TaskContextEnvelope {
    const loaded = this.loadGraph(projectPath, configPath);
    const operations = loaded.contract.operations.map(taskOperation);
    const timing = {
      cached: loaded.cached,
      analysisDurationMs: loaded.snapshot.analysisDurationMs,
    };
    let envelope: TaskContextEnvelope;
    try {
      const started = Date.now();
      assembleTaskContext(loaded.snapshot, request, {
        operations,
        maxSerializedChars: maxOutputChars,
        maxUtf8Bytes: maxOutputChars,
        timing: { ...timing, assemblyDurationMs: 0 },
      });
      const assemblyDurationMs = Date.now() - started;
      envelope = assembleTaskContext(loaded.snapshot, request, {
        operations,
        maxSerializedChars: maxOutputChars,
        maxUtf8Bytes: maxOutputChars,
        timing: { ...timing, assemblyDurationMs },
      });
    } catch (error) {
      if (error instanceof TaskContextError) throw new ToolInputError(error.message);
      throw error;
    }
    const text = JSON.stringify(envelope);
    const bytes = Buffer.byteLength(text, 'utf8');
    if (text.length > maxOutputChars || bytes > maxOutputChars) {
      throw new ToolInputError(
        `Task context exceeds the ${maxOutputChars} byte output limit (${text.length} characters, ${bytes} UTF-8 bytes). Lower characterBudget or maxDepth.`,
      );
    }
    return envelope;
  }

  /**
   * Builds or reuses the dependency graph for a project.
   *
   * The cache key is the resolved project and config. It is reused only when
   * `projectGraphFingerprint` still matches the config, OpenAPI file, tsconfig,
   * and scanned frontend sources. A failed build leaves the previous cache in
   * place. This cache is independent of the scan used by the other tools.
   */
  graph(
    projectPath: string,
    configPath: string | undefined,
    query: GraphQuery,
    maxOutputChars: number,
  ): GraphPage {
    const loaded = this.loadGraph(projectPath, configPath);
    const page = pageGraph(loaded.snapshot, query, loaded.cached);
    if (JSON.stringify(page).length > maxOutputChars) {
      throw new ToolInputError(
        `Graph page exceeds the ${maxOutputChars} character output limit. Lower nodeLimit, edgeLimit, diagnosticLimit, or omissionLimit.`,
      );
    }
    return page;
  }

  /**
   * Impact uses the same project graph and cache as `graph`.
   * The walk is static reachability. It does not execute the project.
   */
  impact(
    projectPath: string,
    configPath: string | undefined,
    query: ImpactQuery,
    maxOutputChars: number,
  ): ImpactPage {
    const loaded = this.loadGraph(projectPath, configPath);
    const started = Date.now();
    const impact = analyzeChangeImpact(loaded.snapshot, query);
    const page = presentImpact(impact, {
      cached: loaded.cached,
      analysisDurationMs: loaded.snapshot.analysisDurationMs,
      queryDurationMs: Date.now() - started,
    });
    if (JSON.stringify(page).length > maxOutputChars) {
      throw new ToolInputError(
        `Impact page exceeds the ${maxOutputChars} character output limit. Lower limit or maxDepth.`,
      );
    }
    return page;
  }

  summary(): Record<string, unknown> {
    const state = this.requireScan();
    const summary = state.report.summary;
    return {
      scanned: true,
      projectPath: state.projectPath,
      configPath: state.configPath,
      schemaVersion: state.report.schemaVersion,
      durationMs: state.durationMs,
      callsDetected: summary.totalCalls,
      callsMatched: summary.matchedCalls,
      callsUnresolved: summary.unresolvedCalls,
      errors: summary.errors,
      warnings: summary.warnings,
      requestBodiesChecked: summary.requestBodiesChecked,
      requestBodiesPartial: summary.requestBodiesPartial,
      responseSchemasChecked: summary.responseSchemasChecked,
      responseSchemasPartial: summary.responseSchemasPartial,
    };
  }

  private loadGraph(
    projectPath: string,
    configPath: string | undefined,
  ): { snapshot: ProjectGraphSnapshot; contract: ApiContract; cached: boolean } {
    const projectRoot = resolveProjectPath(projectPath);
    const resolvedConfig = resolveConfigPath(projectRoot, configPath);
    const options = { projectRoot, config: loadConfig(resolvedConfig) };
    const fingerprint = projectGraphFingerprint(options, resolvedConfig);
    const cache = this.graphCache;
    const hit =
      cache !== null &&
      cache.projectPath === projectRoot &&
      cache.configPath === resolvedConfig &&
      cache.fingerprint === fingerprint;
    const snapshot = hit ? cache.snapshot : buildProjectDependencyGraph(options);
    const contract = hit
      ? cache.contract
      : parseOpenApi(
          fs.readFileSync(path.resolve(projectRoot, options.config.backend.openapi), 'utf8'),
        );
    if (!hit) {
      this.graphCache = {
        projectPath: projectRoot,
        configPath: resolvedConfig,
        fingerprint,
        snapshot,
        contract,
      };
    }
    return { snapshot, contract, cached: hit };
  }

  private requireScan(): ScanState {
    if (!this.state) {
      throw new ToolInputError('No scan has been performed. Call scan_project first.');
    }
    return this.state;
  }
}

export function toolFailure(error: unknown): string {
  if (error instanceof ToolInputError) return error.message;
  return formatError(error);
}

function scanPayload(state: ScanState): Record<string, unknown> {
  const summary = state.report.summary;
  return {
    ok: true,
    projectPath: state.projectPath,
    configPath: state.configPath,
    schemaVersion: state.report.schemaVersion,
    durationMs: state.durationMs,
    summary,
    coverage: {
      callsDetected: summary.totalCalls,
      callsFullyResolved: summary.fullyResolvedCalls,
      callsPartiallyResolved: summary.partiallyResolvedCalls,
      callsUnresolved: summary.unresolvedCalls,
      operationsMatched: summary.operationsMatched,
      requestBodiesChecked: summary.requestBodiesChecked,
      requestBodiesPartial: summary.requestBodiesPartial,
      responseSchemasChecked: summary.responseSchemasChecked,
      responseSchemasPartial: summary.responseSchemasPartial,
      unsupportedPatterns: summary.unsupportedPatterns,
    },
    findings: state.report.findings.map(publicFinding),
    truncated: false,
  };
}

function publicFinding(finding: Finding): Record<string, unknown> {
  return {
    ruleId: finding.ruleId,
    severity: finding.severity,
    description: finding.description,
    file: finding.file,
    line: finding.line,
    column: finding.column,
    expected: finding.expected,
    observed: finding.observed,
    confidence: finding.confidence,
    evidence: finding.evidence,
    suggestion: finding.suggestion,
  };
}

function taskOperation(operation: ContractOperation) {
  return {
    method: operation.method,
    path: operation.path,
    operationId: operation.operationId,
    parameters: operation.parameters.map((parameter) => ({
      name: parameter.name,
      in: parameter.in,
      required: parameter.required,
      schemaKind: parameter.schema.kind,
    })),
    requestBodyRequired: operation.requestBody?.required ?? null,
    responseStatuses: operation.responses.map((response) => response.status),
  };
}

function publicOperation(operation: ContractOperation): Record<string, unknown> {
  return redactUnknown({
    method: operation.method,
    path: operation.path,
    operationId: operation.operationId,
    parameters: operation.parameters,
    requestSchema: operation.requestBody,
    responseSchema: operation.responses,
  }) as Record<string, unknown>;
}

function redactUnknown(value: unknown): unknown {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactUnknown(item));
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === 'security' || key === 'authorization' || key === 'token') continue;
      output[key] = redactUnknown(child);
    }
    return output;
  }
  return value;
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_FINDING_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ToolInputError('limit must be an integer from 1 to 100.');
  }
  if (limit > MAX_FINDING_LIMIT) {
    throw new ToolInputError('limit must be an integer from 1 to 100.');
  }
  return limit;
}

function isHttpMethod(value: string): value is HttpMethod {
  return (HTTP_METHODS as readonly string[]).includes(value);
}
