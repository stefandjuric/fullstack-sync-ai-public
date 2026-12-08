import { describe, expect, it } from 'vitest';
import {
  CONTEXT_RESERVATION_VERSION,
  computeSharedSurplus,
  formatOmittedEvidencePointer,
  planEvidenceReservations,
  reservationAllowsSpend,
} from './context-reservation.js';

describe('F14-R2.2 context reservation planner', () => {
  it('allocates deterministic score-proportional reservations with floors and caps', () => {
    const plan = planEvidenceReservations(
      [
        { id: 'huge', fusedScore: 10, estimatedCost: 5000, file: 'a.ts' },
        { id: 'mid', fusedScore: 5, estimatedCost: 800, file: 'b.ts' },
        { id: 'small', fusedScore: 3, estimatedCost: 300, file: 'c.ts' },
      ],
      2000,
    );
    expect(plan.version).toBe(CONTEXT_RESERVATION_VERSION);
    expect(plan.reservations).toHaveLength(3);
    expect(plan.totalReserved).toBeLessThanOrEqual(2000);
    // Huge candidate cannot claim the entire pool.
    const huge = plan.reservations.find((r) => r.id === 'huge')!;
    expect(huge.reservedChars).toBeLessThanOrEqual(Math.floor(2000 * 0.42));
    const mid = plan.reservations.find((r) => r.id === 'mid')!;
    const small = plan.reservations.find((r) => r.id === 'small')!;
    expect(mid.reservedChars).toBeGreaterThan(0);
    expect(small.reservedChars).toBeGreaterThan(0);
    // Deterministic repeat.
    const plan2 = planEvidenceReservations(
      [
        { id: 'small', fusedScore: 3, estimatedCost: 300, file: 'c.ts' },
        { id: 'huge', fusedScore: 10, estimatedCost: 5000, file: 'a.ts' },
        { id: 'mid', fusedScore: 5, estimatedCost: 800, file: 'b.ts' },
      ],
      2000,
    );
    expect(plan2.reservations.map((r) => [r.id, r.reservedChars])).toEqual(
      plan.reservations.map((r) => [r.id, r.reservedChars]),
    );
  });

  it('tracks surplus after partial spend and formats omission pointers', () => {
    const plan = planEvidenceReservations(
      [
        { id: 'a', fusedScore: 2, estimatedCost: 400, file: 'a.ts' },
        { id: 'b', fusedScore: 2, estimatedCost: 400, file: 'b.ts' },
      ],
      1000,
    );
    const spend = new Map([
      [plan.reservations[0]!.id, { reservedChars: plan.reservations[0]!.reservedChars, spentChars: 50 }],
    ]);
    const surplus = computeSharedSurplus(plan, spend);
    expect(surplus).toBeGreaterThan(0);
    expect(
      reservationAllowsSpend(spend.get(plan.reservations[0]!.id), 40, surplus, false),
    ).toBe(true);
    expect(formatOmittedEvidencePointer({
      chunkId: 'c1',
      file: 'a.ts',
      reason: 'reservation-starvation',
      reservedChars: 100,
    })).toContain('reservation-starvation');
  });
});
