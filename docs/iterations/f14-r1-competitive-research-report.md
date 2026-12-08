# F14-R1 — Competitive Architecture Research Report

- **Date:** 2026-12-08
- **Checkpoint compared:** private tip `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` (not public alpha alone)
- **Method:** public documentation / open-source design reading only — **no competitor install or execution**
- **Sources:** MinishLab/semble docs & benchmarks; CodeGraph indexing + explore-dedup design docs; DevLens OSS MCP reference

## 1. Executive comparison

| Theme | Competitor signal | Private checkpoint today | Gap class |
| --- | --- | --- | --- |
| Adaptive retrieval + lightweight semantic search | Semble: static Model2Vec/Blink embeddings + BM25, query-adaptive α, code-aware rerank, ~ms CPU query | BM25 + graph RRF hybrid; F8.20 `adaptive-combined` packing; Ollama `nomic-embed-text` path exists but **PARTIAL / not default** (XL/BE regressions) | Selective opportunity (adaptive lexical/semantic weighting & rerank signals) without mandatory transformer path |
| Incremental indexing / drift prevention | CodeGraph: watcher + debounced `sync`, staleness banners, connect-time catch-up, engine-version mismatch warnings | Process-cached graph + BM25; fingerprint + content-hash fail-closed checks; **full re-analyze** on fingerprint change; no file watcher; BM25 staleness can false-positive on hashed files with zero chunks | High-value deterministic opportunity |
| Cross-call context dedup | CodeGraph: session state, content-fingerprint span withholding, back-references (never silent omission) | Per-call assembly; MCP session caches indices but **re-emits** source each call; no cross-call span ledger | High-value MCP opportunity |
| Context reservation / sufficiency | CodeGraph: score-proportional per-file reservations before render; whole-file buy rule; honest absence notices | Rank/size/source-protected/adaptive-marginal/adaptive-combined packing; hard budget; no pre-render per-file reservation guarantees | Medium–high packing opportunity |
| Compact MCP surface / packets | DevLens: 5 tools; `resolve_context` plain-text packet; BM25F over graph fields; intent enum | **19** production tools; `get_task_context` is the front door but shares surface with docs/TI/scan; compact hybrid envelopes exist opt-in | Medium opportunity (packet UX + optional compact skill path; do not delete TI/docs tools) |
| Reproducible competitive methodology | Published NDCG / token-efficiency benches (Semble); design docs (CodeGraph/DevLens) | Strong offline IR harness (`@fssync/eval`, F8 scripts) but private corpus dependence + live agent quota block | Methodology hardening required |

## 2. Theme deep-dives vs checkpoint

### 2.1 Semble — adaptive retrieval & lightweight semantic search

**Competitor technique (public):**

- Tree-sitter code-aware chunks.
- Dual retrievers: static embeddings (no transformer forward pass at query time) + BM25.
- Fuse via RRF / α-weighted combination; α auto-detects symbol-like vs natural-language queries.
- Rerank: definition boosts, identifier stemming, file coherence, noise penalties (tests/compat/examples).
- Claims: CPU-only, sub-second index, ~1 ms query, high token efficiency vs grep+read.

**Checkpoint reality:**

- Production MCP default: `@fssync/context` assembly (graph walk + budget), not Semble-style search MCP.
- Opt-in hybrid: graph + BM25 + RRF (`experimental-hybrid` / `experimental-hybrid-combined`).
- Packing already adaptive (`adaptive-combined` = source-protected Phase A + adaptive-marginal Phase B).
- Embeddings: local Ollama nomic-embed-text experiment (**F8.21b PARTIAL**). FE @8k improved; **XL/BE source retention regressed**; multi-second query embed latency; not production default (ADR accepted experimentally as research-only).

**Implementation opportunities (F14-R2 candidates, not implemented here):**

1. **Query-adaptive channel weights** (symbol vs NL) on existing BM25/graph RRF without new deps — mirrors Semble α without static-embedding mandate.
2. **Code-aware rerank signals** (definition/kind boosts, test/noise downrank) as deterministic post-RRF stage.
3. Re-evaluate **static** (non-Ollama) embeddings only if a mandatory-dep-free path appears and F8.21b negatives are explicitly retested; default remains off.

### 2.2 CodeGraph — incremental indexing & drift prevention

**Competitor technique (public):**

- Full `index` vs incremental `sync` of changed files.
- MCP serve: native watcher, debounce, per-file pending-sync banners, connect-time catch-up.
- Engine-version mismatch warnings when index predates extractor.

**Checkpoint reality:**

- `ScanSession` caches graph + optional hybrid indices keyed by project fingerprint.
- Freshness: `projectGraphFingerprint` + `requireFreshHash` source provider; hybrid fails closed on stale/missing/rejected sources.
- Analyzer/ts-morph path remains **full-project** when inputs change (documented Living Docs/refresh constraint).
- **Newly measured quirk:** `isBm25IndexStale(index, snapshot.fileHashes)` reported `stale=true` on a freshly built valid-project index because `apps/web/src/types.ts` is in snapshot hashes but contributed **no BM25 documents** → `addedFiles` false positive. Drift detection exists but is not yet reservation-grade / watcher-grade.

**Opportunities:**

1. Fix BM25 staleness semantics (compare against indexed file set ∪ intentional zero-chunk files).
2. Optional file-level invalidation plan (design-only in R2 first slice) without claiming full CodeGraph watcher parity in one iteration.
3. Explicit “index may be stale” MCP notices when fingerprint verification window ends (honest absence > silent wrongness).

