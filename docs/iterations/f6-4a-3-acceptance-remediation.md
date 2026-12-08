# F6.4a.3 — Acceptance Remediation Report

- **Date:** 2026-11-26
- **Scope:** Offline F6.4a.3 remediation (`@fssync/core`, `@fssync/context`, `@fssync/eval`) addressing confirmed blockers from the independent acceptance review.
- **Preserved Historical Artifacts (Unmodified):**
  - `docs/iterations/f6-4a-3-graph-chunk-integration.md` (restored to baseline; errata recorded below)
  - `docs/iterations/f6-4a-3-graph-chunk-evaluation.json` (historical 112-run benchmark JSON preserved verbatim)
  - `packages/eval/src/dataset.ts` (`synprivx-f6-3d-v2` unmodified)
  - `apps/mcp-server/**` and `packages/context/src/compact.ts` (production retrieval and schemas untouched)
- **F6.4b Status:** **NOT APPROVED** (no BM25, embeddings, or F6.4b changes introduced).
- **Remediation Acceptance Status:** **PARTIAL** (all code, validation, test, and offline provenance/CLI blockers addressed and locally verified; live frozen-Synprivx re-execution, benchmark-time Synprivx cleanliness, and historical F6.4a.2 git diff isolation remain unavailable in this isolated workspace).

---

## 1. Remediated Defects

1. **Hard minimum-budget overflow (`packages/context/src/chunk-retrieval.ts`)**
   - `retrieveGraphAssistedChunks` now seals the minimum seed metadata skeleton after Phase 1 and throws a deterministic `TaskContextError` if it cannot fit within `characterBudget` or `maxUtf8Bytes`, instead of silently returning an oversized envelope.
2. **Phase 2 JSON-escaping estimate drift (`packages/context/src/chunk-retrieval.ts`)**
   - Replaced the optimistic byte estimate and LIFO unwinding loop with exact sealed-envelope verification per plausible candidate (including JSON escaping and self-reported `serializedCharacters` / `utf8Bytes` fields). Rejecting an oversized escaped candidate never prevents a smaller subsequent candidate from being retained.
3. **Distinct `characterBudget` (UTF-16) vs. optional `maxUtf8Bytes` (UTF-8) (`packages/context/src/chunk-retrieval.ts`)**
   - `characterBudget` is defined and enforced strictly in UTF-16 code units (`serialized.length`), matching production `compact.ts`.
   - Added optional independent `maxUtf8Bytes?: number` to `ExperimentalChunkRetrievalOptions`, `ExperimentalGraphChunkEnvelope['retrieval']`, and `ValidateExperimentalChunkEnvelopeOptions`. Both assembler and `validateExperimentalChunkEnvelope` enforce `characterBudget` and `maxUtf8Bytes` distinctly and consistently.
4. **Graph-chunk index ownership ambiguity, asymmetry, and parent cycles (`packages/core/src/chunk-graph-index.ts`)**
   - Added `DTO` and `TEST` to `SYMBOL_NODE_TYPES` so all non-module/non-call/non-operation symbol `GraphNode['type']` values participate in `ambiguousOwnership`.
   - Added explicit `InvalidChunkReferenceReason` (`'missing' | 'self-reference' | 'asymmetric-parent' | 'asymmetric-child' | 'parent-cycle'`) on `InvalidChunkReference`.
   - Enforced one canonical symmetric parent/child hierarchy policy: `parentByChunkId` is the canonical upward link and `childrenByChunkId` is its exact symmetric inverse (`childrenByChunkId.get(P).includes(C) <==> parentByChunkId.get(C) === P`). One-way child declarations are flagged as `asymmetric-child` and excluded; one-way parent links are flagged as `asymmetric-parent` and reflected symmetrically; multi-node parent cycles are flagged as `parent-cycle` while traversal remains cycle-safe.
5. **Symmetric `p` / `ch` chunk references in experimental envelopes (`packages/context/src/chunk-retrieval.ts`)**
   - `buildEnvelope` now sources `p` and `ch` from `index.parentByChunkId` and `index.childrenByChunkId`, restricted to retained chunks (no dangling refs when only one endpoint is retained).
   - `validateExperimentalChunkEnvelope` now validates mutual `p` / `ch` symmetry across all retained chunks.
