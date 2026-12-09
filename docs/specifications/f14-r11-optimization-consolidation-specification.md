# F14-R11 — Optimization Consolidation & Production Readiness

- **Status:** Active specification (bounded consolidation)
- **Date:** 2026-12-09
- **Predecessor:** F14-R1–R10.3 on `feature/f14-retrieval-optimization`
- **Does not:** introduce new algorithms, flip production MCP inventory, migrate to SQLite, run L2/L3, merge/push

## Goals

1. Close the blocked L2 pilot as deferred (not negative evidence).
2. Inventory every F14 optimization with evidence class and accessibility.
3. Reconcile promotion proposals against measured acceptance matrices.
4. Attribute the 4110→3360 character result to the exact configuration.
5. Confirm storage follows F14-R8 ADR (JSON optimize; no SQLite).
6. Document experimental configuration hygiene and research isolation.
7. Run regression / held-out deterministic checks without retuning.
8. Emit a production promotion matrix and F14-R12 integration plan.

## Non-goals

- New ranking/packing/storage algorithms
- Production default changes beyond documenting READY candidates
- Credential searches or paid inference
- AGPL competitor code incorporation
- Develop merge

## Compact attribution rule

The reported ~18.2% serialized character reduction must be attributed only to the configuration that produced it. Ablations show `representation: 'compact'` as the primary contributor; `adaptive-combined` alone is near-neutral on the same seed-label set. Do not promote a different combined stack on that measurement alone.

## Promotion taxonomy

| Class | Meaning |
| --- | --- |
| READY_FOR_INTEGRATION | Evidence supports shipping on develop (may already be on branch) |
| OPT_IN_ONLY | Keep behind explicit experimental MCP/library flags |
| KEEP_EXPERIMENTAL | Retain research code; not ready |
| REQUIRES_FOLLOW_UP | Needs more evidence or design work |
| REJECTED | Do not pursue under current architecture |

## L2/L3

Record `F14_R10_LIVE_AGENT_PILOT_BLOCKED` as deferred. Frozen harness remains resumable. Missing L2 metrics are not negative benchmark results.

## Exit criteria

Deliverables in §14 of the campaign authorization exist; regression results recorded; R12 scope specified; verdict COMPLETE or PARTIAL with explicit gaps.
