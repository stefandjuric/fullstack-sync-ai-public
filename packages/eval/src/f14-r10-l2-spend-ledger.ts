/**
 * F14-R10.3 local spending ledger helpers for the live-agent pilot.
 * Does not call providers. Used to reserve conservative upper bounds before requests.
 */
export const F14_R10_L2_HARD_CEILING_USD = 15 as const;

export const GPT_61_TERRA_STANDARD_RATES_USD_PER_M = {
  input: 1.0,
  cachedInput: 0.05,
  cacheWrite30m: 1.25,
  output: 5.0,
} as const;

export interface SpendReservation {
  readonly id: string;
  readonly maxInputTokens: number;
  readonly maxCachedInputTokens: number;
  readonly maxCacheWriteTokens: number;
  readonly maxOutputTokens: number;
  readonly reservedUsd: number;
}

export interface SpendLedgerState {
  readonly hardCeilingUsd: number;
  readonly actualSpendUsd: number;
  readonly reservedInFlightUsd: number;
  readonly reservations: readonly SpendReservation[];
}

export function estimateReservationUsd(options: {
  readonly maxInputTokens: number;
  readonly maxCachedInputTokens?: number;
  readonly maxCacheWriteTokens?: number;
  readonly maxOutputTokens: number;
  readonly rates?: typeof GPT_61_TERRA_STANDARD_RATES_USD_PER_M;
}): number {
  const rates = options.rates ?? GPT_61_TERRA_STANDARD_RATES_USD_PER_M;
  const cached = options.maxCachedInputTokens ?? 0;
  const writes = options.maxCacheWriteTokens ?? 0;
  const uncached = Math.max(0, options.maxInputTokens - cached);
  return (
    (uncached / 1_000_000) * rates.input +
    (cached / 1_000_000) * rates.cachedInput +
    (writes / 1_000_000) * rates.cacheWrite30m +
    (options.maxOutputTokens / 1_000_000) * rates.output
  );
}

export function canReserve(
  state: SpendLedgerState,
  reservedUsd: number,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const projected = state.actualSpendUsd + state.reservedInFlightUsd + reservedUsd;
  if (projected > state.hardCeilingUsd) {
    return {
      ok: false,
      reason: `Reservation would exceed ceiling: projected=${projected.toFixed(4)} > ${state.hardCeilingUsd}`,
    };
  }
  return { ok: true };
}

export function emptyLedger(hardCeilingUsd = F14_R10_L2_HARD_CEILING_USD): SpendLedgerState {
  return {
    hardCeilingUsd,
    actualSpendUsd: 0,
    reservedInFlightUsd: 0,
    reservations: [],
  };
}
