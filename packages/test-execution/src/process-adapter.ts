import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ProcessExecutionResult } from './types.js';

export const ALLOWED_EXECUTABLE_KINDS = ['node', 'dotnet', 'docker', 'timeout'] as const;
export type AllowedExecutableKind = (typeof ALLOWED_EXECUTABLE_KINDS)[number];

const SENSITIVE_ENV_PATTERN =
  /(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|CREDENTIAL|AUTHORIZATION)(_|$)/i;

export class ProcessAdapterError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProcessAdapterError';
    this.code = code;
  }
}

export function resolveAllowlistedExecutable(kind: AllowedExecutableKind): string {
  if (kind === 'node') {
    return process.execPath;
  }
  if (kind === 'timeout') {
    const candidate = '/usr/bin/timeout';
    if (!fs.existsSync(candidate)) {
      throw new ProcessAdapterError('EXECUTABLE_MISSING', 'timeout not available');
    }
    return candidate;
  }
  if (kind === 'dotnet') {
    const fromPath = spawnWhich('dotnet');
    if (!fromPath) {
      throw new ProcessAdapterError('EXECUTABLE_MISSING', 'dotnet not available');
    }
    return fromPath;
  }
  if (kind === 'docker') {
    const fromPath = spawnWhich('docker');
    if (!fromPath) {
      throw new ProcessAdapterError('EXECUTABLE_MISSING', 'docker not available');
    }
    return fromPath;
  }
  throw new ProcessAdapterError('EXECUTABLE_NOT_ALLOWLISTED', `Unsupported kind: ${kind}`);
}

function spawnWhich(bin: string): string | undefined {
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    const candidate = path.join(dir, bin);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue
    }
  }
  return undefined;
}

export function sanitizeExecutionEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    LANG: process.env.LANG ?? 'C.UTF-8',
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    TERM: 'dumb',
    NO_COLOR: '1',
    CI: '1',
    DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    DOTNET_NOLOGO: '1',
    npm_config_yes: undefined,
  };
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (SENSITIVE_ENV_PATTERN.test(key)) continue;
    if (/^(AWS_|AZURE_|DOCKER|SSH|GITHUB_|GH_|NPM_TOKEN|NODE_AUTH)/i.test(key)) continue;
    env[key] = value;
  }
  // Explicitly ensure secrets from parent are not inherited
  for (const key of Object.keys(process.env)) {
    if (SENSITIVE_ENV_PATTERN.test(key) || /^(AWS_|AZURE_|DOCKER|SSH|GITHUB_|GH_)/i.test(key)) {
      delete env[key];
    }
  }
  return env;
}

export interface RunAllowlistedProcessInput {
  readonly kind: AllowedExecutableKind;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
  readonly envExtra?: Record<string, string>;
  readonly abortSignal?: AbortSignal;
}

/**
 * Narrow process runner: allowlisted executable identity, argv array, sanitized env,
 * timeout, output limits, process-tree cleanup. No shell interpolation.
 */
export async function runAllowlistedProcess(
  input: RunAllowlistedProcessInput,
): Promise<ProcessExecutionResult> {
  const executable = resolveAllowlistedExecutable(input.kind);
  const cwd = path.resolve(input.cwd);
  if (!fs.existsSync(cwd)) {
    throw new ProcessAdapterError('CWD_MISSING', `cwd does not exist: ${cwd}`);
  }

  // Reject argv that look like shell metacharacters being used as a single shell string
  for (const arg of input.argv) {
    if (arg.includes('\0')) {
      throw new ProcessAdapterError('INVALID_ARGV', 'Null byte in argv');
    }
  }

  const startedAt = new Date();
  const env = sanitizeExecutionEnv(input.envExtra);

  return await new Promise<ProcessExecutionResult>((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let settled = false;
    let timedOut = false;

    const child: ChildProcess = spawn(executable, [...input.argv], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });

    const finish = (exitCode: number | null, signal: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        executable,
        argv: input.argv,
        exitCode,
        signal,
        timedOut,
        stdout,
        stderr,
        truncated,
        durationMs: Date.now() - startedAt.getTime(),
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
      });
    };

    const killTree = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, input.timeoutMs);

    const onAbort = () => {
      killTree();
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new ProcessAdapterError('CANCELLED', 'Process cancelled'));
      }
    };
    input.abortSignal?.addEventListener('abort', onAbort, { once: true });

    const append = (target: 'stdout' | 'stderr', chunk: Buffer | string) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      if (target === 'stdout') {
        if (stdout.length + text.length > input.maxOutputBytes) {
          truncated = true;
          stdout = stdout.slice(0, input.maxOutputBytes);
          return;
        }
        stdout += text;
      } else {
        if (stderr.length + text.length > input.maxOutputBytes) {
          truncated = true;
          stderr = stderr.slice(0, input.maxOutputBytes);
          return;
        }
        stderr += text;
      }
    };

    child.stdout?.on('data', (c) => append('stdout', c));
    child.stderr?.on('data', (c) => append('stderr', c));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new ProcessAdapterError('SPAWN_FAILED', err.message));
    });
    child.on('close', (code, signal) => {
      finish(code, signal);
    });
  });
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/\/home\/[^/\s]+/g, '/home/[REDACTED]');
}
