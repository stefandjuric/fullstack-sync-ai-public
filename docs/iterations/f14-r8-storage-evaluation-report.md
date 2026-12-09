# F14-R8 — Storage, Cache Integrity & Index Scalability Evaluation

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `e3db364` (verified `e3db3642daf2f33cfe0a2befcec00ccb14a3919f`)
- **Verdict:** `F14_R8_STORAGE_EVALUATION_COMPLETE`

## 1. Starting repository state

Verified branch `feature/f14-retrieval-optimization` at `e3db364`. F14-R1–R7 preserved. SAP worktree untouched. No production defaults changed.

## 2. F14-R7 closure and timing reconciliation

**Accepted:** `F14_R7_INCREMENTAL_ANALYSIS_PARTIAL`

Recorded:

- Conservative invalidation planner implemented
- Full-rebuild equivalence harness implemented
- 12 of 30 mutation scenarios executed; 12/12 equivalent
- Zero unexplained divergences in executed cases
- 149 regression tests passed (R7 run)
- React and Roslyn analyzers remain project-scoped
- True file/module-scoped semantic analysis **not** implemented
- Artifact-only rebuild still falls back to full refresh
- Production defaults unchanged

### Timing reconciliation

Authoritative artifact: `docs/iterations/f14-r7-performance-evaluation.json`

| Metric | Value |
| --- | ---: |
| Full refresh p50/p95 | 2024.12 / 2356.57 ms |
| Experimental refresh p50/p95 | 530.91 / 731.23 ms |
| NO_CHANGE p50/p95 | 4 / 7 ms |
| Displayed p50 ratio (full/experimental) | ~3.813x |
| Reported representative speedup field | ~1.958x |

**Why ~3.81x ≠ ~1.96x:** the representative speedup aggregates a measurement subset dominated by `PROJECT_ANALYZER_REFRESH` work that still runs project-scoped analyzers. The raw p50 ratio mixes that path with near-instant `NO_CHANGE` reuse and is **not** a pure storage/index speedup. **Comparable pure storage speedup: unavailable** from R7 measurements.

Approximate figures from earlier narrative (~1800/1850, ~469/518, ~2.25x) are superseded by the committed JSON artifact.

R7 was not restarted.

## 3. Specification conflict resolution

- Short spec `f14-r8-storage-evaluation-specification.md` lists “SQLite adoption/migration” as out of scope.
- This authorized R8 evaluation expands measurement to optional disposable Arm E using built-in `node:sqlite` **without** npm dependency install and **without** production migration.
- **Resolution:** research prototype allowed; production SQLite adoption remains out of scope and is **not** recommended on current evidence.

## 4. Existing storage architecture

Dual world:

| Layer | Role | Format |
| --- | --- | --- |
| `.fssync/**` JSON | Authoritative docs/TI/SARIF/lifecycle | Pretty stableStringify + atomic temp+rename |
| Process memory | Derived graph / BM25 / embeddings / receipts / session dedup | Maps + adjacency lists |
| Graph schema | `1.1.0` | In-memory; not durably snapshotted by default |
| BM25 | `1.1.0` | Process memory; lexical freshness ≠ project freshness |

No second authoritative graph. No production SQLite.

Fixture `.fssync` inventory captured in `f14-r8-storage-baseline.json`.

## 5. Confirmed performance bottlenecks

Representative bottleneck classification: **`pretty_stableStringify_serialization`**

- Pretty `stableStringify` (sorted keys, 2-space indent) amplifies write cost and disk size vs compact JSON.
- Cold path cost is dominated by file read + `JSON.parse` + Map index initialization — not warm symbol lookup.
- Selective/lazy edge loading reduces cold artifacts loaded when traversal is not required (improvement vs compact at 10k: 39.2%).
- Compact vs pretty disk improvement at 10k: 29.9%.
- Warm lookups/traversals on in-memory Maps remain sub-millisecond to low-ms at tested scales — **not** a SQLite-justifying bottleneck.

## 6. Dataset sizes and characteristics

