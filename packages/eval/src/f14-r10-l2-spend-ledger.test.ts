import { describe, expect, it } from 'vitest';
import {
  canReserve,
  emptyLedger,
  estimateReservationUsd,
  F14_R10_L2_HARD_CEILING_USD,
} from './f14-r10-l2-spend-ledger.js';

describe('F14-R10.3 spend ledger', () => {
  it('estimates conservative reservation from terra standard rates', () => {
    const usd = estimateReservationUsd({
      maxInputTokens: 20_000,
      maxCachedInputTokens: 0,
      maxCacheWriteTokens: 20_000,
      maxOutputTokens: 4_096,
    });
    // 20k * 1/1e6 + 20k * 1.25/1e6 + 4096 * 5/1e6
    expect(usd).toBeCloseTo(0.02 + 0.025 + 0.02048, 5);
  });

  it('blocks reservations that would exceed the hard ceiling', () => {
    const state = {
      ...emptyLedger(),
      actualSpendUsd: 14.9,
      reservedInFlightUsd: 0,
    };
    const reserved = estimateReservationUsd({
      maxInputTokens: 100_000,
      maxOutputTokens: 4_096,
    });
    const check = canReserve(state, reserved);
    expect(check.ok).toBe(false);
    expect(F14_R10_L2_HARD_CEILING_USD).toBe(15);
  });
});
