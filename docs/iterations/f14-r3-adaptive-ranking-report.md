# F14-R3 — Adaptive Retrieval Ranking Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Parent HEAD at start:** `35c0794be365785f8c3297aa83892f31f958b3a3`
- **Hypothesis addressed:** **H4** (Semble-like adaptive retrieval without mandatory embeddings)
- **Not addressed:** H3 (cross-call dedup), H5 (DevLens packets beyond already-fixed 19-tool inventory), full H6 public harness

## Spec vs instruction conflict

`docs/specifications/f14-r3-adaptive-ranking-specification.md` maps F14-R3 → **H4** only.
This instruction asked to recover H3–H6 and identify applicability.

**Resolution:** implement and evaluate **H4**; record H6-oriented ablation artifacts; leave H3/H5 incomplete. Roadmap numbering keeps **F14-R3 = adaptive ranking**.

## Baseline (frozen control)

| Knob | Value |
| --- | --- |
| Production context policy | unchanged |
| Combined discovery | unchanged |
| Packing | `adaptive-combined` + experimental `adaptive-combined-reserved` frozen |
| BM25 index | `1.1.0` |
| RRF | fixed equal weights (`graph=1`, `bm25=1`, `embedding=0`) |
| Experimental ranking default | `rankingMode: 'off'` |

## Implemented components

### Query intent classifier (`query-intent.ts`)

Deterministic categories: exact/qualified symbol, NL feature, API contract, dependency-impact, cross-layer, test-specific, similar-implementation, general-ambiguous. Mixed intents allowed; explainable `reasons`; never replaces explicit seeds; no LLM.

### Adaptive weighting

Query-dependent RRF channel weights via existing `fuseCandidatesRrf`. Embeddings remain **0**. Fixed weights remain the control when `rankingMode === 'off'` or caller passes explicit weights.

### Symbol-aware ranking

Uses `SourceChunk.symbolName` / `enclosingSymbol` / `kind` (AST-backed). Exact unique definition boost; ambiguous duplicate names get mild non-unique boost only (no exact-identity claim); embedded identifiers half-strength.

### File coherence / diversity

Multi-chunk file coherence boost + same-file saturation decay during top-k selection. **No unconditional test/docs/typedef penalties** (intent-gated relevance).

## Ablation arms

| Arm | Mode |
| --- | --- |
| A | `off` |
| B | `adaptive-weights` |
| C | `symbol-aware` |
| D | `file-coherence` |
| E | `combined` |
| F | `combined` + `adaptive-combined-reserved` packing (smoke) |

## Key measured result (starvation task `symbol-definition-vs-mentions`)

| Arm | MRR | Exact `AuthGate` rank |
| --- | ---: | ---: |
| A off | 0.5 | 2 |
| B adaptive-weights | 0.5 | 2 |
| C symbol-aware | **1.0** | **1** |
| D file-coherence | 0.5 | 2 |
| E combined | **1.0** | **1** |

Relative MRR lift C/E vs A: **+100%** (≥10% target). Warm retrieval remains sub-millisecond to low-ms on the synthetic fixture.

## Accepted vs rejected techniques

| Technique | Verdict |
| --- | --- |
| Symbol-aware boosting | **Accepted** (experimental opt-in) |
| Combined ranking | **Accepted** (experimental opt-in) |
| Adaptive weights alone | Neutral on starvation; kept inside combined |
| File-coherence alone | **Rejected as standalone** (can favor mention-heavy multi-chunk files) |
| Production default flip | **Rejected** |
| Embeddings / Model2Vec | **Deferred** (follow-up spec) |

## Integrity / freshness / MCP

- Embedding weight forced/observed **0**
- Integrity / budget violations on arm F smoke: **0**
- BM25 freshness on fixtures: not stale
- Explicit seed authority preserved
- MCP inventory: **19** tools unchanged
- Graph schema **1.1.0** preserved

## Limitations

- Synthetic + fixture corpus; private F8 labels not re-exported
- Small-n sample: lifts are practical, not statistically powered
- Adaptive weights alone did not move the starvation case
- File coherence remains useful only when paired with symbol signals
- No claim of end-to-end agent token savings

## Repro

```bash
pnpm exec vitest run packages/retrieval/src/query-intent.test.ts \
  packages/retrieval/src/adaptive-ranking.test.ts \
  packages/retrieval/src/adaptive-ranking-eval.test.ts
```

Artifacts: `f14-r3-ranking-evaluation.json`, `f14-r3-ablation-results.json`, `f14-r3-acceptance-matrix.json`.

## Commit

- Implementation: `1726c8483668ec931539079860db3c7eee9f40cb`
- Evaluation docs: `624940c7ebace8ebb25095047dd8701afa8d9759` 

## Next

Bounded **Model2Vec** evaluation only — `docs/specifications/f14-r4-model2vec-evaluation-specification.md` — embeddings remain non-default.
