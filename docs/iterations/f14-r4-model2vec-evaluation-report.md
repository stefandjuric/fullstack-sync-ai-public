# F14-R4 — Model2Vec Evaluation Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `8ef57ed5ed0d5dd45d1ba9697611f414ee5d80c8`
- **Verdict:** `F14_R4_MODEL2VEC_PARTIAL`

## 1. Starting repository state

Prior F14-R1–R3 commits preserved. Uncommitted adapter/worker resumed. SAP worktree untouched.

## 2. Model and runtime identity

| Field | Value |
| --- | --- |
| Model | `minishlab/potion-code-16M-v2` |
| Revision | `e9d2a44ca6a05ac6685f3b23709ea57eb7352d5b` |
| Dimensions | **256** (verified) |
| Runtime | isolated `.local/f14-r4-model2vec/venv` + `model2vec==0.12.1` |
| Worker | `tools/research/model2vec_worker.py` (persistent JSON-lines) |
| Adapter | `createModel2VecEmbeddingProvider` (`localFilesOnly` default true) |

**API note:** `StaticModel.from_pretrained` does not accept `revision=`. Pinning uses `huggingface_hub.snapshot_download(revision=…)` then local load.

## 3. Licensing and provisioning

| Component | License |
| --- | --- |
| Model card | MIT |
| `model2vec` 0.12.1 | MIT |
| Resolved freeze | `.local/f14-r4-model2vec/pip-freeze.txt` (gitignored) |
| Artifact hashes | `.local/f14-r4-model2vec/model-artifact-hashes.json` (gitignored; ≈33.5 MB artifacts) |

Resolved runtime pins (excerpt): `model2vec==0.12.1`, `model2vec-rs==0.6.0`, `numpy==2.5.5`, `tokenizers==0.23.3`, `huggingface_hub==2.6.0`, `safetensors==0.8.0`.

Offline inference verified after cache populate (`local_files_only=True` / `HF_HUB_OFFLINE=1`).

## 4. Adapter architecture

Reuses existing `EmbeddingProvider` → `buildEmbeddingIndex` / `searchEmbeddingIndex` → weighted RRF embedding channel. No second engine, no Tree-sitter swap, no Roslyn/TS analyzer changes. Production `embeddingWeight` default remains **0**. No MCP changes.

## 5. Corpus and methodology

- Synthetic labeled multi-file React/OpenAPI fixture (14 chunks after hard-paraphrase file)
- Public fixtures: `fixtures/valid-project` (8 chunks), `fixtures/react-aspnet-preview` (2 chunks)
- Private F8/Synprivx labels not re-exported
- Arms A–G with fixed candidate limits; packing fixed except arm G
- Weight grid `{0.5, 1.0, 1.5}` on tuning task → selected **0.5** (ties; lowest weight preferred)
- F8.21b Nomic labeled **HISTORICAL** (non-equivalent corpus). Fresh Nomic on the **same synthetic corpus** used for speed ratio only.

## 6. Nomic vs Model2Vec performance (same synthetic corpus)

| Metric | Model2Vec | Nomic (fresh local) |
| --- | ---: | ---: |
| Full corpus index | ~5.8 ms | ~1603 ms |
| Ratio | | **~275×** faster (≫5× target) |
| Warm query embed p50/p95 | ~0.5–1.7 ms | (F8.21b historical median ~43.6 ms on different corpus — not used for ratio) |
| Cold snapshot load | ~293 ms (provision meta) | n/a |
| Index vector bytes | 256-d × N | 768-d × N |

## 7. Retrieval ablation highlights

- **A/B:** Strong baseline on this fixture (many tasks already MRR=1).
- **C:** Fresh Nomic hybrid available; parity on measured tasks.
- **D (Model2Vec-only):** Can **regress** exact-symbol and hard-paraphrase ranks (e.g. AuthGate MRR 0.5; hard-cache-undo MRR 0.2).
- **E/F:** Hybrid + optional adaptive ranking preserves exact-symbol non-regression (AuthGate MRR 1, rank 1 under F).
- **G:** Reserved packing integrity/budget OK; no silent omission.

Paraphrase measurable lift vs BM25: **not demonstrated** on this fixture (BM25 already recovers hard-paraphrase). Speed targets pass; quality promotion criteria fail.

## 8–9. Held-out / cross-layer

Held-out ambiguous `update` and AuthGate-vs-mentions: hybrid arms retain integrity; no unsupported unique exact-identity claims from embeddings. Cross-layer login / API tasks show no meaningful hybrid regression vs B on this sample.

## 10. Memory / storage

Process RSS delta during synthetic index/query loop recorded in `f14-r4-model2vec-performance.json`. Model artifacts ≈33.5 MB under gitignored HF home. Research venv not committed.

## 11. Integrity / freshness

Hard gates: integrity 0, budget 0, offline leakage 0 in suite. Embedding cache bound to content hashes + model identity via existing index fingerprint. Offline mode verified.

## 12. Accepted / rejected configurations

| Configuration | Verdict |
| --- | --- |
| Research Model2Vec provider (opt-in) | **Accepted for further research** |
| Production default embeddingWeight>0 | **Rejected** |
| Model2Vec-only retrieval | **Rejected** (exact/paraphrase regressions) |
| Hybrid Graph+BM25+Model2Vec as default | **Not promoted** (no quality lift vs strong BM25 baseline here) |
| Speed-focused offline research path | **Accepted evidence** |

## 13. Hypotheses

- H4: prior F14-R3 PASS (unchanged)
- H3 / H5: not completed by this iteration
- H6: PARTIAL (ablation artifacts only)

## 14. Commits

- Implementation: a5ced490b1d895fe021b054af029618e36a25daa
- Documentation: de53a569e3ea93f0137e268d24454a00cde419c2
- SHA table fixes: baade73, a74b594

## 15. Limitations

Small synthetic/public fixtures; private F8 corpora excluded. Paraphrase ceiling effects. Arm G file metrics require full representation. Peak RSS is Node process (+worker) approximate, not cgroup isolation.

## 16. Close-out (accepted by F14-R5 kickoff)

Accepted outcome: **`F14_R4_MODEL2VEC_PARTIAL`**.

- Model2Vec performance targets demonstrated on the synthetic corpus.
- Semantic quality improvement not demonstrated.
- Standalone semantic retrieval rejected as primary retrieval.
- Model2Vec remains experimental and opt-in.
- Production `embeddingWeight` remains **zero**.
- Fresh Nomic (same corpus) and historical F8.21b measurements remain distinct.
- Model2Vec evaluation is **not** restarted; unresolved quality hypotheses stay incomplete.

## 17. Next

Bounded **structural context packing** — F14-R5 (`docs/iterations/f14-r5-structural-context-packing-report.md`). Keep embeddings opt-in / non-default.
