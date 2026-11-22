import fs from 'node:fs';
import path from 'node:path';

const MAX_CONFIG_BYTES = 1_000_000;

export class ToolInputError extends Error {
  override readonly name = 'ToolInputError';

  constructor(message: string) {
    super(message);
  }
}

export function resolveProjectPath(input: string): string {
  assertLocalPath(input, 'projectPath');
  const resolved = path.resolve(input);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch (error) {
    throw accessError(error, `Project directory does not exist: ${resolved}`, resolved);
  }
  if (!stat.isDirectory()) {
    throw new ToolInputError(`projectPath is not a directory: ${resolved}`);
  }
  try {
    return fs.realpathSync(resolved);
  } catch (error) {
    throw accessError(error, `Project directory is not accessible: ${resolved}`, resolved);
  }
}

export function resolveConfigPath(projectRoot: string, configPath: string | undefined): string {
  const candidate = configPath
    ? path.resolve(projectRoot, configPath)
    : path.join(projectRoot, 'fssync.config.json');
  assertLocalPath(candidate, 'configPath');
  refuseSecret(candidate);

  let real: string;
  try {
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink()) {
      real = fs.realpathSync(candidate);
    } else if (!stat.isFile()) {
      throw new ToolInputError(`Config is not a file: ${candidate}`);
    } else {
      real = fs.realpathSync(candidate);
    }
  } catch (error) {
    if (error instanceof ToolInputError) throw error;
    const code = errno(error);
    if (code === 'ENOENT') {
      throw new ToolInputError(
        configPath
          ? `Config not found: ${candidate}`
          : `Config not found: ${candidate}. Pass configPath or add fssync.config.json.`,
      );
    }
    throw accessError(error, `Config is not accessible: ${candidate}`, candidate);
  }

  refuseSecret(real);
  const file = fs.statSync(real);
  if (!file.isFile()) throw new ToolInputError(`Config is not a file: ${candidate}`);
  if (file.size > MAX_CONFIG_BYTES) {
    throw new ToolInputError('Config file exceeds the 1 MB read limit.');
  }
  return real;
}

function assertLocalPath(input: string, label: string): void {
  if (input.length === 0 || input.trim().length === 0) {
    throw new ToolInputError(`${label} must be a non-empty path.`);
  }
  if (input.length > 4096) throw new ToolInputError(`${label} is too long.`);
  if (input.includes('\0')) throw new ToolInputError(`${label} contains a null byte.`);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) {
    throw new ToolInputError(`${label} must be a local path, not a URL.`);
  }
}

function refuseSecret(filePath: string): void {
  const base = path.basename(filePath);
  if (
    base === '.env' ||
    base.startsWith('.env.') ||
    base === '.npmrc' ||
    base === '.netrc' ||
    base === '.git-credentials' ||
    base === 'credentials.json' ||
    base === 'secrets.json' ||
    base === 'id_rsa' ||
    base === 'id_ed25519' ||
    base.endsWith('.pem') ||
    base.endsWith('.key')
  ) {
    throw new ToolInputError(`Refusing to read sensitive file "${base}".`);
  }
}

function accessError(error: unknown, missingMessage: string, display: string): ToolInputError {
  const code = errno(error);
  if (code === 'ENOENT') return new ToolInputError(missingMessage);
  if (code === 'EACCES' || code === 'EPERM') {
    return new ToolInputError(`Path is not accessible: ${display}`);
  }
  return new ToolInputError(`Cannot read path: ${display}`);
}

function errno(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
}
