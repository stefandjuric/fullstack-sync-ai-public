export class ConfigError extends Error {
  override readonly name = 'ConfigError';

  constructor(message: string) {
    super(message);
  }
}

export class ScanError extends Error {
  override readonly name = 'ScanError';

  constructor(message: string) {
    super(message);
  }
}

export function formatError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Unexpected failure.';
}
