/**
 * F14-R2.2 — Pre-render context reservation helpers for experimental packing.
 *
 * Architectural principle (inspired by public CodeGraph reservation docs, not a copy):
 * every admitted evidence group receives at least its reservation before any group
 * draws on leftover shared capacity. Unused reservations may return to the pool.
 */

export const CONTEXT_RESERVATION_VERSION = '1.0.0-experimental' as const;

/** Minimum useful reservation before proportional split (UTF-16 chars). */
export const RESERVATION_FLOOR_CHARS = 180;

/** Cap a single group's share of the packing pool. */
export const RESERVATION_MAX_SHARE = 0.42;

/** Maximum admitted source groups considered for guaranteed reservation. */
export const RESERVATION_MAX_ADMITTED = 8;

export interface ReservationCandidate {
  readonly id: string;
  readonly fusedScore: number;
  /** Estimated serialized cost including overhead. */
  readonly estimatedCost: number;
  readonly file: string;
}

export interface EvidenceReservation {
  readonly id: string;
  readonly file: string;
  readonly fusedScore: number;
  readonly estimatedCost: number;
  /** Guaranteed UTF-16 character reservation before surplus sharing. */
  readonly reservedChars: number;
  readonly admitted: true;
}

export interface ReservationPlan {
  readonly version: typeof CONTEXT_RESERVATION_VERSION;
  readonly poolChars: number;
  readonly reservations: readonly EvidenceReservation[];
  readonly totalReserved: number;
  readonly unallocatedPool: number;
}

export interface ReservationSpendState {
  readonly reservedChars: number;
  spentChars: number;
}

/**
 * Build score-proportional reservations for admitted candidates.
 * Deterministic: candidates should already be in fused-rank order; ties broken by id.
 */
export function planEvidenceReservations(
  candidates: readonly ReservationCandidate[],
  poolChars: number,
  options?: {
    readonly floorChars?: number;
    readonly maxShare?: number;
    readonly maxAdmitted?: number;
  },
): ReservationPlan {
  const floor = options?.floorChars ?? RESERVATION_FLOOR_CHARS;
  const maxShare = options?.maxShare ?? RESERVATION_MAX_SHARE;
  const maxAdmitted = options?.maxAdmitted ?? RESERVATION_MAX_ADMITTED;
  const pool = Math.max(0, Math.floor(poolChars));

  const admitted = candidates
    .filter((c) => c.estimatedCost > 0 && Number.isFinite(c.fusedScore) && c.fusedScore > 0)
    .slice(0, maxAdmitted)
    .map((c) => ({ ...c }))
    .sort(
      (a, b) =>
        b.fusedScore - a.fusedScore ||
        a.id.localeCompare(b.id) ||
        a.file.localeCompare(b.file),
    );

  if (pool === 0 || admitted.length === 0) {
    return {
      version: CONTEXT_RESERVATION_VERSION,
      poolChars: pool,
      reservations: [],
      totalReserved: 0,
      unallocatedPool: pool,
    };
  }

  const scoreSum = admitted.reduce((acc, c) => acc + c.fusedScore, 0);
  const maxPer = Math.max(floor, Math.floor(pool * maxShare));

  // First pass: proportional targets clamped to estimated cost and max share.
  const raw = admitted.map((c) => {
    const proportional = Math.floor((pool * c.fusedScore) / scoreSum);
    const target = Math.min(c.estimatedCost, maxPer, Math.max(floor, proportional));
    return { ...c, target };
  });

  const assigned = raw.reduce((acc, r) => acc + r.target, 0);
  // If over pool, scale down proportionally (deterministic order).
  if (assigned > pool) {
    const scale = pool / assigned;
    for (const r of raw) {
      r.target = Math.max(0, Math.floor(r.target * scale));
    }
    let rem = pool - raw.reduce((acc, r) => acc + r.target, 0);
    // Distribute remainder 1 char at a time in rank order.
    for (const r of raw) {
      if (rem <= 0) break;
      if (r.target < Math.min(r.estimatedCost, maxPer)) {
        r.target += 1;
        rem -= 1;
      }
    }
  }

  const reservations: EvidenceReservation[] = raw.map((r) => ({
    id: r.id,
    file: r.file,
    fusedScore: r.fusedScore,
    estimatedCost: r.estimatedCost,
    reservedChars: r.target,
    admitted: true as const,
  }));

  const totalReserved = reservations.reduce((acc, r) => acc + r.reservedChars, 0);
  return {
    version: CONTEXT_RESERVATION_VERSION,
    poolChars: pool,
    reservations,
    totalReserved,
    unallocatedPool: Math.max(0, pool - totalReserved),
  };
}

/**
 * Whether an admitted candidate may still spend under its reservation or shared surplus.
 */
export function reservationAllowsSpend(
  state: ReservationSpendState | undefined,
  estimatedDelta: number,
  sharedSurplus: number,
  redistributeUnused: boolean,
): boolean {
  if (!state) {
    return redistributeUnused ? sharedSurplus >= estimatedDelta : false;
  }
  const remainingReservation = Math.max(0, state.reservedChars - state.spentChars);
  if (estimatedDelta <= remainingReservation) return true;
  if (!redistributeUnused) return false;
  const needFromSurplus = estimatedDelta - remainingReservation;
  return needFromSurplus <= sharedSurplus;
}

export function computeSharedSurplus(
  plan: ReservationPlan,
  spendById: ReadonlyMap<string, ReservationSpendState>,
): number {
  let unusedReservations = 0;
  for (const res of plan.reservations) {
    const spent = spendById.get(res.id)?.spentChars ?? 0;
    unusedReservations += Math.max(0, res.reservedChars - spent);
  }
  return plan.unallocatedPool + unusedReservations;
}

export function formatOmittedEvidencePointer(params: {
  readonly chunkId: string;
  readonly file: string;
  readonly reason: 'budget' | 'reservation-starvation' | 'oversized';
  readonly reservedChars?: number;
}): string {
  const reserve =
    params.reservedChars !== undefined ? `; reserved=${params.reservedChars}` : '';
  return `${params.file}#${params.chunkId} (${params.reason}${reserve})`;
}
