import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAllowlistedProcess, redactSensitiveText } from './process-adapter.js';
import { ingestTrx, ingestVitestJson } from './results-ingest.js';
import type { ExecutionResourceLimits, StructuredRunnerReport } from './types.js';
import { getRunnerCapability } from './capability-matrix.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveVitestCli(): string {
  const candidate = path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs');
  if (fs.existsSync(candidate)) return candidate;
  const bin = path.join(repoRoot, 'node_modules', 'vitest', 'dist', 'cli.js');
  if (fs.existsSync(bin)) return bin;
  throw new Error('Vitest CLI not found in monorepo node_modules — BLOCKED_DEPENDENCY');
}

export async function runVitestTrustedFixture(input: {
  readonly workspaceRoot: string;
  readonly testFiles: readonly string[];
  readonly limits: ExecutionResourceLimits;
  readonly reportFileName?: string;
}): Promise<{
  readonly report: StructuredRunnerReport;
  readonly processExitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated: boolean;
  readonly redactedStdout: string;
  readonly redactedStderr: string;
  readonly durationMs: number;
}> {
  const capability = getRunnerCapability('vitest');
  if (capability.executionSupport === 'unsupported') {
    throw new Error('Vitest execution unsupported');
  }
  const vitestCli = resolveVitestCli();
  const reportRel = input.reportFileName ?? 'vitest-report.json';
  const reportAbs = path.join(input.workspaceRoot, reportRel);
  // Minimal config without importing 'vitest/config' (unavailable inside disposable workspaces).
  const configRel = 'fssync-vitest.config.mjs';
  fs.writeFileSync(
    path.join(input.workspaceRoot, configRel),
    `export default { test: { environment: 'node', include: ['tests/**/*.test.ts'] } };\n`,
    'utf8',
  );
  const argv = [
    vitestCli,
    'run',
    '--config',
    configRel,
    '--reporter=json',
    `--outputFile=${reportRel}`,
    ...input.testFiles,
  ];
  const result = await runAllowlistedProcess({
    kind: 'node',
    argv,
    cwd: input.workspaceRoot,
    timeoutMs: input.limits.maxRunnerSeconds * 1000,
    maxOutputBytes: input.limits.maxOutputBytes,
    envExtra: {
      NODE_PATH: path.join(repoRoot, 'node_modules'),
      VITEST_SEGFAULT_RETRY: '0',
    },
  });

  let report: StructuredRunnerReport;
  if (fs.existsSync(reportAbs)) {
    report = ingestVitestJson(fs.readFileSync(reportAbs, 'utf8'));
  } else {
    report = {
      framework: 'vitest',
      format: 'none',
      parseStatus: 'missing',
      tests: [],
      passed: 0,
      failed: 0,
      skipped: 0,
      totalReported: 0,
    };
  }

  return {
    report,
    processExitCode: result.exitCode,
    timedOut: result.timedOut,
    truncated: result.truncated,
    redactedStdout: redactSensitiveText(result.stdout),
    redactedStderr: redactSensitiveText(result.stderr),
    durationMs: result.durationMs,
  };
}