Synthetic (explicitly labeled), deterministic seeds, Zipf-ish hubs, ambiguous names, chunk/evidence/finding distributions. Scales: 1k/5k, 10k/50k, 50k/250k, 100k/500k (Arm E skipped at 100k for wall-time bound; Arm A pretty skipped at ≥50k).

See `f14-r8-scalability-results.json`.

## 7. Baseline measurements

Hardware: Node v24.14.1, 12 CPUs, ~33 GiB RAM (Intel(R) Core(TM) i7-9850H CPU @ 2.60GHz).

Commands: `pnpm exec vitest run packages/retrieval/src/storage-eval*.test.ts`

Details in `f14-r8-storage-baseline.json` and scalability JSON.

## 8. Experimental arms

| Arm | Result |
| --- | --- |
| A baseline pretty JSON | Measured at ≤10k; skipped pretty write at ≥50k |
| B compact JSON | Primary JSON baseline at large scale |
| C selective/lazy | Cold load without edges; lazy hydration |
| D derived indexes | Symbol/file sidecars + snapshot |
| E SQLite research | Executed via built-in node:sqlite (experimental, disposable, non-authoritative) |

FTS5 notes: synthetic-1000n-5000e: FTS5 available=true; overlap with simple lexical top10=8/10; ftsNote=ok | synthetic-10000n-50000e: FTS5 available=true; overlap with simple lexical top10=2/10; ftsNote=ok | synthetic-50000n-250000e: FTS5 available=true; overlap with simple lexical top10=0/10; ftsNote=ok

FTS5 ranking is **not** treated as equivalent to existing BM25/simple lexical scoring.

## 9. Storage equivalence

Unexplained divergences: **0**. Full node/edge/impact/chunk/evidence comparisons recorded in `f14-r8-storage-equivalence-results.json`.

## 10. Snapshot integrity and recovery

All disposable-directory recovery cases recorded in `f14-r8-recovery-evaluation.json` (atomic publish, interrupted write, corrupt/truncated/missing, mixed generation, previous-valid retention, concurrent readers, stale fingerprint, cache identity).

## 11. Memory and disk usage

Per-scale RSS/heap deltas and artifact disk bytes are in scalability results. Peak memory grows with graph cardinality as expected for full in-memory indexes; selective cold load reduces artifacts loaded before edge hydration.

## 12. Accepted and rejected techniques

**Accepted:** compact JSON (skip pretty stableStringify on hot write paths where readability is not required); selective/lazy edge loading for cold start paths that do not need traversal; retain atomic temp+rename publication; retain generationId / corpusFingerprint cache identity; optional derived symbol/file sidecars as non-authoritative indexes

**Rejected:** production SQLite migration; second authoritative graph store; inserting SARIF/findings into dependency edges; mandatory SQLite runtime

## 13. Applicable hypothesis results

See `f14-r8-storage-baseline.json` → `hypotheses`.

## 14. Recommended storage architecture

**Decision:** Optimize existing JSON and in-memory loading

Measured write amplification from pretty stableStringify dominates persistence cost; compact JSON and selective loading give material benefits without a database. SQLite research remains optional/deferred for production.

ADR: `docs/architecture/f14-r8-storage-architecture-decision.md`

## 15. Remaining limitations

- Production graph/BM25 still not durable by default (process memory).
- Analyzer incrementality remains project-scoped (R7 PARTIAL).
- Arm E is research-only; `node:sqlite` is experimental.
- 100k scale omits pretty Arm A and Arm E in this run.
- Character≠token; no production MCP changes.

## 16. F14-R9 proposed scope

See `docs/specifications/f14-r9-compact-mcp-interface-specification.md`. Evaluated in F14-R9 (library/harness only); production 19-tool inventory unchanged.

## 17. Commits

| Change | SHA |
| --- | --- |
| Storage evaluation harness | `a09f71a` |
| Documentation / artifacts / ADR / R9 spec | `8d4581b` |

## Fixture baseline snapshot

```json
[
  {
    "fixture": "fixtures/valid-project",
    "present": false
  },
  {
    "fixture": "fixtures/broken-project",
    "present": false
  }
]
```