6. **Missing-Synprivx silent no-op test (`packages/core/src/chunk-graph-index.test.ts`)**
   - Replaced the silent early `return` with `it.skipIf(!hasSynprivxFixture)` (supporting `FSSYNC_SYNPRIVX_ROOT` or `/home/devuser/Desktop/example-eval-app`) so Vitest visibly reports `1 skipped` when the external fixture is absent.
7. **Evaluation wrapper `decomposed-header` classification (`packages/eval/src/chunk-strategy.ts`, `packages/eval/src/types.ts`)**
   - Added `EvalSnippetCompleteness = SnippetCompleteness | 'decomposed-header'` in `@fssync/eval` (without altering production `@fssync/context` types) and preserved `'decomposed-header'` in `createGraphAssistedChunkStrategy`.
8. **Reproducible offline evaluation CLI & before/snapshot/after provenance (`packages/eval/src/cli.ts`, `packages/eval/src/runner.ts`, `packages/eval/src/report.ts`, `packages/eval/src/types.ts`, `packages/core/src/index.ts`)**
   - Added `'experimental-graph-chunks'` support to `packages/eval/src/cli.ts` (`--strategies`) and `runProjectBenchmark` (`strategyKeys`).
   - Re-exported `listFrontendFiles` from `@fssync/core` and used the scanner's exact file-selection rules to capture the full eligible frontend file manifest and SHA-256 fingerprint **before** graph construction (`frontendContentFingerprint`) and **after** benchmark execution (`frontendContentFingerprintAfter`), and compared both against `snapshot.fileHashes` (`snapshotContentFingerprint`) as well as before/after `gitBefore`/`gitAfter`, `configSha256Before`/`After`, and `openapiSha256Before`/`After`.
   - Any added, removed, or modified eligible frontend file (even when Git metadata is unavailable), snapshot mismatch, config/OpenAPI change, or Git state change populates `changedDuringRun`, sets `inputsStableDuringRun: false` and `provenanceVerified: false`, and throws when `failOnInputDrift: true`.
   - Added explicit `gitAvailable: boolean` on `RepoGitProvenance` so unavailable Git metadata (`gitAvailable: false`, `workingTreeClean: null`, `gitHead: null`, `gitStatusShort: null`) is never conflated with a clean Git working tree.
   - Resolved `scannerRepo` from the scanner package/repository location via `import.meta.url` (`resolvedFrom: 'scanner-package-location'`) instead of `process.cwd()`, and made the regression test portable across both Git and non-Git environments.

Reproducible offline evaluation command:

```bash
node packages/eval/dist/cli.js \
  --project <target-project-root> \
  --dataset compact-v2 \
  --strategies v2,compact-metadata,compact-snippets,experimental-graph-chunks \
  --dual-tokenizers \
  --output-json <new-artifact.json> \
  --output-md <new-report.md>
```

---

## 2. Errata & Qualifications for Historical `docs/iterations/f6-4a-3-graph-chunk-integration.md`

The historical report `docs/iterations/f6-4a-3-graph-chunk-integration.md` is preserved unmodified as historical evidence. The following corrections apply to it:

1. **Enclosing-symbol lookup signature:** The implemented API is 2-arity `getChunksByEnclosingSymbol(file: string, enclosingSymbol: string)` backed by `${file}#${enclosingSymbol}` keys; unqualified symbol-name lookups are not supported.
2. **Tokenizer version:** The historical JSON artifact (`docs/iterations/f6-4a-3-graph-chunk-evaluation.json`) and installed `packages/eval/package.json` use `gpt-tokenizer@4.1.2` (not `3.4.0`).
3. **Benchmark-time Synprivx cleanliness (UNVERIFIED):** The historical JSON artifact (`2026-11-26T02:51:57.414Z`) recorded `synprivxWorkingTreeClean: false` without capturing benchmark-time `git status --short` or a frontend content SHA-256 manifest. The historical report's claim that Synprivx source/config/OpenAPI were unmodified at benchmark time is **not proven** by that artifact and requires a clean re-run using the reproducible CLI above.
4. **Aggregate UTF-8 byte totals (reconciled against `docs/iterations/f6-4a-3-graph-chunk-evaluation.json`):**

