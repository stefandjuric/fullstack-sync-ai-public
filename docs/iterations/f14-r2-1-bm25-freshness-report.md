# F14-R2.1 — BM25 Freshness Correctness

- **Date:** 2026-12-08
- **Hypothesis:** H1
- **Verdict:** `PASS`
- **Parent HEAD:** `5afbc93b684c93ad8288ccbc5c8f9bfd2c90167d` (F14-R1 research)
- **Baseline tip:** `ee5ca43a7da417d01d734ae21bdca24d3a01eed4`

## 1. Confirmed defect

`isBm25IndexStale(index, snapshot.fileHashes)` returned `stale: true` with `addedFiles: ["apps/web/src/types.ts"]` on a freshly built valid-project index.

**Root cause:** `buildBm25Index` populated `index.fileHashes` only from accepted chunk `sourceFileHash` values. Analyzed files that yield zero `SourceChunk`s remain in the project snapshot inventory but were absent from the index map, so every freshness check treated them as newly added.

This is a **lexical-index freshness** bug. Hybrid assembly already mitigated false STALE errors by filtering `addedFiles` to chunk-bearing paths (`addedChunkedFiles`), but the BM25 API itself still misreported freshness — and H1 targets that API.

## 2. Inventories distinguished

| Layer | What it is | Invalidation |
| --- | --- | --- |
| Project / graph snapshot | Analyzed file set + `fileHashes` + graph fingerprint | Any inventory/hash/config change affecting analysis |
| Source provider | Content reads vs expected hashes | Hash mismatch / missing / rejected path |
| BM25 lexical index | Accepted chunk corpus + bound freshness hashes + `corpusFingerprint` | File-hash drift vs bound map; fingerprint mismatch; integrity-blocked rebuild |

A reusable BM25 index does **not** imply the application snapshot is current.

## 3. Fix (smallest correct change)

When `expectedFileHashes` is supplied:

1. After accepting documents, bind inventory hashes for files not already recorded from chunks.
2. Skip rejected `sourceIssues` files and files with integrity/schema/stale-hash skips (fail closed — they still appear as added until a clean rebuild).
3. Extend `isBm25IndexStale` with optional `expectedCorpusFingerprint` and `corpusFingerprintMismatch`.
4. Fail closed on missing/corrupt `fileHashes` metadata.
5. Bump `BM25_INDEX_VERSION` to `1.1.0` (freshness map semantics).

No parallel inventory type, no disabled staleness checks, no production MCP default changes.

## 4. Zero-chunk change layering

| Change | BM25 | Graph / provider |
| --- | --- | --- |
| Add zero-chunk file | stale (`added`) — cannot prove still zero-chunk | inventory change |
| Modify zero-chunk file | stale (`changed`) — fail closed | fingerprint/hash change |
| Remove zero-chunk file | stale (`removed`) | inventory shrink |
| Zero-chunk → chunk-bearing | hash change then rebuild | re-analyze |
| Chunk-bearing → zero-chunk | rebuild; corpus fingerprint changes | re-analyze |
| Extraction config only | file hashes may match; fingerprint must be compared | rebuild analyzers |

## 5. Regression results

See `docs/iterations/f14-r2-1-freshness-regression.json` (cases 1–15 + H1 reproduction).

- `packages/retrieval/src/bm25.test.ts`: **19 PASS**
- `packages/retrieval`: **62 PASS**

H1 metrics:

| Metric | Target | Result |
| --- | --- | --- |
| `isBm25IndexStale` on fresh valid-project | `false` | **PASS** |
| Detect real file edit | PASS | **PASS** |
| No silent wrongness / fail closed | preserved | **PASS** |

## 6. Changed paths

- `packages/retrieval/src/bm25.ts`
- `packages/retrieval/src/types.ts`
- `packages/retrieval/src/index.ts`
- `packages/retrieval/src/bm25.test.ts`
- `docs/iterations/f14-r2-1-bm25-freshness-report.md`
- `docs/iterations/f14-r2-1-freshness-regression.json`
