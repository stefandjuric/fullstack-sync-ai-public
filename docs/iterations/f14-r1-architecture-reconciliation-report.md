# F14-R1 — Architecture Reconciliation Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **HEAD:** `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` (= `develop`)
- **Verdict:** `ARCHITECTURE_READY_FOR_FIRST_OPTIMIZATION_EXPERIMENT`

## 1. Authorization and environment

| Gate | Result |
| --- | --- |
| F14-GIT.4 stabilization | `REPOSITORY_STABILIZED_DEVELOPMENT_READY` — no longer a blocker |
| Required worktree/branch/HEAD | PASS |
| Clean tree at start | PASS |
| Baseline matches develop | PASS |
| SAP worktree untouched | PASS (`…/f14-sap-csn` @ `ee5ca43…`, clean) |
| No production implementation this iteration | PASS (research docs + local `.local/` measurements only) |
| No competitor install/execution | PASS |
| No commits/pushes | PASS (pending review) |

Obsolete repository-stabilization gate in the F14-R1 campaign is **replaced** by this authorization. Campaign spec reified at `docs/specifications/f14-r1-competitive-architecture-research.md` (prior on-disk copy was absent).

## 2. Capability reuse map (private checkpoint)

| Capability | Package / surface | Status vs competitor themes |
| --- | --- | --- |
| Graph schema 1.1.0 + impact walk | `@fssync/graph`, MCP `get_change_impact` | Reuse; do not add finding edges |
| Production task context | `@fssync/context` `assembleTaskContext` | Default MCP path |
| Budget retention scoring | `scoreBudgetRetention` | Eval aid; not online sufficiency banners |
| BM25 + staleness API | `@fssync/retrieval` | Exists; false-positive on zero-chunk hashed files (**new**) |
| Hybrid RRF + seed discovery | `hybrid`, `seed-discovery` | Opt-in MCP |
| Adaptive packing | `adaptive-combined` etc. | Strong base for reservation experiment |
| Compact hybrid envelopes | `0.2.0-experimental-compact` | Packet projection candidate |
| Optional embeddings | embedding-index + Ollama path | Research-only; negatives preserved |
| Eval harness | `@fssync/eval`, `scripts/f8-*` | Methodology spine |
| MCP inventory | 19 production tools | Broader than DevLens-by-design |
| Session cache | `ScanSession` graph/hybrid cache | Latency win; no cross-call source dedup |
| Intelligence / docs / TI | F9–F14 packages | Adjacent; not rewrite targets for R2 first slice |

## 3. Architecture decisions for optimization track

1. **Optimize in place** inside `@fssync/retrieval`, `@fssync/context`, and MCP hybrid/session layers — do not fork a second retrieval engine.
2. **Keep production MCP defaults unchanged** until an F14-R2+ experiment meets its pre-registered matrix **and** architect accepts a default flip.
3. **Embeddings stay non-default**; any revisit must retest F8.21b XL/BE negatives.
4. **Compactness ≠ deleting tools**; prefer packet projections and skills over shrinking the 19-tool inventory.
5. **Freshness > cleverness**; fail-closed hash/fingerprint behavior stays; improve precision of staleness signals.
6. **Public/synthetic first** for competitive proxy benches; private corpora remain private.
7. Graph schema `1.1.0` semantics unchanged; no quality-finding edges on ordinary traversal.

## 4. Baseline summary

### Newly measured (valid-project @ `ee5ca43`)

- Build PASS; retrieval+context unit tests **122/122 PASS**.
- Contract scan: **0 findings**, ~1.6 s.
- Graph: schema `1.1.0`, median cold build ~538 ms, 19 nodes / 13 edges.
- Hybrid index build ~292 ms (8 chunks); invalid graph-chunk refs 0.
- Production warm `assembleTaskContext` median ~0.32 ms @ 16k budget (1299 chars, not truncated).
- MCP tool inventory **19**; stale tests still expect **13** (3 related failures in broader slice).
- BM25 `isBm25IndexStale` **true** on fresh index due to zero-chunk hashed file (`types.ts`) — concrete R2 H1 target.

### Historical (preserved)

- F8.20: 0 integrity/budget violations; adaptive-combined helps XL @8k offline.
- F8.21b: PARTIAL with XL/BE regressions; multi-second embeds.
- F8.17b: hybrid not production-default.
- F8.23b: INCONCLUSIVE / quota blocked.

Details: `docs/iterations/f14-r1-baseline-evaluation.json`.

## 5. First optimization experiment recommendation

**Primary slice:** **H2 — context reservation within `adaptive-combined`**, optionally preceded by the very small **H1 staleness correctness** fix if bundled safely.

Rationale:

- Addresses a competitor technique (CodeGraph reservations) that maps onto a **measured** local packing pressure (F8.20).
- Measurable offline with frozen candidate pools; no competitor install; no embeddings; no paid agents.
- Complements existing adaptive packing instead of replacing discovery.

Secondary follow-ons: H3 session dedup, H4 adaptive channel weights, H5 packet projection + 19-tool test repair, H6 harness labeling.

Matrix: `docs/iterations/f14-r2-acceptance-matrix.json`.

## 6. Risks and blockers for later phases (not blocking first experiment)

| Item | Impact |
| --- | --- |
| Live agent evidence still INCONCLUSIVE | Cannot claim end-to-end agent token/time wins yet |
| Private corpus needed for some historical IR tables | Keep historical labels; use synthetic proxies for new claims |
| Full analyzer incrementality | Large scope; do not pretend watcher parity in first slice |
| Stale MCP tool-count tests | Fix under H5; does not block H1/H2 design |

## 7. Deliverables checklist

- [x] Campaign specification (authorization-updated)
- [x] Competitive research report
- [x] Baseline evaluation JSON (historical vs newly measured)
- [x] Architecture reconciliation (this document)
- [x] F14-R2 acceptance matrix with independent hypotheses
- [x] Research review gate stop (no implementation / no commit)

## 8. Verdict

**`ARCHITECTURE_READY_FOR_FIRST_OPTIMIZATION_EXPERIMENT`**

Ready to start F14-R2 on this worktree after review of these research artifacts, beginning with H1/H2 as specified in the acceptance matrix. No production default changes and no commits until explicitly authorized.
