import type {
  EvidenceCurrency,
  GenerationConsistencyRef,
  IntelligenceProviderAvailability,
} from './types.js';

export function currencyFromAvailability(
  availability: string | undefined,
  freshness: string | undefined,
): EvidenceCurrency {
  switch (availability) {
    case 'MISSING':
      return 'missing';
    case 'CORRUPT':
      return 'corrupt';
    case 'INCOMPATIBLE':
      return 'incompatible';
    case 'BLOCKED':
    case 'INCOMPLETE':
      return 'unknown';
    case 'AVAILABLE_STALE':
      return 'stale';
    case 'AVAILABLE_CURRENT':
      // AVAILABLE_CURRENT already passed load validation. Freshness "unknown"
      // means inventory hash was not compared — still usable as current evidence.
      if (freshness === 'stale') return 'stale';
      return 'current';
    default:
      return 'unknown';
  }
}

/**
 * Derive a conservative generationConsistencyRef from persisted lifecycle/provider state.
 * Never invents coherent without available-current participants.
 */
export function deriveGenerationConsistencyRef(input: {
  readonly providers: readonly IntelligenceProviderAvailability[];
  readonly correlationCurrency: EvidenceCurrency;
  readonly hadProviderFailures?: boolean;
}): GenerationConsistencyRef {
  const { providers, correlationCurrency, hadProviderFailures } = input;
  if (hadProviderFailures) return 'failed';

  const executable = providers.filter((p) =>
    ['sarif', 'sap-csn', 'sap-odata', 'correlation'].includes(p.providerId),
  );
  if (executable.length === 0) return 'unknown';

  const anyCorrupt = executable.some(
    (p) => p.currency === 'corrupt' || p.currency === 'incompatible',
  );
  if (anyCorrupt) return 'failed';

  const anyMissingRequired = executable.some(
    (p) => p.providerId === 'sap-csn' && p.currency === 'missing',
  );
  if (anyMissingRequired && correlationCurrency === 'missing') return 'incomplete';

  const currencies = [...executable.map((p) => p.currency), correlationCurrency];
  if (currencies.every((c) => c === 'current')) return 'coherent';
  if (currencies.some((c) => c === 'missing')) return 'incomplete';
  if (currencies.some((c) => c === 'stale' || c === 'unknown')) return 'partial';
  return 'unknown';
}

/** Only current evidence may appear in the "current" evidence lists. */
export function isCurrentCurrency(currency: EvidenceCurrency): boolean {
  return currency === 'current';
}

export function labelForNonCurrent(currency: EvidenceCurrency): string {
  switch (currency) {
    case 'stale':
      return 'STALE — previous-valid or drifted; not current working-tree truth';
    case 'missing':
      return 'MISSING — provider snapshot unavailable';
    case 'corrupt':
      return 'CORRUPT — snapshot failed validation';
    case 'incompatible':
      return 'INCOMPATIBLE — schema/project mismatch';
    case 'excluded':
      return 'EXCLUDED — gated out of current evidence';
    default:
      return 'UNKNOWN — cannot establish current freshness';
  }
}
