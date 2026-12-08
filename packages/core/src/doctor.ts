import fs from 'node:fs';
import path from 'node:path';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeNestJsBackend, listFrontendFiles } from '@fssync/react-analyzer';
import { loadConfig, type FssyncConfig } from './config.js';
import { discoverProject } from './discovery.js';
import { analyzeAspNetCore, FRAMEWORK_CAPABILITIES } from './frameworks/index.js';
import { detectConfiguredBackendFramework } from './project-graph.js';

export type DoctorSeverity = 'info' | 'warning' | 'error';
export type DoctorStatus = 'ok' | 'warn' | 'error';

export interface DoctorCheck {
  readonly id: string;
  readonly component: string;
  readonly status: DoctorStatus;
  readonly severity: DoctorSeverity;
  readonly path?: string;
  readonly problem: string;
  readonly resolution: string;
  readonly canContinue: boolean;
  readonly debug?: string;
}

export interface DoctorFrameworkSummary {
  readonly detectedFrontend: readonly string[];
  readonly detectedBackend: readonly string[];
  readonly availableAdapters: readonly string[];
  readonly configuredBackendAdapter: 'nestjs' | 'aspnet-core' | 'none';
  readonly unsupportedSignals: readonly string[];
}

export interface DoctorReport {
  readonly projectRoot: string;
  readonly configPath: string;
  readonly nodeVersion: string;
  readonly ok: boolean;
  readonly canScan: boolean;
  readonly summary: {
    readonly ok: number;
    readonly warn: number;
    readonly error: number;
  };
  readonly frameworks?: DoctorFrameworkSummary;
  readonly checks: readonly DoctorCheck[];
}

export interface RunDoctorOptions {
  readonly projectRoot: string;
  readonly configPath?: string;
  /** Optional override for locating the MCP server entrypoint (used by CLI/packaging). */
  readonly mcpEntryPath?: string;
  readonly debug?: boolean;
}

const MIN_NODE_MAJOR = 22;

function parseNodeMajor(version: string): number {
  const m = /^v?(\d+)/.exec(version);
  return m?.[1] ? Number.parseInt(m[1], 10) : 0;
}

