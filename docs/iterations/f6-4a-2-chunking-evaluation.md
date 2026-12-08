# F6.4a.2 — AST Chunking Evaluation and Hardening

**Date:** 2026-11-26  
**Dataset:** `synprivx-f6-3d-v2` (`SYNPRIVX_COMPACT_EVAL_DATASET`, version `2.0.0`, 7 tasks, 26 behavioral evidence requirements — preserved unchanged)  
**Subject Repository:** Frozen `synprivx` at commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (read-only; zero source or Skill changes)  
**Machine-readable artifact:** `docs/iterations/f6-4a-2-chunking-evaluation.json`

> **Scope note:** This evaluation measures **AST chunk availability, span/text integrity, safety properties, and extraction latency** only. Chunk availability in the extracted index is a prerequisite for retrieval and does **not** measure future BM25, embedding, or hybrid retrieval ranking quality.

---

## 1. Executive Summary (Before vs. After Hardening)

| Metric | F6.4a.1 (Before) | F6.4a.2 (After) | Delta |
| --- | ---: | ---: | ---: |
| Frontend files analyzed | 48 | 48 | 0 |
| Files materialized with chunks (3 type-only files yield 0) | 45 | 45 | 0 |
| Files skipped / issues (`stale`, `rejected-*`, `unavailable`) | 0 | 0 | 0 |
| Total chunks | 321 | 333 | +12 |
| `complete` chunks | 299 | 311 | +12 |
| `decomposed-header` chunks | 19 | 22 | +3 |
| **`truncated-oversized` chunks** | **3** | **0** | **-3** |
| Unique lines covered (across 45 materialized files / 5,508 lines) | 4,716 (85.62%) | 4,735 (85.97%) | +19 (+0.35 pp) |
| Duplicate lines / duplicate line ratio | 0 (`0.00%`) | 0 (`0.00%`) | 0 |
| Exact `(line, column)` span-to-text mismatches (all chunks) | — (line-sliced) | **0 / 333** | Column-exact |
| Dangling parent / child chunk links | 0 / 0 | 0 / 0 | 0 |
| Analyzable evidence requirements complete (`synprivx-f6-3d-v2`) | 25 / 25 (100%) | 25 / 25 (100%) | 0 |
| Analyzable required code fragments found | 70 / 70 (100%) | 70 / 70 (100%) | 0 |
| Out-of-scope evidence requirements (backend C#) | 1 / 26 | 1 / 26 | Unchanged |
| Chunks with any attached graph node | 202 (62.93%) | 202 (60.66%) | 0 nodes lost; +12 JSX/control-flow leaf chunks |
| Chunks with `API_CALL` & linked `API_OPERATION` nodes | 38 / 38 | 38 / 38 | 0 |
| Total index tokens (`o200k_base` / `cl100k_base`) | 47,700 / 47,527 | 47,658 / 47,490 | -42 / -37 |

---

## 2. Chunk Availability Across All 7 Tasks & 26 Behavioral Evidence Requirements

Every frontend-analyzable evidence requirement (`scope: "analyzable"`, 25 of 26 requirements) and every required code fragment (70 / 70) is completely available in the AST chunk index. The single missing requirement (`api-contract-changes`, 1 backend C# requirement) has `scope: "outside-frontend-scope"` and is an analyzer scope boundary, **not** a frontend chunking failure.

| Task ID | Total Reqs | Analyzable Complete | Analyzable Partial | Analyzable Missing | Out-of-Scope (Backend C#) | Required Fragments Found | Target Span Line Coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `explore-search-pagination` | 4 | 4 / 4 | 0 | 0 | 0 | 10 / 10 | 49 / 49 (100.0%) |
| `saved-bookmark-removal` | 3 | 3 / 3 | 0 | 0 | 0 | 10 / 10 | 92 / 92 (100.0%) |
| `concurrent-mutation-rollback` | 3 | 3 / 3 | 0 | 0 | 0 | 7 / 7 | 42 / 42 (100.0%) |
| `auth-cache-isolation` | 3 | 3 / 3 | 0 | 0 | 0 | 9 / 9 | 59 / 59 (100.0%) |
| `reader-bookmark-sync` | 3 | 3 / 3 | 0 | 0 | 0 | 8 / 8 | 60 / 61 (98.4%)* |
| `api-contract-changes` | 4 | 3 / 3 | 0 | 0 | 1 | 6 / 6 | 30 / 30 (100.0%) |
| `content-editor-editorial-flow` | 6 | 6 / 6 | 0 | 0 | 0 | 20 / 20 | 122 / 123 (99.2%)* |
| **Aggregate** | **26** | **25 / 25** | **0** | **0** | **1** | **70 / 70** | **454 / 456 (99.6%)** |

\* The 2 uncovered lines out of 456 target-span lines are blank separator lines between two adjacent complete functions (`apps/web/src/api/publicContent.ts:60` between lines `57-59` and `61-63`; `apps/web/src/features/admin/ContentEditorPage.tsx:200` between `beginPersist` `196-199` and `acceptSaved` `201-206`). Zero non-empty code lines inside any analyzable evidence span are uncovered.

### Project-Wide Chunk Size, Token, and Safety Distributions (After Hardening, 333 Chunks)

- **Chunk kinds**: `function` (86), `component` (73), `jsx-action-block` (40), `variable` (38), `jsx-section` (27), `query-config` (17), `mutation-config` (17), `control-flow` (14), `effect` (7), `validation-schema` (6), `hook` (5), `callback` (3).
- **Lines per chunk**: min `1`, p50 `9`, mean `14.2`, p90 `34`, max `57`.
- **Chars per chunk**: min `10`, p50 `336`, mean `548.1`, p90 `1,528`, max `2,349` (total `182,519`).
- **Tokens (`o200k_base`)**: min `4`, p50 `89`, mean `143.1`, p90 `362`, max `650` (total `47,658`).
- **Tokens (`cl100k_base`)**: min `4`, p50 `90`, mean `142.6`, p90 `361`, max `638` (total `47,490`).
- **Safety / status counters**: `truncated-oversized`: `0`, `redacted`: `0`, `stale`: `0`, `rejected-path`: `0`, `rejected-sensitive`: `0`, `rejected-binary`: `0`, `rejected-size-limit`: `0`, `unavailable`: `0`.
- **Graph node linkage**: `202 / 333` chunks (`60.66%`) carry attached graph node IDs (`201` with symbol nodes, `38` with `API_CALL` nodes, `38` with linked `API_OPERATION` nodes). The remaining `131` chunks are inline JSX blocks, control-flow headers, effects, validation schemas, and local variable groups that have no standalone symbol node in graph schema `1.1.0`—they remain linked to their owning symbol chunk via `parentChunkId`.

---

## 3. JSX Hardening (Before vs. After)

### 3.1 Conditional Wrapper Attributes
Added `CONDITIONAL_WRAPPER_JSX_ATTRS` (`disabled`, `hidden`, `readOnly`, `aria-disabled`, `inert`) in `packages/react-analyzer/src/chunks.ts`. When descending into an oversized JSX container whose opening tag sits on lines strictly preceding its first child, opening tags with interactive handlers emit `'jsx-action-block'` and opening tags with conditional wrapper attributes emit `'jsx-section'`.

- **Synprivx verification (`ContentEditorPage.tsx:355`)**:
  - *Before*: Line 355 (`<fieldset disabled={!actions.canEdit || busy} className="space-y-5 disabled:opacity-70">`) was skipped during container descent.
  - *After*: Preserved verbatim as a complete `jsx-section` chunk (`355:7-355:94`) with `parentChunkId` pointing to `ContentEditorPage`.

### 3.2 Oversized JSX Ternaries (`StudioPage`, `SavedPage`, `ExplorePage`)
Implemented `tryDecomposeOversizedJsxConditional` in `packages/react-analyzer/src/chunks.ts`:
- Evaluates both `whenTrue` and `whenFalse` branches, ignoring only trivial null/boolean/empty-string literals (`null`, `undefined`, `false`, `true`, `""`).
- Requires strict safety preconditions: every substantive branch must begin on a strictly later line than the condition header, multiple substantive branches must occupy strictly disjoint lines, and the condition header itself must fit within configured chunk bounds.
- When preconditions hold: emits a `'control-flow'` `decomposed-header` chunk for the condition opening line(s) (`originalSpan` recording the full ternary span), and emits/recursively decomposes **every** substantive branch as child chunks with `parentChunkId` linked to the condition header.
- When preconditions do not hold (e.g., an oversized single-line ternary): fails closed to explicit `completeness: 'truncated-oversized'` with `originalSpan` preserved—never discarding a branch or implying runtime execution.

| File | Ternary Span | Before (F6.4a.1) | After (F6.4a.2) |
| --- | --- | --- | --- |
| `StudioPage.tsx` | `107:7-161:15` (`{draft ? <section>...</section> : null}`) | `truncated-oversized` (`107-156`; dropped `<Button onClick={() => save.mutate()}>` at line 157) | `control-flow` header (`107:7-107:16`) + **4 complete children** (`109-159`), including save button |
| `SavedPage.tsx` | `107:7-175:8` (`{view === "content" ? <Library .../> : <Library .../>}`) | `truncated-oversized` (`107-159`; dropped `IdeaBookmarkCard` & `removeIdea.mutateAsync` at lines 160–174) | `control-flow` header (`107:7-107:29`) + **2 complete branch children** (`108-144` and `146-174`), preserving both branches |
| `ExplorePage.tsx` | `306:7-370:8` (`{shortQuery ? null : <>...</>}`) | `truncated-oversized` (`306-365`; dropped tail of `<Results ... />` props at lines 366–368) | `control-flow` header (`306:7-306:28`) + **5 complete children** (`308-368`), preserving full `<Results>` |

---

## 4. Chunk Integrity & Redaction Audit

During Section 3 verification, four concrete integrity improvements were identified and fixed:

1. **Exact `(line, column)` slicing (`packages/core/src/chunks.ts`)**: `sliceSpanLinesWithRedaction` now slices exact `startColumn`/`endColumn` bounds on `startLine` and `endLine` while preserving full-file multiline PEM redaction (`[redacted-private-key]`) across chunk boundaries. Same-line declarations (e.g., `export function first() { ... } export function second() { ... }`) now extract exact, non-overlapping text and update `span.endColumn` accurately on single-line oversized truncation. Verified **0 / 333** exact span-to-text mismatches across Synprivx.
2. **UTF-8 BOM column alignment (`packages/react-analyzer/src/project.ts`)**: Previously, `openFrontendProject` hashed raw bytes and passed `rawBytes.toString('utf8')` (preserving `\uFEFF`) to `ts-morph`, causing line 1 column offsets to shift `+1` relative to `TextDecoder('utf-8')` in `createProjectSourceProvider` (which strips leading UTF-8 BOM). `openFrontendProject` now hashes exact raw bytes for `fileHashes` and strips a leading `\uFEFF` before passing source text to `ts-morph`, aligning line 1 columns 1:1 with `createProjectSourceProvider`.
3. **Column-aware graph attachment (`packages/react-analyzer/src/chunks.ts` & `packages/core/src/chunks.ts`)**: Both `attachStructureNodes` and `attachSnapshotNodes` now validate `(line, column)` against chunk spans so same-line sibling declarations never cross-attach each other's graph nodes.
4. **Zero raw sensitive source exposure through descriptors or issues**:
   - `safeExpressionSummary` and `declarationName` in `packages/react-analyzer/src/chunks.ts` summarize only AST identifiers, property chains, and operators—never copying string/template literal contents or destructuring default-value literals into `symbolName` or `id`.
   - `materializeSourceChunks` sanitizes `SourceChunkIssue.file` via `redactSourcePath` and `SourceChunkIssue.reason` via `redactSourceText` so rejected sensitive filenames (such as `.env`) are never echoed verbatim.
   - Reviewed shared redaction refactor (`packages/core/src/redact.ts` ← `packages/context/src/redact.ts`): all patterns, order, `redactedMask`, `redactedCount`, `redactContextText`, and `redactContextPath` behaviors are preserved identically, verified by all existing `@fssync/context` tests plus new chunk redaction tests.

---

## 5. Repeated Performance Evaluation (Warmup + Interleaved Runs)

Measured on frozen Synprivx (`48` frontend files, `45` materialized, `333` chunks, `47,658` `o200k_base` / `47,490` `cl100k_base` tokens) using **2 warmup runs** (discarded) followed by **7 interleaved measured runs** per mode (`without -> with -> full` in each round):

| Mode | Warmup Runs | Measured Runs | Min (ms) | Median (ms) | Mean (ms) | p95 (ms) | Max (ms) | Median Delta vs. Structure-Only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `analyzeStructure` (no chunks) | 2 | 7 | 2,773.18 | 2,994.20 | 2,976.41 | 3,115.41 | 3,115.41 | baseline |
| `analyzeStructure({ includeChunks: true })` | 2 | 7 | 2,661.18 | 3,170.14 | 3,064.05 | 3,346.89 | 3,346.89 | +175.94 ms (+5.9%) |
| `extractProjectSourceChunks` (full safe materialization + redaction + hashing + graph attachment) | 2 | 7 | 3,022.86 | 3,456.26 | 3,374.14 | 3,679.67 | 3,679.67 | +462.06 ms (+15.4%) |

- Single-pass AST chunk extraction adds modest overhead (~5.9% median / ~2.9% mean) on top of `analyzeStructure`, avoiding a second TypeScript parse pass.
- Full safe materialization (re-reading via `createProjectSourceProvider` with `O_NOFOLLOW`, SHA-256 freshness verification, full-file redaction, per-chunk SHA-256 `contentHash`, and `ProjectGraphSnapshot` attachment) adds ~462 ms median across 45 files (~10 ms/file).

---

## 6. Changed Files & Verification Gates

### Changed Files in F6.4a.2
- `packages/react-analyzer/src/project.ts` — Strip leading UTF-8 BOM before creating `ts-morph` `SourceFile` while keeping raw-byte SHA-256 hashing in `fileHashesByPath`.
- `packages/react-analyzer/src/chunks.ts` — Preserve `CONDITIONAL_WRAPPER_JSX_ATTRS`, safely decompose oversized JSX ternaries with condition-header parent linkage, enforce exact column-aware span sizing and structure-node attachment, and prevent raw string literals from leaking into `symbolName` or `id`.
- `packages/core/src/chunks.ts` — Exact `(line, column)` span slicing with full-file multiline PEM preservation, accurate single-line truncation `endColumn`, column-aware snapshot graph node attachment, and redacted issue paths/reasons.
- `packages/react-analyzer/src/chunks.test.ts` — Regression tests for conditional wrapper attributes, safe & unsafe oversized JSX ternaries, and zero secret leakage in descriptors.
- `packages/core/src/chunks.test.ts` — Integrity tests for CRLF, UTF-8 BOM, Unicode, same-line declarations, column-exact graph attachment, single-line oversized bounds, bidirectional parent/child integrity, and redacted sensitive issue paths.
- `docs/iterations/f6-4a-2-chunking-evaluation.json` — Complete machine-readable before/after evaluation and interleaved latency benchmark artifact.
- `docs/iterations/f6-4a-2-chunking-evaluation.md` — This report.

### Quality Gates
- `pnpm build`: **PASS**
- `pnpm test`: **PASS** (`25 / 25` test files, `285 / 285` tests)
- `pnpm lint`: **PASS** (0 errors, 0 warnings)
- `pnpm typecheck`: **PASS**

---

## 7. Remaining Limitations & Readiness for F6.4a.3 (Graph Integration)

### Remaining Limitations
1. **Unsafe single-line oversized JSX ternaries**: Multi-branch ternaries where a substantive branch shares a line with the condition or with the alternate branch cannot be cleanly separated without overlap and remain explicitly marked `'truncated-oversized'` with `originalSpan`.
2. **Backend / non-TS files**: Out of scope for `@fssync/react-analyzer` (1 backend C# evidence requirement in `api-contract-changes` remains properly attributed to `outside-frontend-scope`).
3. **Top-level type-only files**: Pure `type`/`interface` files (3 of 48 Synprivx files) produce 0 behavioral chunks; if future tasks need pure DTO type definitions, opt-in type-declaration chunking can be added cleanly later.
4. **Line-sensitive chunk IDs**: Inserting lines above an unchanged chunk shifts its span-based `id`; incremental indexers should match unchanged chunks across edits via `(file, kind, symbolName, enclosingSymbol, contentHash)`.
5. **`analysisOmissions` priority**: Deliberately unchanged in F6.4a.2; tracked as a separate integration improvement.

### Readiness for F6.4a.3 (Graph Integration)
**READY.** Every precondition for deterministic graph integration is verified:
- **100%** of analyzable frontend evidence (`25 / 25` requirements, `70 / 70` fragments) is available in the chunk index with **0** truncated chunks and **0** duplicate lines on Synprivx.
- **0** exact `(line, column)` span mismatches and **0** dangling parent/child links across all 333 Synprivx chunks.
- `202` chunks already carry direct symbol/`API_CALL`/`API_OPERATION` graph node IDs, and the remaining `131` inline JSX/control-flow/effect/schema/variable chunks carry exact `parentChunkId` links back to their owning symbol chunk—providing clean, deterministic bidirectional bridges between graph nodes and fine-grained AST chunks without altering graph schema `1.1.0` or MCP contracts.