| Strategy | Budget | Historical MD UTF-8 Bytes | Authoritative JSON UTF-8 Bytes | Authoritative JSON Chars |
| --- | ---: | ---: | ---: | ---: |
| `compact-snippets` | 8,000 | 52,882 | **52,871** | 52,868 |
| `compact-snippets` | 16,000 | 97,183 | **97,202** | 97,153 |
| `compact-snippets` | 32,000 | 171,908 | **171,968** | 171,853 |
| `compact-snippets` | 262,144 | 223,125 | **223,209** | 223,062 |
| `experimental-graph-chunks` | 8,000 | 55,522 | **55,522** | 55,522 |
| `experimental-graph-chunks` | 16,000 | 105,976 | **105,989** | 105,970 |
| `experimental-graph-chunks` | 32,000 | 185,971 | **185,969** | 185,911 |
| `experimental-graph-chunks` | 262,144 | 346,064 | **346,129** | 345,955 |

---

## 3. Verification Results (Executed in `/workspace`)

> **Prior Independent Run Note:** An earlier independent full-suite run failed on `packages/eval/src/eval.test.ts:1012` because the test asserted `scannerRepo.gitAvailable === true`, which does not hold in environments where the scanner workspace has no `.git` directory. That regression test was replaced with a portable working-directory-independence check (verifying `scannerRepo` equality across `process.cwd()` changes, including inside a separate temporary Git checkout, without assuming scanner `.git` availability), and a regression for mid-run eligible frontend file addition without Git was added. The results below reflect the subsequent run after those corrections.

| Check | Status | Observed Result |
| --- | :---: | --- |
| `pnpm build` | **PASS** | Exit code `0` (all 9 workspace packages built) |
| `pnpm typecheck` | **PASS** | Exit code `0` (all 9 workspace packages clean) |
| `pnpm lint` | **PASS** | Exit code `0` (`eslint .`, 0 warnings, 0 errors) |
| `pnpm test` | **PASS** | Exit code `0` (`27/27` test files, `294` passed, `1` visibly skipped for missing Synprivx) |
| Independent Probes A–D (built `dist/` bundles) | **PASS** | Probe A (`indexByteIdentical: true`, `envelopeByteIdentical: true`, `valid: true`); Probe B (`DTO`/`TEST` ambiguity, `asymmetric-parent`, `asymmetric-child`, 2-node `parent-cycle`, both `CONSUMES_API` directions, arity `2`, depth/cap bounds); Probe C (`100..2000` throw `TaskContextError`); Probe D (escaped candidate retains smaller `c:esc2`, `descriptionIdentical: true`, distinct `characterBudget`/`maxUtf8Bytes`, symmetric `p`/`ch`) |
| Offline eval CLI probe (invoked from `/tmp` against `fixtures/valid-project`, `--strategies v2,compact-metadata,compact-snippets,experimental-graph-chunks`) | **PASS** | Exit code `0`; `28` runs (`4` strategies × `7` tasks @ `16000`), `provenanceVerified: true`, `inputsStableDuringRun: true`, `fileCountBefore: 4`, `fileCountAfter: 4`, matching before/snapshot/after frontend SHA-256 fingerprint (`eed2b3...2b0c`), `scannerRepo.resolvedFrom: 'scanner-package-location'` |
| Scope guard (`rg` across `apps/` and `packages/`) | **PASS** | Zero BM25/embedding implementations; zero references to experimental chunk functions in `apps/mcp-server/**`, `apps/cli/**`, or `packages/context/src/compact.ts` |
| Frozen Synprivx live re-benchmark & benchmark-time cleanliness | **PARTIAL** | `/home/devuser/Desktop/example-eval-app` is unavailable in `/workspace`; cannot re-execute live Synprivx benchmark or prove historical benchmark-time cleanliness |
| Historical F6.4a.2 git diff isolation | **PARTIAL** | Synthetic single-commit git history (`09c5367 DevBridge baseline`) prevents `git diff` against F6.4a.2 |
