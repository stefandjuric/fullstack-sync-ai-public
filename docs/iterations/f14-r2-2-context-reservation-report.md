# F14-R2.2 — Experimental Pre-render Context Reservation

- **Date:** 2026-12-08
- **Hypothesis:** H2
- **Verdict:** `PASS` (opt-in experimental policy; production defaults unchanged)
- **Parent commit:** `b2e971f` (MCP 19-tool test reconciliation)

## 1. Algorithm

New packing policy: **`adaptive-combined-reserved`** (opt-in).

1. Phase A identical to `adaptive-combined` (source-protected soft caps).
2. Disable bulk fast-path accept (would bypass reservation guarantees).
3. Admit up to 8 file-distinct fused candidates; plan score-proportional reservations with floor 180 chars and max 42% share of the chunk pool (`planEvidenceReservations`).
4. Pass 1: pack each admitted candidate into its reservation before surplus sharing.
5. Pass 2 (optional): redistribute unused reservations + unallocated pool (`redistributeUnusedReservations`, default true → arm D; false → arm C).
6. Emit `omissions.reservationVersion`, `admittedStarved`, and sorted `omittedEvidencePointers` when admissions cannot be packed; add uncertainty flags `experimental-context-reservation` / `admitted-evidence-starved`.

Frozen control **`adaptive-combined`** remains available and unchanged.

No second assembly engine, embeddings, RRF weight changes, or seed-discovery changes.

## 2. Integrity / sufficiency

Preserved: chunk identity, source hashes, snapshot freshness, graph refs, redaction, explicit seeds, ambiguity reporting, graph semantics.

Does **not** claim task-implementation sufficiency. Exposes factual omission/starvation indicators.

## 3. Evaluation

Frozen criteria and results: `docs/iterations/f14-r2-2-context-reservation-evaluation.json`.

Repro:

```bash
pnpm exec vitest run packages/retrieval/src/context-reservation.test.ts \
  packages/retrieval/src/context-reservation-eval.test.ts \
  packages/retrieval/src/hybrid-context.test.ts
```

Hard gates: 0 integrity / 0 budget violations; deterministic; seed authority held-out PASS; insufficient budget fail-closed PASS.

## 4. Changed paths

- `packages/retrieval/src/context-reservation.ts` (+ tests)
- `packages/retrieval/src/context-reservation-eval.test.ts`
- `packages/retrieval/src/hybrid-context.ts` / `.test.ts`
- `packages/retrieval/src/index.ts`
- docs under `docs/iterations/f14-r2-2-*`

## 5. Limitations

- Tiny synthetic fixtures; not a substitute for private F8 corpora.
- At large budgets where adaptive-combined already fits all relevant files, reservation is insurance + metadata rather than IR lift.
- One admitted span per file (deterministic); multi-chunk same-file packing relies on redistribute pass.
- No MCP default wiring of the new policy in this iteration.