function checkReadable(targetPath: string): { ok: boolean; error?: string } {
  try {
    fs.accessSync(targetPath, fs.constants.R_OK);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function isPathInside(root: string, candidate: string): boolean {
  try {
    const realRoot = fs.realpathSync(root);
    const realCand = fs.realpathSync(candidate);
    const rel = path.relative(realRoot, realCand);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

export function runDoctor(options: RunDoctorOptions): DoctorReport {
  const projectRoot = path.resolve(options.projectRoot);
  const configPath = path.resolve(projectRoot, options.configPath ?? 'fssync.config.json');
  const checks: DoctorCheck[] = [];
  const debug = options.debug === true;

  // 1. Node.js version
  const nodeMajor = parseNodeMajor(process.version);
  if (nodeMajor >= MIN_NODE_MAJOR) {
    checks.push({
      id: 'node-version',
      component: 'runtime',
      status: 'ok',
      severity: 'info',
      problem: `Node.js ${process.version} meets requirement (>=${MIN_NODE_MAJOR}).`,
      resolution: 'No action required.',
      canContinue: true,
    });
  } else {
    checks.push({
      id: 'node-version',
      component: 'runtime',
      status: 'error',
      severity: 'error',
      problem: `Node.js ${process.version} is below the minimum supported version (>=${MIN_NODE_MAJOR}).`,
      resolution: `Install Node.js ${MIN_NODE_MAJOR} or newer and re-run doctor.`,
      canContinue: false,
    });
  }

  // 2. Project root permissions
  if (!fs.existsSync(projectRoot) || !fs.statSync(projectRoot).isDirectory()) {
    checks.push({
      id: 'project-root',
      component: 'filesystem',
      status: 'error',
      severity: 'error',
      path: projectRoot,
      problem: `Project root does not exist or is not a directory.`,
      resolution: 'Pass an existing project directory with --project <dir>.',
      canContinue: false,
    });
    return finalizeReport(projectRoot, configPath, checks);
  }
  const rootRead = checkReadable(projectRoot);
  if (!rootRead.ok) {
    checks.push({
      id: 'project-root-permissions',
      component: 'filesystem',
      status: 'error',
      severity: 'error',
      path: projectRoot,
      problem: 'Project root is not readable.',
      resolution: 'Check filesystem read permissions on the project directory.',
      canContinue: false,
      ...(debug && rootRead.error ? { debug: rootRead.error } : {}),
    });
    return finalizeReport(projectRoot, configPath, checks);
  }
  checks.push({
    id: 'project-root',
    component: 'filesystem',
    status: 'ok',
    severity: 'info',
    path: projectRoot,
    problem: 'Project root exists and is readable.',
    resolution: 'No action required.',
    canContinue: true,
  });

  // 3. Configuration file presence & Zod validation
  let config: FssyncConfig | undefined;
  if (!fs.existsSync(configPath)) {
    const disc = discoverProject(projectRoot);
    checks.push({
      id: 'config-missing',
      component: 'config',
      status: 'error',
      severity: 'error',
      path: configPath,
      problem: 'Configuration file fssync.config.json was not found.',
      resolution:
        disc.status === 'confirmed'
          ? 'Run `fssync init --dry-run` to preview detected settings, then `fssync init` to write fssync.config.json.'
          : `Create fssync.config.json manually or run \`fssync init --dry-run\` to inspect candidates (${disc.status}).`,
      canContinue: false,
    });
  } else {
    try {
      config = loadConfig(configPath);
      checks.push({
        id: 'config-valid',
        component: 'config',
        status: 'ok',
        severity: 'info',
        path: configPath,
        problem: 'Configuration JSON is valid against the FullStack Sync AI schema.',
        resolution: 'No action required.',
        canContinue: true,
      });
    } catch (error) {
      checks.push({
        id: 'config-invalid',
        component: 'config',
        status: 'error',
        severity: 'error',
        path: configPath,
        problem: error instanceof Error ? error.message : 'Invalid fssync.config.json.',
        resolution: 'Fix the reported schema fields in fssync.config.json (see schemas/fssync.config.schema.json).',
        canContinue: false,
        ...(debug && error instanceof Error && error.stack ? { debug: error.stack } : {}),
      });
    }
  }

  // 4. Experimental config validity check
  if (config?.mcp) {
    const isExp =
      config.mcp.mode !== 'production' || config.mcp.experimentalTools === true;
    checks.push({
      id: 'experimental-config',
      component: 'mcp-config',
      status: isExp ? 'warn' : 'ok',
      severity: isExp ? 'warning' : 'info',
      path: configPath,
      problem: isExp
        ? `Experimental MCP option configured (mode=${config.mcp.mode}, experimentalTools=${config.mcp.experimentalTools}).`
        : 'MCP configuration uses stable production defaults.',
      resolution: isExp
        ? 'Experimental modes are opt-in and not promoted to default; keep mode="production" if you want stable defaults.'
        : 'No action required.',
      canContinue: true,
    });
  } else {
    checks.push({
      id: 'experimental-config',
      component: 'mcp-config',
      status: 'ok',
      severity: 'info',
      problem: 'Using stable production MCP defaults (no experimental overrides).',
      resolution: 'No action required.',
      canContinue: true,
    });
  }

  // 5. Frontend root, tsconfig, and analyzable TypeScript/React files
  if (config) {
    const frontendRoot = path.resolve(projectRoot, config.frontend.root);
    if (!fs.existsSync(frontendRoot) || !fs.statSync(frontendRoot).isDirectory()) {
      checks.push({
        id: 'frontend-root',
        component: 'frontend',
        status: 'error',
        severity: 'error',
        path: frontendRoot,
        problem: `Configured frontend.root ("${config.frontend.root}") does not exist.`,
        resolution: 'Update frontend.root in fssync.config.json to point to your React/TypeScript directory.',
        canContinue: false,
      });
    } else if (!isPathInside(projectRoot, frontendRoot)) {
      checks.push({
        id: 'frontend-root-boundary',
        component: 'frontend',
        status: 'error',
        severity: 'error',
        path: frontendRoot,
        problem: 'Configured frontend.root resolves outside the project root.',
        resolution: 'Keep frontend.root inside the project directory without symlinks escaping the repository.',
        canContinue: false,
      });
    } else {
      try {
        const files = listFrontendFiles(
          frontendRoot,
          config.frontend.include,
          config.frontend.exclude,
        );
        if (files.length === 0) {
          checks.push({
            id: 'frontend-files',
            component: 'frontend',
            status: 'warn',
            severity: 'warning',
            path: frontendRoot,
            problem: 'Frontend root exists but contains 0 analyzable .ts/.tsx source files.',
            resolution: 'Verify frontend.root and include/exclude patterns in fssync.config.json.',
            canContinue: true,
          });
        } else {
          checks.push({
            id: 'frontend-files',
            component: 'frontend',
            status: 'ok',
            severity: 'info',
            path: frontendRoot,
            problem: `Found ${files.length} analyzable TypeScript/React source file(s).`,
            resolution: 'No action required.',
            canContinue: true,
          });
        }
      } catch (error) {
        checks.push({
          id: 'frontend-files',
          component: 'frontend',
          status: 'error',
          severity: 'error',
          path: frontendRoot,
          problem: `Unable to enumerate frontend source files: ${error instanceof Error ? error.message : String(error)}`,
          resolution: 'Check directory permissions and exclude/include patterns in fssync.config.json.',
          canContinue: false,
        });
      }

      if (config.frontend.tsconfig) {
        const tsconfigPath = path.resolve(projectRoot, config.frontend.tsconfig);
        if (!fs.existsSync(tsconfigPath)) {
          checks.push({
            id: 'frontend-tsconfig',
            component: 'frontend',
            status: 'error',
            severity: 'error',
            path: tsconfigPath,
            problem: `Configured frontend.tsconfig ("${config.frontend.tsconfig}") was not found.`,
            resolution: 'Update frontend.tsconfig or omit it if no tsconfig.json is present.',
            canContinue: false,
          });
        } else {
          checks.push({
            id: 'frontend-tsconfig',
            component: 'frontend',
            status: 'ok',
            severity: 'info',
            path: tsconfigPath,
            problem: 'Configured tsconfig.json exists and is readable (compiler plugins are safely skipped during scan).',
            resolution: 'No action required.',
            canContinue: true,
          });
        }
      }
    }

    // 6. OpenAPI availability & parsing
    const openapiPath = path.resolve(projectRoot, config.backend.openapi);
    if (!fs.existsSync(openapiPath) || !fs.statSync(openapiPath).isFile()) {
      checks.push({
        id: 'openapi-file',
        component: 'openapi',
        status: 'error',
        severity: 'error',
        path: openapiPath,
        problem: `Configured backend.openapi ("${config.backend.openapi}") was not found.`,
        resolution: 'Export or generate your OpenAPI 3.x JSON contract and verify backend.openapi in fssync.config.json.',
        canContinue: false,
      });
    } else {
      const oaRead = checkReadable(openapiPath);
      if (!oaRead.ok) {
        checks.push({
          id: 'openapi-file',
          component: 'openapi',
          status: 'error',
          severity: 'error',
          path: openapiPath,
          problem: 'OpenAPI file is not readable.',
          resolution: 'Fix file permissions on the configured OpenAPI JSON document.',
          canContinue: false,
        });
      } else {
        try {
          const contract = parseOpenApi(fs.readFileSync(openapiPath, 'utf8'));
          checks.push({
            id: 'openapi-parse',
            component: 'openapi',
            status: 'ok',
            severity: 'info',
            path: openapiPath,
            problem: `Parsed OpenAPI contract with ${contract.operations.length} operation(s) and ${Object.keys(contract.schemas).length} schema(s).`,
            resolution: 'No action required.',
            canContinue: true,
          });
        } catch (error) {
          checks.push({
            id: 'openapi-parse',
            component: 'openapi',
            status: 'error',
            severity: 'error',
            path: openapiPath,
            problem: `Failed to parse OpenAPI JSON: ${error instanceof Error ? error.message : String(error)}`,
            resolution: 'Provide a valid OpenAPI 3.x JSON file using local #/ refs only (no remote $ref URLs).',
            canContinue: false,
            ...(debug && error instanceof Error && error.stack ? { debug: error.stack } : {}),
          });
        }
      }
    }
  }

  // 6b. Optional backend source adapter check (NestJS or ASP.NET Core static subset)
  const discovery = discoverProject(projectRoot);
  const configuredBackendAdapter = config
    ? detectConfiguredBackendFramework(projectRoot, config.backend.root, config.backend.framework)
    : 'none';

  if (config?.backend.root) {
    const backendRoot = path.resolve(projectRoot, config.backend.root);
    if (!fs.existsSync(backendRoot) || !fs.statSync(backendRoot).isDirectory()) {
      checks.push({
        id: 'backend-root',
        component: 'backend',
        status: 'error',
        severity: 'error',
        path: backendRoot,
        problem: `Configured backend.root ("${config.backend.root}") does not exist.`,
        resolution: 'Update backend.root in fssync.config.json or remove it to run OpenAPI-only mode.',
        canContinue: false,
      });
    } else if (!isPathInside(projectRoot, backendRoot)) {
      checks.push({
        id: 'backend-root-boundary',
        component: 'backend',
        status: 'error',
        severity: 'error',
        path: backendRoot,
        problem: 'Configured backend.root resolves outside the project root.',
        resolution: 'Keep backend.root inside the project directory without escaping symlinks.',
        canContinue: false,
      });
    } else if (configuredBackendAdapter === 'nestjs') {
      try {
        const nest = analyzeNestJsBackend({ projectRoot, backendRoot });
        const unresolvedCount = nest.diagnostics.filter((d) => d.provenance === 'unresolved').length;
        checks.push({
          id: 'backend-adapter',
          component: 'backend',
          status: unresolvedCount > 0 ? 'warn' : 'ok',
          severity: unresolvedCount > 0 ? 'warning' : 'info',
          path: backendRoot,
          problem: `NestJS static adapter ready: ${nest.controllers.length} controller(s), ${nest.endpoints.length} endpoint(s), ${nest.services.length} service(s), ${nest.dtos.length} DTO(s)${unresolvedCount > 0 ? `, ${unresolvedCount} unresolved dynamic pattern(s)` : ''}.`,
          resolution:
            unresolvedCount > 0
              ? 'Review unresolved dynamic NestJS decorators/DTOs reported by framework diagnostics.'
              : 'No action required.',
          canContinue: true,
        });
      } catch (error) {
        checks.push({
          id: 'backend-adapter',
          component: 'backend',
          status: 'warn',
          severity: 'warning',
          path: backendRoot,
          problem: `NestJS static adapter reported an error: ${error instanceof Error ? error.message : String(error)}`,
          resolution: 'Verify backend.tsconfig and TypeScript sources under backend.root.',
          canContinue: true,
        });
      }
    } else if (configuredBackendAdapter === 'aspnet-core') {
      const aspnet = analyzeAspNetCore({
        projectRoot,
        backendRoot,
        csharpAnalyzer: config.backend.csharpAnalyzer ?? 'auto',
      });
      const modeLabel =
        aspnet.analyzerMode === 'roslyn-semantic'
          ? 'Roslyn semantic analyzer'
          : aspnet.analyzerMode === 'static-subset-fallback'
            ? 'static-subset fallback (Roslyn unavailable)'
            : 'static-subset (explicit)';
      checks.push({
        id: 'backend-adapter',
        component: 'backend',
        status: aspnet.diagnostics.some((d) => d.severity === 'error')
          ? 'error'
          : aspnet.diagnostics.length > 0
            ? 'warn'
            : 'ok',
        severity: aspnet.diagnostics.some((d) => d.severity === 'error')
          ? 'error'
          : aspnet.diagnostics.length > 0
            ? 'warning'
            : 'info',
        path: backendRoot,
        problem: `ASP.NET Core ${modeLabel}: ${aspnet.routes.length} route(s), ${aspnet.diRegistrations.length} DI registration(s), ${aspnet.diagnostics.length} diagnostic(s).${aspnet.bridgeDetail ? ` ${aspnet.bridgeDetail}` : ''}`,
        resolution:
          'Prefer backend.csharpAnalyzer=auto|roslyn with .NET SDK >= 8 and a built tools/csharp-analyzer binary. Use static-subset only when Roslyn is intentionally unavailable. Keep backend.openapi up to date for contract checks.',
        canContinue: !aspnet.diagnostics.some((d) => d.severity === 'error'),
      });
    }
  }

  // 7. Framework detection & supported analyzer capabilities disclosure
  const detectedFrontend = discovery.detectedFrontendFrameworks ?? [];
  const detectedBackend = discovery.detectedBackendFrameworks ?? [];
  const unsupportedNames = discovery.unsupportedSignals.map((s) => `${s.framework} (${s.root})`);
  const availableAdapters = FRAMEWORK_CAPABILITIES.filter((c) => c.support !== 'unsupported').map(
    (c) => `${c.id}:${c.support}`,
  );
  checks.push({
    id: 'detected-frameworks',
    component: 'frameworks',
    status: unsupportedNames.length > 0 ? 'warn' : 'ok',
    severity: unsupportedNames.length > 0 ? 'warning' : 'info',
    problem: `Detected frontend=[${detectedFrontend.join(', ') || 'none'}], backend=[${detectedBackend.join(', ') || 'openapi-only'}], adapters=[${availableAdapters.join(', ')}]${unsupportedNames.length > 0 ? `, unsupported=[${unsupportedNames.join('; ')}]` : ''}.`,
    resolution:
      unsupportedNames.length > 0
        ? 'Unsupported frameworks are reported transparently and not guessed.'
        : 'No action required.',
    canContinue: true,
  });

  checks.push({
    id: 'analyzer-capabilities',
    component: 'analyzer',
    status: 'ok',
    severity: 'info',
    problem:
      'Supported stack: React/TypeScript (.ts/.tsx), TanStack Query cache analysis, NestJS static TypeScript backend, ASP.NET Core static subset (no .NET SDK required), and local OpenAPI 3.x JSON contracts.',
    resolution:
      'Dynamic runtime URLs, dynamic NestJS decorators, and complex C# inheritance/partial classes become explicit warnings rather than guesses.',
    canContinue: true,
  });

  // 8. MCP startup readiness
  if (options.mcpEntryPath) {
    if (fs.existsSync(options.mcpEntryPath) && checkReadable(options.mcpEntryPath).ok) {
      checks.push({
        id: 'mcp-readiness',
        component: 'mcp',
        status: 'ok',
        severity: 'info',
        path: options.mcpEntryPath,
        problem: 'Local MCP stdio server entrypoint is present and ready.',
        resolution: 'Start with `fssync mcp` or configure your MCP client to run the stdio entrypoint.',
        canContinue: true,
      });
    } else {
      checks.push({
        id: 'mcp-readiness',
        component: 'mcp',
        status: 'warn',
        severity: 'warning',
        path: options.mcpEntryPath,
        problem: 'Built MCP stdio server entrypoint was not found at expected path.',
        resolution: 'Run `pnpm build` in the repository or reinstall the developer-preview package before launching MCP.',
        canContinue: true,
      });
    }
  }

  return finalizeReport(projectRoot, configPath, checks, {
    detectedFrontend,
    detectedBackend,
    availableAdapters,
    configuredBackendAdapter,
    unsupportedSignals: unsupportedNames,
  });
}

function finalizeReport(
  projectRoot: string,
  configPath: string,
  checks: DoctorCheck[],
  frameworks?: DoctorFrameworkSummary,
): DoctorReport {
  const okCount = checks.filter((c) => c.status === 'ok').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const errorCount = checks.filter((c) => c.status === 'error').length;
  const canScan = checks.every((c) => c.canContinue);
  return {
    projectRoot,
    configPath,
    nodeVersion: process.version,
    ok: errorCount === 0,
    canScan,
    summary: { ok: okCount, warn: warnCount, error: errorCount },
    ...(frameworks ? { frameworks } : {}),
    checks,
  };
}
