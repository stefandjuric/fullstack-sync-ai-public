# F14-R6 — Session-Aware Context Deduplication Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `22df7bc0710945c55c6bc5cfc3337361d602a8c3`
- **Verdict:** `F14_R6_SESSION_DEDUPLICATION_PARTIAL`

## 1. Starting repository state

Verified clean tree at expected HEAD. F14-R1–R5 preserved. SAP worktree untouched. No remote pushes.

## 2. Baseline cross-call redundancy

Seven-step deterministic hybrid sequence (discover → frontend → backend → API → impact → tests → business rules) on a synthetic React/OpenAPI fixture:

| Metric | Stateless baseline (Arm A) |
| --- | ---: |
| Total serialized chars (sum) | 22370 |
| Unique source chars | 877 |
| Duplicate source chars | 4091 |
| Duplicate fraction | **0.823** |

**Conclusion:** Cross-call duplication is **material** on overlapping drill-down sequences — enough to justify an experimental session layer. Low-redundancy workloads remain a risk for pointer overhead (tracked separately).

Artifact: `docs/iterations/f14-r6-baseline-redundancy.json`.

## 3. Existing architecture capabilities

- MCP `ScanSession` already caches graph/BM25 for latency; it does **not** ledger delivered source spans.
- Hybrid integrity receipts validate hashes/spans/budgets per call; they are not caller acknowledgements.
- F14-R5 within-packet packing does not address cross-call repeats.
- Production MCP inventory remains **19** tools; no client receipt channel exists today.

**CodeGraph CG-20 (methodology only):** measure duplicate fraction and unique evidence; reclaimed bytes may be re-spent; silent thinner answers risk tool abandonment; residual occupancy need not drop when reallocating. Do not copy implementation.

## 4. Implemented session identity and receipt mechanism

Library module `@fssync/retrieval` `session-dedup.ts` (default unused):

- **Identity:** projectId + snapshotFingerprint + file + sourceFileHash + chunkId + contentHash + exact span + representation + redactionPolicy → `sev:<sha256>`.
- **Store:** in-memory `SessionEvidenceStore` (bounded entries, TTL eviction, session×project isolation); stores identities/hashes, not source bodies.
- **Receipt:** `SessionCallerReceipt` with ack ids, expiry, `requestFullSource`, `contextReset`, force-full ids.
- **Safe policies:** suppress full text → deterministic pointer **only** when acknowledgement validates.
- **Unsafe diagnostic:** `unsafe-history` suppresses from delivery log without ack — recorded, **rejected** as a feature.
- **MCP:** no new tools/schemas; experiment stays at library/harness layer because Cursor/Claude Code acknowledgement reliability is unproven.

## 5. Individual ablation results

Embeddings off; ranking fixed; structural packing off.

| Arm | Policy | Dup fraction | Dup source chars | Total serialized | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| A | off (stateless) | 0.823 | 4091 | 22370 | Control |
| B | detect-only | 0.823 | 4091 | 22370 | Detects 19 dups; no suppress |
| C | ack-pointer | 0.685 | 1906 | 26006 | −53.4% dup chars; size ↑ (pointers/metadata) |
| D | ack-realloc | 0.685 | 1906 | 26006 | No overflow pool on this fixture |
| E | ack-reserved | 0.685 | 1906 | 26606 | Reserved packing + ack |
| unsafe* | unsafe-history | 0 | — | — | 19 suppressions; **not accepted** |

\*Diagnostic only.

## 6. Realistic sequence results

Sequence ids: `discover-feature`, `inspect-frontend`, `trace-backend`, `api-contracts`, `change-impact`, `affected-tests`, `business-rules`.

Ack-pointer successfully replaced repeated CheckoutPage/AuthGate deliveries with pointers after simulated caller acknowledgement while retaining references for recovery.

## 7–9. Duplicate reduction / response size / unique evidence

- **Duplicate source reduction:** 4091 → 1906 (**53.4%**) on material baseline — meets proposed ≥50% engineering target for this sequence.
- **Total response size:** **increased** (22370 → 26006). Pointer stubs + omission metadata outweighed removed source on this fixture (same class of outcome CodeGraph saw when baseline dup was spent/reallocated).
- **Unique source chars:** unchanged at 877 (realloc did not add overflow evidence here).
- Separate objectives respected: size savings ≠ unique-evidence densification; no end-to-end model token claims.

## 10. Recovery and invalidation

| Case | Result |
| --- | --- |
| Missing acknowledgement | Full source retained |
| Fabricated cross-session receipt | Blocked; no suppression |
| `requestFullSource` | Full source restored |
| Policy `off` | Byte-identical chunk texts vs pre-dedup envelope |
| Context reset / capacity eviction | Supported by store API |

## 11. Security and session isolation

- No cross-project identity reuse; identical text in different files yields different evidence ids.
- No sensitive source persisted in the session ledger by default.
- Unsafe history path never promoted.

## 12. Performance and memory

Warm assembly p50 remains ~1–2 ms per call on the synthetic fixture. Store size stayed at 5 entries for the ack arms (bounded).

## 13. Acceptance results

Hard gates: incorrect suppression **0**, cross-session leakage **blocked**, full-source recovery **PASS**, legacy stateless **PASS**, embeddings/MCP defaults unchanged.

Classification **PARTIAL**: library ack-dedup works under harness-simulated receipts; production MCP clients cannot yet supply reliable acknowledgement; realloc unique-evidence lift not demonstrated; total size increased.

## 14. Accepted and rejected techniques

| Technique | Decision |
| --- | --- |
| Ack-based pointer dedup (library) | **Accepted experimentally** |
| Detect-only diagnostics | **Accepted experimentally** |
| Unsafe history-only suppression | **Rejected** |
| Production MCP receipt tools/schemas | **Deferred** |
| Production default enablement | **Rejected** |
| Realloc-to-unseen overflow | **Accepted experimentally** (API present; limited fixture exercise) |

## 15. Commit SHAs

| Change | SHA |
| --- | --- |
| Implementation | `2820c5d68d70aab7990c3b9adf12b71f3257c695` |
| Documentation / artifacts | `fc99ed1d80e38035bdcfa77196a72a467ec64915` |

## 16. Remaining limitations

- Acknowledgements are evaluation-harness simulated, not live Cursor/Claude Code receipts.
- Pointer overhead can increase total serialized size even when duplicate source falls.
- Overflow realloc needs a richer candidate pool to densify unique evidence.
- No concurrent multi-threaded stress beyond isolated store maps.
- Private corpora not exported.

## 17. Recommended next iteration

Bounded **incremental analysis** — `docs/specifications/f14-r7-incremental-analysis-specification.md`. Do not implement in R6.

## F14-R5 close-out (accepted, not restarted)

`F14_R5_STRUCTURAL_PACKING_PARTIAL` with clarified 8k savings:

- A=3531, F=3672, Δ=+141, savingsFraction=−0.0399 (negative = larger than control).

## Repro

```bash
pnpm exec vitest run packages/retrieval/src/session-dedup.test.ts packages/retrieval/src/session-dedup-eval.test.ts
```

## Verdict

`F14_R6_SESSION_DEDUPLICATION_PARTIAL`
