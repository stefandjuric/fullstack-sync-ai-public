/** Default safety limits for passive intelligence imports (F14.2). */
export const DEFAULT_IMPORT_LIMITS = {
  maxBytesPerFile: 8 * 1024 * 1024,
  maxRuns: 64,
  maxResults: 50_000,
  maxLocationsPerResult: 64,
  maxStringLength: 8_192,
  maxJsonDepth: 64,
  maxUriResolutionDepth: 8,
  maxMessageProjectionLength: 512,
} as const;

export type ImportLimits = {
  readonly maxBytesPerFile: number;
  readonly maxRuns: number;
  readonly maxResults: number;
  readonly maxLocationsPerResult: number;
  readonly maxStringLength: number;
  readonly maxJsonDepth: number;
  readonly maxUriResolutionDepth: number;
  readonly maxMessageProjectionLength: number;
};

export function mergeImportLimits(
  overrides?: Partial<ImportLimits>,
): ImportLimits {
  return {
    ...DEFAULT_IMPORT_LIMITS,
    ...overrides,
  };
}