### 2.3 CodeGraph — cross-call context deduplication

**Competitor technique (public):**

- Per-MCP-session explore state: prior line ranges + content fingerprints.
- Withhold only byte-identical covered spans ≥ minimum size; replace with back-reference naming file/symbols/lines.
- Never silent omission; kill switch env var.

**Checkpoint reality:**

- MCP session reuses graph/BM25 caches across calls (good for latency).
- Each `get_task_context` rebuilds an envelope; overlapping seeds **re-serialize** the same snippets/contracts.
- No session span ledger; no back-reference substitution.

**Opportunities:**

1. Opt-in session dedup for compact hybrid envelopes (fingerprint + span map).
2. Preserve fail-closed freshness: if file hash changes, re-emit full source.
3. Measure token/char savings on multi-call synthetic scripts (no live paid agent required for first gate).

### 2.4 CodeGraph — context reservation & sufficiency

**Competitor technique (public):**

- Pre-render score-proportional byte reservations per admitted file (guarantee, not race).
- Floors/ceilings; carry-forward; “buy whole file” when reservation covers most of file.
- Sufficiency notices when truncation would otherwise look complete.

**Checkpoint reality:**

- Sophisticated packing policies already exist; F8.20 measured API-anchor crowding and oversized high-rank chunks.
- `adaptive-combined` improved XL source retention offline vs rank-first.
- Still greedy within soft caps — later evidence can lose to earlier spend (same failure mode CodeGraph CG-12 describes).
- Budget retention scorer exists (`scoreBudgetRetention`) for evaluation, not online sufficiency banners.

**Opportunities:**

1. Pre-allocate category/file reservations inside `adaptive-combined` before serialization.
2. Emit compact sufficiency / omission notices in envelope metadata (deterministic).
3. Keep integrity receipts and character budgets as hard constraints.

### 2.5 DevLens — compact MCP surface & context packets

**Competitor technique (public):**

- Five tools; `resolve_context` returns a task-shaped **plain-text** packet under token budget.
- Lexical BM25F over graph node fields; no embeddings/network.
- Separate cheap `find_symbols` / `get_node` / `impact` / `repo`.

**Checkpoint reality:**

- **19** production tools (scan + graph + docs + TI + task context). Broader product surface by design.
- Compact hybrid representation (`0.2.0-experimental-compact`) and production compact format already exist.
- Skill docs already steer agents toward bounded `get_task_context`.
- Historical MCP tests still assert **13** tools → baseline gap (stale expectations vs current 19-tool inventory).

**Opportunities:**

1. Optional “context packet” projection (plain-text view) for hybrid/production envelopes without removing tools.
2. Agent-facing skill/profile that prefers 1–2 tools for coding tasks while keeping full inventory for docs/TI.
3. Do **not** shrink production tool count as a silent breaking change; treat compactness as packet/UX, not deletion.

### 2.6 Reproducible competitive benchmark methodology

**Requirements for F14-R2+:**

| Rule | Rationale |
| --- | --- |
| No competitor install/execution in CI | License, determinism, security |
| Public/synthetic fixtures first | Avoid private corpus leakage |
| Label HISTORICAL vs NEWLY_MEASURED | Prevent false progress claims |
| Preserve negative arms | F8.21b regressions, F8.23b quota block |
| Multi-call scripts for dedup/reservation | Competitors’ wins are session-shaped |
| Token + character + latency + integrity | Match existing `@fssync/eval` metrics |
| Private synprivx metrics stay private | Public research artifacts exclude them |

Recommended first competitive proxy benches (internal only):

1. **Packing reservation ablation** on frozen F8.19 candidate pools (reuse F8.20 methodology; synthetic + any already-frozen public tasks only).
2. **Session dedup savings** script: N repeated `get_task_context` calls with overlapping seeds on `fixtures/valid-project` / synthetic MCP fixtures.
3. **Adaptive channel-weight ablation** vs fixed RRF weights (no embeddings).
4. **Staleness correctness** unit matrix (zero-chunk files, edited files, fingerprint drift).

## 3. What not to copy

- Mandatory Python/native competitor runtimes or their indexes on disk formats.
- Silent omission of context (CodeGraph explicitly warns against this).
- Production embedding defaults (F8.21b negatives).
- Reducing MCP to 5 tools by deleting Living Documentation / Test Intelligence (product regression).
- Claims of agent time/cost savings without measured sessions (F8.23b still INCONCLUSIVE).

## 4. Priority ranking for first experiment

| Rank | Experiment theme | Why first |
| --- | --- | --- |
| 1 | BM25/index staleness correctness + honest freshness notices | Small, deterministic, unblocks trustworthy incremental claims |
| 2 | Pre-render context reservation inside adaptive-combined | Directly addresses measured F8.20 crowding; measurable offline |
| 3 | Opt-in cross-call dedup for compact hybrid MCP | Clear competitor differentiator; measurable without paid agents |
| 4 | Query-adaptive RRF / rerank signals (no new embedding deps) | Semble-like gains with existing channels |
| 5 | Context-packet projection / skill path | DX win; lower risk to core ranking |

## 5. Spec recovery note

A prior on-disk “F14-R1 Competitive Architecture Research & Optimization Campaign” file was **not** present in the worktree at authorization time. This report + `docs/specifications/f14-r1-competitive-architecture-research.md` reify the authorized campaign with the obsolete repository-stabilization gate replaced by F14-GIT.4 / this authorization.