export async function runXunitTrustedFixture(input: {
  readonly workspaceRoot: string;
  readonly projectRelativeCsproj: string;
  readonly limits: ExecutionResourceLimits;
}): Promise<{
  readonly report: StructuredRunnerReport;
  readonly blockedDependency: boolean;
  readonly processExitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated: boolean;
  readonly redactedStdout: string;
  readonly redactedStderr: string;
  readonly durationMs: number;
}> {
  const capability = getRunnerCapability('xunit');
  if (capability.executionSupport === 'unsupported') {
    throw new Error('xUnit execution unsupported');
  }

  // Detect whether packages are restored (no network restore allowed)
  const objDir = path.join(input.workspaceRoot, path.dirname(input.projectRelativeCsproj), 'obj');
  const restored = fs.existsSync(objDir);
  if (!restored) {
    // Try build without restore — will fail closed as blocked dependency if packages missing
  }

  const trxRel = 'TestResults/results.trx';
  const argv = [
    'test',
    input.projectRelativeCsproj,
    '--nologo',
    '--verbosity',
    'quiet',
    '--logger',
    `trx;LogFileName=results.trx`,
    '--results-directory',
    'TestResults',
    '--no-restore',
  ];

  try {
    const result = await runAllowlistedProcess({
      kind: 'dotnet',
      argv,
      cwd: input.workspaceRoot,
      timeoutMs: input.limits.maxRunnerSeconds * 1000,
      maxOutputBytes: input.limits.maxOutputBytes,
    });

    const trxPath = path.join(input.workspaceRoot, trxRel);
    let report: StructuredRunnerReport;
    if (fs.existsSync(trxPath)) {
      report = ingestTrx(fs.readFileSync(trxPath, 'utf8'));
    } else {
      const blocked =
        /NU110[0-9]|restore|Could not find|Unable to find/i.test(result.stderr + result.stdout) ||
        result.exitCode !== 0;
      if (blocked && !fs.existsSync(trxPath)) {
        return {
          report: {
            framework: 'xunit',
            format: 'none',
            parseStatus: 'missing',
            tests: [],
            passed: 0,
            failed: 0,
            skipped: 0,
            totalReported: 0,
          },
          blockedDependency: true,
          processExitCode: result.exitCode,
          timedOut: result.timedOut,
          truncated: result.truncated,
          redactedStdout: redactSensitiveText(result.stdout),
          redactedStderr: redactSensitiveText(result.stderr),
          durationMs: result.durationMs,
        };
      }
      report = {
        framework: 'xunit',
        format: 'none',
        parseStatus: 'missing',
        tests: [],
        passed: 0,
        failed: 0,
        skipped: 0,
        totalReported: 0,
      };
    }

    return {
      report,
      blockedDependency: false,
      processExitCode: result.exitCode,
      timedOut: result.timedOut,
      truncated: result.truncated,
      redactedStdout: redactSensitiveText(result.stdout),
      redactedStderr: redactSensitiveText(result.stderr),
      durationMs: result.durationMs,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('dotnet not available')) {
      return {
        report: {
          framework: 'xunit',
          format: 'none',
          parseStatus: 'missing',
          tests: [],
          passed: 0,
          failed: 0,
          skipped: 0,
          totalReported: 0,
        },
        blockedDependency: true,
        processExitCode: null,
        timedOut: false,
        truncated: false,
        redactedStdout: '',
        redactedStderr: message,
        durationMs: 0,
      };
    }
    throw error;
  }
}

export async function runDockerIsolationProbe(input: {
  readonly image: string;
  readonly argv: readonly string[];
  readonly limits: ExecutionResourceLimits;
  readonly mounts?: readonly { readonly host: string; readonly container: string; readonly readOnly?: boolean }[];
  readonly workdir?: string;
}): Promise<{
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly durationMs: number;
}> {
  const dockerArgv = [
    'run',
    '--rm',
    '--network=none',
    '--memory=256m',
    '--pids-limit=64',
    '--security-opt=no-new-privileges',
  ];
  for (const mount of input.mounts ?? []) {
    // Never mount docker.sock
    if (mount.host.includes('docker.sock')) {
      throw new Error('Refusing to mount docker.sock into execution environment');
    }
    dockerArgv.push('-v', `${mount.host}:${mount.container}${mount.readOnly ? ':ro' : ''}`);
  }
  if (input.workdir) {
    dockerArgv.push('-w', input.workdir);
  }
  dockerArgv.push(input.image, ...input.argv);

  const result = await runAllowlistedProcess({
    kind: 'docker',
    argv: dockerArgv,
    cwd: process.cwd(),
    timeoutMs: Math.min(input.limits.maxRunnerSeconds * 1000, 60_000),
    maxOutputBytes: input.limits.maxOutputBytes,
  });

  return {
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    stdout: redactSensitiveText(result.stdout),
    stderr: redactSensitiveText(result.stderr),
    truncated: result.truncated,
    durationMs: result.durationMs,
  };
}
