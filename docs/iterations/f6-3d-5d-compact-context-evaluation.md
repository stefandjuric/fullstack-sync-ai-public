# F6.3d.5d — Compact Context Offline Evaluation

Offline deterministic evaluation comparing `v2` (`deterministic-task-context`), `compact-metadata` (`format: "compact"`, `includeSnippets: false`), and `compact-snippets` (`format: "compact"`, `includeSnippets: true`) across seven frozen Synprivx tasks and four character budgets (`8,000`, `16,000`, `32,000`, and `262,144`).

- Machine-readable benchmark artifact: `docs/iterations/f6-3d-5d-compact-context-eval.json`
- Frozen target repository: Synprivx at `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (verified clean, unmodified)
- OpenAPI artifact: Z2.7 OpenAPI `3.1.1` (`37` operations, SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, verified)
- Graph snapshot (`schemaVersion: "1.1.0"`): `386` nodes, `996` edges, `92` diagnostics, `261` symbol spans (cold build `6,007 ms`)
- Historical dataset preserved untouched: `synprivx-f6-2-v1` (`1.0.0`, 6 tasks)
- New versioned evaluation dataset: `synprivx-f6-3d-v2` (`2.0.0`, 7 tasks, 26 frozen-source behavioral evidence requirements)

### Reproducibility Command

```bash
node packages/eval/dist/cli.js \
  --project /home/devuser/Desktop/example-eval-app \
  --config /tmp/example-eval-app-z27-fssync.config.json \
  --dataset compact-v2 \
  --strategies v2,compact-metadata,compact-snippets \
  --budgets 8000,16000,32000,262144 \
  --warmup 3 \
  --runs 15 \
  --dual-tokenizers \
  --output-json docs/iterations/f6-3d-5d-compact-context-eval.json \
  --output-md /tmp/f6-3d-5d-eval-generated.md
```

---

## 1. Focused Correctness & Safety Review (Pre-Evaluation)

Before running any offline comparisons, six focused checks were executed against `packages/context`, `packages/core`, and `packages/react-analyzer`.

### Confirmed Issues Fixed with Focused Regression Tests

1. **Compact budget search non-monotonicity at `trim-op-details` boundary (`packages/context/src/compact.ts`)**:
   - **Finding**: Adding the one-time `"operation-details-trimmed"` uncertainty marker (`+28` chars) on the first `trim-op-details` step can temporarily increase serialized length when trimming a short `opId` (`,"opId":"x"`, `-11` chars → net `+17` chars). When `firstTrimStep === totalSteps` (e.g., all operations are seeds so Phase 11 is empty), checking `step(totalSteps)` first caused `fitCompact` to falsely throw `TaskContextError` even when `step(totalSteps - 1)` fit the budget. On large graphs (`totalSteps > 96`), binary search across that boundary could also jump over an earlier fitting step.
   - **Fix**: Partition `fitCompact` at `firstTrimStep` into pre-trim `[1, firstTrimStep - 1]` and post-trim `[firstTrimStep, totalSteps]`, check segment endpoints in retention order, use exact scan for `<= 96`-step segments, and binary search + 8-step backward probe for `> 96`-step segments.
   - **Verification**: Added exhaustive oracle test in `packages/context/src/compact.test.ts` on a synthetic fixture with **> 120 drop steps** and **multiple non-monotonic size transitions** (`step=1` `"budget-truncated"` bump + `firstTrimStep` `"operation-details-trimmed"` bump), verifying **budget validity** and **exact retention optimality** (`chosenStep === exhaustiveMinFittingStep`) separately across 80+ critical transition budgets, plus a dedicated regression test for `firstTrimStep === totalSteps`.

2. **TOCTOU symlink replacement between validation and open (`packages/core/src/source-provider.ts`)**:
   - **Finding**: `fs.openSync(realFile, fs.constants.O_RDONLY)` did not pass `O_NOFOLLOW`, allowing a target swapped to a symlink after `realpathSync` to be followed on open.
   - **Fix**: Open with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` (guarded when platform constants exist), map `ELOOP` directly to `{ status: 'rejected-path' }`, and verify `fstat.dev === stat.dev && fstat.ino === stat.ino`.
   - **Verification**: Regression test in `packages/core/src/source-provider.test.ts`.

