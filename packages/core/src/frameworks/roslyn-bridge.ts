import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROSLYN_PROTOCOL_VERSION,
  roslynAnalyzerResponseSchema,
  type RoslynAnalyzerRequest,
  type RoslynAnalyzerResponse,
} from './roslyn-protocol.js';

export type CsharpAnalyzerMode = 'auto' | 'roslyn' | 'static-subset';

export interface DotnetInstallation {
  readonly available: boolean;
  readonly version?: string;
  readonly sdkPath?: string;
  readonly compatible: boolean;
  readonly detail: string;
}

export interface RoslynBridgeResult {
  readonly status: 'ok' | 'unavailable' | 'failed' | 'malformed' | 'timeout';
  readonly response?: RoslynAnalyzerResponse;
  readonly analyzerPath?: string;
  readonly detail: string;
  readonly durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * Detect a local .NET SDK without modifying machine configuration.
 * Compatible means major version >= 8.
 */
export function detectDotnetInstallation(): DotnetInstallation {
  try {
    const probed = spawnSync('dotnet', ['--version'], {
      encoding: 'utf8',
      timeout: 5_000,
      env: process.env,
    });
    if (probed.error || probed.status !== 0) {
      return {
        available: false,
        compatible: false,
        detail: probed.error?.message ?? `dotnet --version exited ${probed.status}`,
      };
    }
    const version = (probed.stdout || '').trim();
    const major = Number.parseInt(version.split('.')[0] ?? '', 10);
    const compatible = Number.isFinite(major) && major >= 8;
    return {
      available: true,
      version,
      compatible,
      detail: compatible
        ? `dotnet SDK ${version} detected`
        : `dotnet SDK ${version} found but requires >= 8.0`,
    };
  } catch (error) {
    return {
      available: false,
      compatible: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Resolve the built Fssync.CSharpAnalyzer DLL. Never downloads or installs SDKs.
 */
export function resolveRoslynAnalyzerPath(options?: {
  readonly explicitPath?: string;
  readonly repoRootHint?: string;
}): string | undefined {
  if (options?.explicitPath && fs.existsSync(options.explicitPath)) {
    return path.resolve(options.explicitPath);
  }

  const envPath = process.env.FSSYNC_CSHARP_ANALYZER;
  if (envPath && fs.existsSync(envPath)) {
    return path.resolve(envPath);
  }

  const candidates: string[] = [];
  if (options?.repoRootHint) {
    candidates.push(
      path.join(
        options.repoRootHint,
        'tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll',
      ),
      path.join(
        options.repoRootHint,
        'tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Debug/net8.0/Fssync.CSharpAnalyzer.dll',
      ),
    );
  }

  // Walk up from this package to find the monorepo tools/ folder.
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    candidates.push(
      path.join(
        cursor,
        'tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll',
      ),
      path.join(
        cursor,
        'tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Debug/net8.0/Fssync.CSharpAnalyzer.dll',
      ),
    );
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function createRoslynRequest(
  partial: Omit<RoslynAnalyzerRequest, 'protocolVersion'> & {
    protocolVersion?: typeof ROSLYN_PROTOCOL_VERSION;
  },
): RoslynAnalyzerRequest {
  return {
    protocolVersion: ROSLYN_PROTOCOL_VERSION,
    ...partial,
  };
}

/**
 * Invoke the optional out-of-process Roslyn analyzer over stdin/stdout JSON.
 * Synchronous to match `buildProjectDependencyGraph`. Never executes target application code.
 */
export function invokeRoslynAnalyzer(
  request: RoslynAnalyzerRequest,
  options?: {
    readonly analyzerPath?: string;
    readonly repoRootHint?: string;
    readonly timeoutMs?: number;
  },
): RoslynBridgeResult {
  const started = Date.now();
  const dotnet = detectDotnetInstallation();
  if (!dotnet.available || !dotnet.compatible) {
    return {
      status: 'unavailable',
      detail: `Compatible .NET SDK not available (${dotnet.detail}).`,
      durationMs: Date.now() - started,
    };
  }

  const analyzerPath =
    options?.analyzerPath ??
    resolveRoslynAnalyzerPath({ repoRootHint: options?.repoRootHint });
  if (!analyzerPath) {
    return {
      status: 'unavailable',
      detail:
        'Roslyn analyzer binary not found. Build tools/csharp-analyzer or set FSSYNC_CSHARP_ANALYZER.',
      durationMs: Date.now() - started,
    };
  }

  const timeoutMs = options?.timeoutMs ?? request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const payload = JSON.stringify(request);

  const probed = spawnSync('dotnet', [analyzerPath], {
    input: payload,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    env: process.env,
  });

  if (probed.error) {
    const message = probed.error.message;
    return {
      status: message.includes('ETIMEDOUT') || message.includes('TIMEOUT') ? 'timeout' : 'failed',
      analyzerPath,
      detail: message,
      durationMs: Date.now() - started,
    };
  }

  if (probed.signal === 'SIGTERM' || probed.signal === 'SIGKILL') {
    return {
      status: 'timeout',
      analyzerPath,
      detail: `TIMEOUT: Roslyn analyzer exceeded ${timeoutMs}ms`,
      durationMs: Date.now() - started,
    };
  }

  const raw = (probed.stdout || '').trim();
  if (!raw) {
    return {
      status: 'failed',
      analyzerPath,
      detail: `Analyzer exited ${probed.status}: ${(probed.stderr || '').trim() || 'no output'}`,
      durationMs: Date.now() - started,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      status: 'malformed',
      analyzerPath,
      detail: `Analyzer returned non-JSON output: ${error instanceof Error ? error.message : String(error)}`,
      durationMs: Date.now() - started,
    };
  }

  const validated = roslynAnalyzerResponseSchema.safeParse(parsed);
  if (!validated.success) {
    return {
      status: 'malformed',
      analyzerPath,
      detail: `Analyzer response failed schema validation: ${validated.error.message}`,
      durationMs: Date.now() - started,
    };
  }

  if (validated.data.protocolVersion !== ROSLYN_PROTOCOL_VERSION) {
    return {
      status: 'malformed',
      analyzerPath,
      response: validated.data,
      detail: `Protocol version mismatch: expected ${ROSLYN_PROTOCOL_VERSION}, got ${validated.data.protocolVersion}`,
      durationMs: Date.now() - started,
    };
  }

  if (!validated.data.ok) {
    return {
      status: 'failed',
      analyzerPath,
      response: validated.data,
      detail: validated.data.error?.message ?? 'Analyzer returned ok=false',
      durationMs: Date.now() - started,
    };
  }

  if (validated.data.analyzerMode !== 'roslyn-semantic') {
    return {
      status: 'failed',
      analyzerPath,
      response: validated.data,
      detail: `Refusing non-semantic analyzerMode '${validated.data.analyzerMode}' (no silent downgrade).`,
      durationMs: Date.now() - started,
    };
  }

  return {
    status: 'ok',
    analyzerPath,
    response: validated.data,
    detail: `Roslyn analysis completed in ${validated.data.analysisDurationMs ?? Date.now() - started}ms`,
    durationMs: Date.now() - started,
  };
}