3. **Blocking special-file opens (`packages/core/src/source-provider.ts`)**:
   - **Finding**: Opening a FIFO/named pipe without `O_NONBLOCK` blocks indefinitely before `fstatSync` runs.
   - **Fix**: Included `fs.constants.O_NONBLOCK` in `openSync` flags so special files return immediately and are rejected by `!fstat.isFile()`.
   - **Verification**: Real POSIX `mkfifo` regression test in `packages/core/src/source-provider.test.ts` asserting `{ status: 'rejected-path' }` in `< 1s`.

4. **Unbounded read if a file grows after `fstatSync` (`packages/core/src/source-provider.ts`)**:
   - **Finding**: `fs.readFileSync(fd)` read to EOF even if a file grew past `maxFileBytes` or `maxTotalBytes` after `fstatSync`.
   - **Fix**: Replaced with chunked `readBoundedFd(fd, allowedBytes)` using `fs.readSync` capped at `allowedBytes + 1` bytes, aborting immediately with `{ status: 'rejected-size-limit' }` if more bytes exist.
   - **Verification**: Regression test simulating post-`fstat` growth in `packages/core/src/source-provider.test.ts`.

5. **Multiline secret redaction across snippet boundaries (`packages/context/src/redact.ts`, `packages/context/src/snippets.ts`)**:
   - **Finding**: Running `redactSourceLines` only on the extracted snippet slice missed multiline PEM private key blocks whose `-----BEGIN ... PRIVATE KEY-----` header appeared on a line before `snippet.startLine`.
   - **Fix**: Extended `redactSourceLines` to return a per-line `redactedMask: boolean[]` and cached full-file redaction once per file in `prepareCompactSnippets` prior to slicing `[startLine - 1, actualEndLine]`, preserving exact 1:1 line coordinates and per-snippet `redacted` flags.
   - **Verification**: Regression test in `packages/context/src/snippets.test.ts` with a PEM block starting before a `callsite-window` and ending inside it.

6. **Snapshot hash vs. AST source bytes (`packages/react-analyzer/src/project.ts`, `packages/react-analyzer/src/structure.ts`, `packages/core/src/project-graph.ts`)**:
   - **Finding**: `buildProjectDependencyGraph` previously computed `fileHashes` via a second `fs.readFileSync` pass after `analyzeStructure`, leaving a race window where `fileHashes` could reflect newer bytes than the parsed AST.
   - **Fix**: `openFrontendProject` now reads each scanned file once into a raw `Buffer`, hashes those exact bytes (`SHA-256`), and loads that exact buffer into ts-morph via `project.createSourceFile(file, rawBytes.toString('utf8'), { overwrite: true })`. `analyzeStructure` returns `fileHashes` and `buildProjectDependencyGraph` consumes them directly without re-reading disk.
   - **Verification**: Regression test in `packages/core/src/source-provider.test.ts` (including UTF-8 BOM-prefixed source).

### Residual Limitations (Reported Honestly)

- **Intermediate directory TOCTOU**: `O_NOFOLLOW` + `fstat` dev/ino verification prevents final-component symlink swaps and identity changes, and SHA-256 verification prevents mismatched bytes from being returned; however, eliminating intermediate parent-directory symlink swaps entirely requires Linux-only `openat2(RESOLVE_BENEATH)` which is not exposed in Node.js `node:fs`.
- **`analyzeFrontend` vs `analyzeStructure` read separation**: `fileHashes` now corresponds byte-for-byte to the exact buffer parsed by `analyzeStructure` (all structural nodes, edges, and `symbolSpans`), while `analyzeFrontend` still opens its own in-memory ts-morph project sequentially to extract `API_CALL` edges.
- **Heuristic source redaction**: `redactSourceLines` catches PEM blocks (including across snippet boundaries), JWTs, common provider tokens, credentialed URLs, and labeled secret assignments, but heuristic pattern matching can never guarantee detection of arbitrary unstructured secrets.

---

## 2. Evaluation Methodology & Dataset Rubric Changes

- **Strategies**:
  1. `deterministic-task-context` (`v2`): Existing `assembleTaskContext` (`format: "v2"`), verified with `validateEnvelopeIntegrity`.
  2. `compact-metadata`: `assembleTaskContext` with `format: "compact"`, `includeSnippets: false`, reconstructed via `reconstructCompactNodeId`, `reconstructCompactOperationNodeId`, and `expandCompactEdges`, verified with `validateCompactEnvelopeIntegrity`.
  3. `compact-snippets`: `assembleTaskContext` with `format: "compact"`, `includeSnippets: true`, using a fresh per-call `createProjectSourceProvider({ projectRoot, fileHashes })` (matching per-MCP-call semantics and preventing cumulative read-limit bleed across benchmark loops).
- **Production ranking untouched**: No production retrieval, graph traversal, or ranking code was modified to optimize benchmark scores.
- **Historical dataset preserved**: `SYNPRIVX_EVAL_DATASET` (`synprivx-f6-2-v1`, `1.0.0`, 6 tasks) is unchanged. Regression check confirmed byte-identical `v2` results to F6.3 (`mean 35,265 chars`, `10,476 o200k` tokens uncapped; `15,072 chars`, `4,470 o200k` tokens at 16k).
- **Separately versioned dataset (`synprivx-f6-3d-v2`, `2.0.0`)**:
  - Retains all 6 frozen F6.2 tasks verbatim.
  - Adds Task 7 (`content-editor-editorial-flow`, seed `ContentEditorPage @ apps/web/src/features/admin/ContentEditorPage.tsx`, `dependencies`, `semantic`, `maxDepth: 4`) with 26 independently verified relevant units (15 symbols, 8 static OpenAPI operations, 3 behaviors), 3 test-file candidates, and 4 UI primitive irrelevants — authored strictly from frozen Synprivx source (`ContentEditorPage.tsx`, `contentForm.ts`, `editorialActions.ts`, `ContentEditorPage.test.tsx`, Z2.7 OpenAPI) prior to running comparisons.
  - Defines **26 behavioral evidence requirements** (`25` analyzable in frontend `.ts`/`.tsx` + `1` backend C# `outside-frontend-scope`) across all 7 tasks. Each analyzable item specifies exact frozen file/line spans and required source code fragments (never satisfied by symbol presence or snippet count alone), distinguishing `complete`, `partial`, and `missing` coverage and attributing shortfalls cleanly into `analyzer-blind-spot`, `retrieval-miss`, `snippet-extraction-gap`, `budget-omitted`, or `snippets-not-requested`.
- **Tokenizers vs. live agent usage**: Local offline BPE token counts (`o200k_base` and `cl100k_base` via `gpt-tokenizer`) strictly measure serialized JSON payloads. They are kept separate from live Cursor or provider-billed agent token consumption.

---

## 3. Aggregate Benchmark Matrix (7 Tasks × 4 Budgets × 3 Strategies)

All **84** matrix cells (`7 tasks × 4 budgets × 3 strategies`) passed structural integrity validation (`0` violations) and budget enforcement (`0` violations) and reproduced identically across independent runs (`DETERMINISM_IDENTICAL = true`).

| Strategy | Budget | Disc MRR | P@10 | R@10 | Micro Snap R | Budget Ret | Ops Kept | Diags Kept | Mean Chars | Sum Chars | Sum `o200k` | Sum `cl100k` | Evid Complete / Partial / Missing | Unique / Overlap Lines | Snips Kept / Budget Omit | Median ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v2` | 8,000 | 0.398 | 0.380 | 0.330 | 0.3134 | 0.4155 | 7/20 | 1/3 | 7,723 | 54,059 | 15,203 | 15,111 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 3.782 |
| `v2` | 16,000 | 0.402 | 0.400 | 0.431 | 0.5522 | 0.6793 | 14/20 | 2/3 | 15,185 | 106,292 | 31,552 | 31,256 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 4.669 |
| `v2` | 32,000 | 0.402 | 0.400 | 0.431 | 0.9104 | 0.9627 | 20/20 | 3/3 | 27,259 | 190,816 | 57,899 | 57,268 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 6.339 |
| `v2` | 262,144 | 0.402 | 0.400 | 0.431 | 1.0000 | 1.0000 | 20/20 | 3/3 | 37,384 | 261,690 | 78,072 | 77,120 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 3.184 |
| `compact-metadata` | 8,000 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 6,246 | 43,722 | 15,122 | 14,743 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 1.805 |
| `compact-metadata` | 16,000 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 6,474 | 45,317 | **15,620** | **15,240** | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 1.826 |
| `compact-metadata` | 32,000 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 6,474 | 45,317 | 15,620 | 15,240 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 1.808 |
| `compact-metadata` | 262,144 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 6,475 | 45,324 | 15,620 | 15,240 | 0 / 0 / 26 | 0 / 0 | 0 / 0 | 1.799 |
| `compact-snippets` | 8,000 | 0.401 | 0.414 | 0.399 | 0.9552 | 0.9814 | 20/20 | 3/3 | 7,553 | 52,868 | 17,118 | 16,754 | **6 / 8 / 12** | 427 / 0 | 37 / 176 | 11.646 |
| `compact-snippets` | 16,000 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 13,879 | 97,153 | **30,314** | **29,787** | **11 / 9 / 6** | 1,388 / 0 | 96 / 117 | 15.140 |
| `compact-snippets` | 32,000 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 24,550 | 171,853 | 51,831 | 50,890 | **11 / 11 / 4** | 3,122 / 0 | 180 / 33 | 5.418 |
| `compact-snippets` | 262,144 | 0.401 | 0.414 | 0.399 | **1.0000** | **1.0000** | **20/20** | **3/3** | 31,866 | 223,062 | 67,076 | 65,807 | **12 / 10 / 4** | 4,196 / 0 | 213 / 0 | 5.521 |

### Fixed-Budget vs. Equivalent-Information Payload Comparison

| Comparison | Chars Delta | `o200k_base` Delta | `cl100k_base` Delta | Relevant Info Retained |
| --- | ---: | ---: | ---: | --- |
| **Fixed budget 16k**: `compact-metadata` vs `v2` | **-57.4%** (45,317 vs 106,292) | **-50.5%** (15,620 vs 31,552) | **-51.2%** (15,240 vs 31,256) | Compact: **100%** snap R, **20/20** ops, **3/3** diags vs v2: 55.2%, 14/20, 2/3 |
| **Fixed budget 16k**: `compact-snippets` vs `v2` | **-8.6%** (97,153 vs 106,292) | **-3.9%** (30,314 vs 31,552) | **-4.7%** (29,787 vs 31,256) | Compact+snips: **100%** snap R + **1,388** unique source lines (**11C/9P** evidence) in fewer tokens than v2 metadata-only |
| **Fixed budget 32k**: `compact-metadata` vs `v2` | **-76.3%** (45,317 vs 190,816) | **-73.0%** (15,620 vs 57,899) | **-73.4%** (15,240 vs 57,268) | Compact: **100%** snap R vs v2: 91.0% |
| **Equivalent relevant info (100% snap R, 20/20 ops, 3/3 diags)**: `compact-metadata@8k` vs `v2@262k` | **-83.3%** (43,722 vs 261,690) | **-80.6%** (15,122 vs 78,072) | **-80.9%** (14,743 vs 77,120) | Identical 100% relevant unit, op, and diagnostic retention |
| **Equivalent full-graph parity (uncapped)**: `compact-metadata@262k` vs `v2@262k` | **-82.7%** (45,324 vs 261,690) | **-80.0%** (15,620 vs 78,072) | **-80.2%** (15,240 vs 77,120) | 100% node, edge, op, and diagnostic parity |

---

## 4. Per-Task Results at 16,000 Characters (Primary Operating Point)

| Task | Strategy | Disc MRR | P@10 | R@10 | Rel Retained / Snap | Ops | Diags | Chars | `o200k` | `cl100k` | Evid C/P/M | Unique Lines | Snips Ret/Omit | Med ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `explore-search-pagination` | `v2` | 0.500 | 0.400 | 0.364 | 6/8 | 3/3 | 0/0 | 15,601 | 4,761 | 4,717 | 0/0/4 | 0 | 0/0 | 7.236 |
| `explore-search-pagination` | `compact-metadata` | 0.500 | 0.300 | 0.273 | **8/8** | 3/3 | 0/0 | 8,022 | 2,966 | 2,870 | 0/0/4 | 0 | 0/0 | 2.485 |
| `explore-search-pagination` | `compact-snippets` | 0.500 | 0.300 | 0.273 | **8/8** | 3/3 | 0/0 | 15,882 | 5,305 | 5,228 | 1/0/3 | 222 | 23/35 | 15.943 |
| `saved-bookmark-removal` | `v2` | 0.333 | 0.600 | 0.545 | 7/10 | 4/4 | 1/2 | 15,584 | 4,743 | 4,703 | 0/0/3 | 0 | 0/0 | 6.311 |
| `saved-bookmark-removal` | `compact-metadata` | 0.333 | 0.200 | 0.182 | **10/10** | 4/4 | **2/2** | 7,305 | 2,650 | 2,579 | 0/0/3 | 0 | 0/0 | 2.302 |
| `saved-bookmark-removal` | `compact-snippets` | 0.333 | 0.200 | 0.182 | **10/10** | 4/4 | **2/2** | 15,895 | 5,177 | 5,097 | **2/1/0** | 214 | 19/25 | 15.465 |
| `concurrent-mutation-rollback` | `v2` | 1.000 | 0.500 | 0.714 | 5/5 | 0/0 | 1/1 | 12,014 | 3,348 | 3,328 | 0/0/3 | 0 | 0/0 | 1.316 |
| `concurrent-mutation-rollback` | `compact-metadata` | 1.000 | 0.500 | 0.714 | 5/5 | 0/0 | 1/1 | 2,785 | 849 | 847 | 0/0/3 | 0 | 0/0 | 1.170 |
| `concurrent-mutation-rollback` | `compact-snippets` | 1.000 | 0.500 | 0.714 | 5/5 | 0/0 | 1/1 | 8,521 | 2,418 | 2,385 | **2/1/0** | 120 | 6/0 | 2.240 |
| `auth-cache-isolation` | `v2` | 0.500 | 0.400 | 0.444 | 5/7 | 1/1 | 0/0 | 15,656 | 4,508 | 4,442 | 0/0/3 | 0 | 0/0 | 4.669 |
| `auth-cache-isolation` | `compact-metadata` | 0.143 | 0.300 | 0.333 | **7/7** | 1/1 | 0/0 | 9,440 | 3,046 | 2,995 | 0/0/3 | 0 | 0/0 | 1.925 |
| `auth-cache-isolation` | `compact-snippets` | 0.143 | 0.300 | 0.333 | **7/7** | 1/1 | 0/0 | 15,165 | 4,581 | 4,490 | **1/1/1** | 239 | 10/22 | 15.140 |
| `reader-bookmark-sync` | `v2` | 0.167 | 0.400 | 0.444 | 6/8 | 3/3 | 0/0 | 15,894 | 4,894 | 4,859 | 0/0/3 | 0 | 0/0 | 3.599 |
| `reader-bookmark-sync` | `compact-metadata` | 0.167 | 0.500 | 0.556 | **8/8** | 3/3 | 0/0 | 4,635 | 1,547 | 1,511 | 0/0/3 | 0 | 0/0 | 1.487 |
| `reader-bookmark-sync` | `compact-snippets` | 0.167 | 0.500 | 0.556 | **8/8** | 3/3 | 0/0 | 10,403 | 3,156 | 3,074 | 0/3/0 | 120 | 10/0 | 3.498 |
| `api-contract-changes` | `v2` | 0.200 | 0.300 | 0.429 | 4/6 | 1/1 | 0/0 | 15,681 | 4,563 | 4,517 | 0/0/4 | 0 | 0/0 | 3.822 |
| `api-contract-changes` | `compact-metadata` | 0.167 | 0.300 | 0.429 | **6/6** | 1/1 | 0/0 | 5,503 | 1,819 | 1,781 | 0/0/4 | 0 | 0/0 | 1.423 |
| `api-contract-changes` | `compact-snippets` | 0.167 | 0.300 | 0.429 | **6/6** | 1/1 | 0/0 | 15,477 | 4,680 | 4,610 | **1/2/1** | 282 | 8/9 | 15.918 |
| `content-editor-editorial-flow` | `v2` | 0.111 | 0.200 | 0.077 | 4/23 | 2/8 | 0/0 | 15,862 | 4,735 | 4,690 | 0/0/6 | 0 | 0/0 | 4.992 |
| `content-editor-editorial-flow` | `compact-metadata` | 0.500 | 0.800 | 0.308 | **23/23** | **8/8** | 0/0 | 7,627 | 2,743 | 2,657 | 0/0/6 | 0 | 0/0 | 1.826 |
| `content-editor-editorial-flow` | `compact-snippets` | 0.500 | 0.800 | 0.308 | **23/23** | **8/8** | 0/0 | 15,810 | 4,997 | 4,903 | **4/1/1** | 191 | 20/26 | 10.989 |

---

## 5. Per-Task Improvements, Regressions, and Metadata Displacement

### Major Improvements (Compact vs. `v2` at 16,000 chars)

- **`content-editor-editorial-flow`**: `v2@16k` lost **19 of 23** snapshot-present relevant units and **6 of 8** API operations (`4/23` units, `2/8` ops in `4,735` o200k tokens). `compact-metadata@16k` retains **23/23 (100%)** units and **8/8 (100%)** operations in `2,743` o200k tokens (`-42.1%` tokens). `compact-snippets@16k` retains **23/23** units, **8/8** operations, AND **4/6 complete + 1/6 partial** behavioral evidence items (`persist`, `toContentInput`, `publicationBlock`, `editorialActions`) in `4,997` o200k tokens.
- **`saved-bookmark-removal`**: `v2@16k` dropped 3 relevant units and 1/2 diagnostics (`7/10`, `1/2` diags); `compact-metadata@16k` retains **10/10** and **2/2** diags in `2,650` o200k tokens (`-44.1%`); `compact-snippets@16k` retains **10/10**, **2/2** diags, and **2/3 complete + 1/3 partial** behavioral evidence (`runRemoval`, `takePagedItem`/`restorePagedItem`).
- **`explore-search-pagination`, `auth-cache-isolation`, `reader-bookmark-sync`, `api-contract-changes`**: Every task moves from partial retention under `v2@16k` (`6/8`, `5/7`, `6/8`, `4/6`) to **100% snapshot retention** under both `compact-metadata@16k` and `compact-snippets@16k`, with `compact-metadata` using `32%–68%` fewer serialized `o200k_base` tokens per task.

### Regressions, Trade-offs, and Metadata Displacement (Reported Explicitly)

1. **Metadata displacement by snippets at 8,000 chars (`content-editor-editorial-flow` only)**:
   - Because `ContentEditorPage`'s compact metadata alone requires `7,626` chars, enabling `includeSnippets: true` at `8,000` chars causes `buildCompactDropPlan` (Phase 7 drops `d >= 2` behavioral symbols before Phase 9 drops core API snippets) to displace **3 relevant helper symbols**: `ContentEditorPage.tsx#mapSourceLinks`, `contentForm.ts#toContentInput`, and `contentForm.ts#toSourceLinkInput` (`20/23` vs `23/23`, aggregate `MicroSnapR` `0.9552` vs `1.0000`) while retaining all `8/8` API operations and the `persist()` snippet.
   - **At 16,000, 32,000, and 262,144 chars, snippets displaced ZERO relevant metadata across all 7 tasks (`0` budget drops).**
2. **Eval-harness top-10 tie-break ordering shifts (`P@10`, `R@10`, `DiscMRR`)**:
   - Because compact envelopes group symbols by `files[]` and `operations[]` rather than a single flat `nodes[]` array, the eval harness reconstructs a canonical ranked list ordered by `(isSeed, distance, typeOrder, canonicalId)` (`API_OPERATION < API_CALL < ... < FUNCTION < REACT_COMPONENT`), whereas `v2` orders equal-distance nodes alphabetically by canonical ID (`component:` before `function:`).
   - This boosted top-10 metrics on `content-editor-editorial-flow` (`DiscMRR 0.111 → 0.500`, `P@10 0.200 → 0.800`) and `reader-bookmark-sync` (`P@10 0.400 → 0.500`), while lowering top-10 metrics on `auth-cache-isolation` (`DiscMRR 0.500 → 0.143`) and `saved-bookmark-removal` (`P@10 0.600 → 0.200`) despite **100% full-envelope snapshot recall** on both tasks.
3. **Assembly latency for `compact-snippets`**:
   - Median assembly latency is `1.8 ms` for `compact-metadata` (faster than `v2`'s `4.7 ms` at 16k), rising to `15.1 ms` at 16k for `compact-snippets` due to per-call bounded disk reads, SHA-256 freshness hashing, full-file redaction, and budget search over larger action lists — still well within interactive MCP tool budgets.

---

## 6. Behavioral Evidence Coverage & Disjoint Attribution

All `compact-snippets` runs recorded **0 duplicate/overlapping lines**, **0 missing**, **0 stale**, **0 rejected**, **0 redacted**, and **0 unavailable** snippets across the frozen Synprivx workspace.

| Strategy & Budget | Complete | Partial | Missing | Analyzable Complete Rate | Spans (C / P / Total) | Analyzer Blind Spot | Retrieval Miss | Snippet Extraction Gap | Budget Omitted |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v2` (all budgets) | 0/26 | 0 | 26 | 0.0% | 0 / 0 / 28 | 1 | 0 | 0 | 0 *(25 not requested)* |
| `compact-metadata` (all budgets) | 0/26 | 0 | 26 | 0.0% | 0 / 0 / 28 | 1 | 0 | 0 | 0 *(25 not requested)* |
| `compact-snippets` @ 8k | 6/26 | 8 | 12 | 24.0% | 6 / 10 / 28 | 1 | 0 | 11 | 8 |
| `compact-snippets` @ 16k | 11/26 | 9 | 6 | 44.0% | 12 / 9 / 28 | 1 | 0 | 12 | 2 |
| `compact-snippets` @ 32k | 11/26 | 11 | 4 | 44.0% | 13 / 11 / 28 | 1 | 0 | 13 | 1 |
| `compact-snippets` @ 262k | 12/26 | 10 | 4 | 48.0% | 14 / 10 / 28 | 1 | 0 | 13 | 0 |

### Where Snippets Fail to Provide Complete Evidence (Root-Cause Breakdown)

- **Analyzer blind spots (`1/26`)**:
  - `ev-contract-backend-handler` (`api-contract-changes`): ASP.NET `BookmarkEndpoints.cs` — outside frontend TypeScript scope.
- **Graph retrieval misses (`0/26`)**:
  - Every analyzable evidence owner was successfully retrieved by static graph traversal.
- **Snippet extraction gaps (`13/26` even uncapped: `3` missing + `10` partial)**:
  - **Oversized monolithic components (`> 60` lines) with non-API inline logic**:
    - `explore-search-pagination` (`ExplorePage`, 499 lines): `ev-explore-debounce`, `ev-explore-two-char-rule`, and `ev-explore-kategorija-param` are **3 missing items** because they live inside top-level `useEffect`/variable code of a >60-line seed component rather than in a named child function or within ±5 lines of a static `API_CALL`.
    - `content-editor-editorial-flow` (`ContentEditorPage`, 653 lines): `ev-editor-dynamic-transitions` (`/api/admin/content/${id}/${action.path}`) has no static `API_CALL` node due to the dynamic template segment and is only partially reached at 32k/262k via surrounding child spans.
  - **Per-snippet size caps (`MAX_SNIPPET_LINES = 60`, `MAX_SNIPPET_CHARS = 2400`) & interval overlap deduplication**:
    - `saved-bookmark-removal` (`ev-saved-inactive-tab-gating`), `concurrent-mutation-rollback` (`ev-rollback-captured-userid`), `reader-bookmark-sync` (`ev-reader-content-sync`, `ev-reader-idea-sync`), and `api-contract-changes` (`ev-contract-bookmark-button`, `ev-contract-saved-delete`) are **partial** because either two nearby ±5-line callsite windows overlapped and the second was deduplicated, or a non-seed >60-line component hit the 2,400-char / 60-line cap mid-body.
  - **Multi-function boundary gaps**:
    - `ev-reader-detail-api` (`publicContent.ts:57-63`), `ev-auth-store-transitions` (`stores/auth.ts:17-51`), and `ev-editor-form-generation-guard` (`ContentEditorPage.tsx:167-206`) are marked **partial** under strict line-span checking because individual extracted functions omit blank/sibling lines between declarations (`publicContent.ts:60`, `ContentEditorPage.tsx:200`, or overlapping Zustand store action spans).
- **Budget omissions at 16k vs. uncapped (`2/26`)**:
  - Only `ev-auth-userid-cache-keys` (`auth-cache-isolation`) and `ev-editor-dynamic-transitions` (`content-editor-editorial-flow`) were downgraded strictly by the 16k budget.

---

## 7. Acceptance Criteria Check

| Criterion | Status | Measured Result |
| --- | --- | --- |
| Zero invalid references or budget violations | **PASS** | `0/84` integrity violations, `0/84` budget violations |
| Deterministic results | **PASS** | Independent re-run byte-identical on all metrics and aggregates |
| No regressions in existing `v2` evaluations | **PASS** | Historical `synprivx-f6-2-v1` `v2` metrics match F6.3 baseline verbatim (`35,265` mean chars / `10,476` mean `o200k` uncapped) |
| Compact metadata retains `>=` relevant snapshot & contract coverage at 16k | **PASS** | `MicroSnapR` **1.0000 vs 0.5522**; Ops **20/20 vs 14/20**; Diags **3/3 vs 2/3** (no exceptions) |
| Target `>= 40%` fewer aggregate serialized tokens for compact metadata at 16k vs `v2` | **PASS** | **`-50.5%` `o200k_base`** (`15,620` vs `31,552`) and **`-51.2%` `cl100k_base`** (`15,240` vs `31,256`) |
| Compact with snippets demonstrates measurable behavioral evidence coverage | **PASS** | At 16k: **11/26 complete + 9/26 partial (76.9% any, 44.0% analyzable complete)**, `1,388` unique lines, `0` duplicates |
| Report tasks where snippets displace metadata or miss evidence | **PASS** | Disclosed above (`content-editor-editorial-flow` 3 helpers displaced at 8k only; 13 extraction gaps + 1 backend blind spot documented) |
| Preserve source freshness, safety, and traceability | **PASS** | Exact AST-byte SHA-256 hashing, `O_NOFOLLOW | O_NONBLOCK`, bounded reads, cross-boundary PEM redaction; `0` stale/rejected/missing on frozen Synprivx |

---

## 8. Recommended Default Context Budgets & Readiness for F6.3d.6

### Recommended Budgets for the Future Live Experiment

- **Compact metadata-only (`format: "compact"`, `includeSnippets: false`)**:
  - **Recommended default: `12,000`–`16,000` chars** (`16,000` matches existing MCP default while consuming only `~6,474` mean chars / `~2,231` mean `o200k` tokens on Synprivx because every task fits uncapped well below 10k; `8,000` also retained `100%` of relevant metadata across all 7 tasks with only `2` tasks mildly trimming peripheral UI leaves).
- **Compact with source snippets (`format: "compact"`, `includeSnippets: true`)**:
  - **Recommended default: `16,000` chars** (sweet spot: **0 relevant metadata displaced across all 7 tasks**, **100% snapshot/op/diagnostic retention**, **11/26 complete + 9/26 partial behavioral evidence**, **-3.9% fewer `o200k` tokens than `v2@16k` metadata-only**).
  - **Avoid `8,000` chars when `includeSnippets: true`** on large pages like `ContentEditorPage`: 8k causes snippets to displace 3 relevant helper symbols and drops 8 behavioral evidence items.
  - **Use `24,000`–`32,000` chars only when explicitly inspecting deep cross-file snippet flows** (`32k` adds `1,734` unique lines for only `+2` partial evidence items over `16k`, so `16k` has substantially better signal-per-token).

### Readiness for F6.3d.6 (Skill Optimization)

**READY** for F6.3d.6 after approval, with clear operational guidance for skills:
1. Default MCP retrieval in skills to `format: "compact"` (`includeSnippets: false`) at `16,000` chars for navigation, dependency impact, and contract verification (`-50.5%` serialized `o200k` tokens with `100%` relevant graph/contract retention).
2. Enable `includeSnippets: true` at `16,000` chars when the task requires reading implementation/mutation/validation logic inside extracted functions and API callers — reducing follow-up `Read` calls without exceeding the `v2@16k` token envelope.
3. Teach skills explicitly that **monolithic components (`> 60` lines) with inline hooks/state (e.g., `ExplorePage` debounce/query rules) and dynamic URL templates (`ContentEditorPage` transitions)** may still require a targeted `Read` of those specific line ranges — never assume snippets cover inline top-level component logic when `status` is `callsite-window` or `truncated-lines` or when a large component has no full-body snippet.
