# F6.6a — Experimental MCP Hybrid Integration & Controlled Live Benchmark Plan

- **Status:** Implemented; independent offline frozen install, build, lint, typecheck, and full suite (`35/35 files, 334/334 tests`) passed on the submitted code diff; direct pre-change (`f419d36`) vs. proposed production comparison verified (`12/12` exact matches); awaiting final host-side `7f4bc1e` write-back verification (no live benchmark campaign executed in F6.6a)
- **Scope:** Explicit opt-in experimental hybrid mode (`mode: "experimental-hybrid"`) on `get_task_context` in `@fssync/mcp-server`, reusing `@fssync/retrieval` (`0.2.0-experimental-compact`) with fixed F6.5c defaults, fail-closed receipt/freshness verification, and zero changes to production MCP default behavior or contracts.
- **Historical artifacts:** Preserved untouched (`f6-4b`, `f6-5a`, `f6-5b`, `f6-5c` unmodified; Synprivx `/eval-target` read-only and untouched).

---

## 1. Compatibility, Security & Acceptance Criteria

### 1.1 Production Compatibility
- **Tool discovery:** The 7 MCP tools (`scan_project`, `get_findings`, `get_contract_operation`, `get_scan_summary`, `get_dependency_graph`, `get_change_impact`, `get_task_context`) and all non-`get_task_context` schemas and behaviors are unchanged.
- **Default behavior preserved:** Calling `get_task_context` with `mode` omitted or `mode: "production"` executes the unchanged production `@fssync/context` pipeline (`format: "v2"`, `includeSnippets: false`, default 256 KiB budget, existing `compact` + `includeSnippets` behavior, existing cache behavior and response/error shapes).
- **Explicit opt-in only:** Selecting experimental hybrid context requires `mode: "experimental-hybrid"`. Any unknown or unsupported `mode` value fails Zod schema validation immediately; it never falls back to production or emits hybrid payloads as production output.
- **No silent option ignoring:** Production-only parameters (`format`, `includeSnippets`, `description`) are explicitly rejected when `mode: "experimental-hybrid"`; experimental-only `query` is explicitly rejected when `mode` is omitted or `"production"`.

### 1.2 Fixed F6.5c Experimental Defaults (No Benchmark Tuning)
Defined once in `apps/mcp-server/src/hybrid-context.ts` (`EXPERIMENTAL_HYBRID_DEFAULTS`):
- `representation`: `'compact'` (`0.2.0-experimental-compact`, `experimental: true`)
- `packingPolicy`: `'rank-first'`
- `diagnosticScopeHops`: `1`
- `maxOneHopDiagnostics`: `6`
- `rrfK`: `60`
- `graphWeight`: `0.55`
- `bm25Weight`: `0.45`
- `enableOrphanPreservation`: `true`
- Default `characterBudget`: `16000` UTF-16 code units

No embeddings, vector database, AI provider calls, or benchmark-driven weight/parameter tuning are introduced.

### 1.3 Budget Units & Enforcement Boundaries
- **Production mode (unchanged):** `characterBudget` measures UTF-16 code units (`serialized.length`), defaults to `maxOutputChars` (`262,144` / 256 KiB), and cannot exceed `maxOutputChars`; `maxOutputChars` is enforced on both UTF-16 character length and UTF-8 byte length of the serialized response (`Buffer.byteLength(serialized, 'utf8')`).
- **Experimental hybrid mode — assembler budget (`characterBudget`):** Measured in **UTF-16 code units** (`serialized.length`), defaulting to `16,000` (cannot exceed `maxOutputChars`). Budgets too small for the sealed minimum viable envelope fail clearly (`INSUFFICIENT_BUDGET`); no malformed or misleading partial envelope is returned.
- **Experimental hybrid mode — MCP response cap (`maxOutputChars` / 256 KiB):** Enforced independently in **UTF-8 bytes** (`Buffer.byteLength(serialized, 'utf8') <= 262,144`, configurable in tests). Multi-byte non-ASCII and supplementary characters (e.g. CJK 3 bytes/1 UTF-16 unit, emoji 4 bytes/2 UTF-16 units) are verified at exact `min - 1`, `min`, `min + 1`, and chunk-level cap boundaries; exceeding the cap returns the existing output-limit error.
- **Token measurements:** Never enforced by MCP. Offline/live evaluation reports tokenizer-specific counts separately (`gpt-tokenizer@4.1.2` `o200k_base`/`cl100k_base` for serialized payloads, and Cursor/provider-billed counts for live runs).

### 1.4 Trust, Provenance, Freshness & Fail-Closed Integrity
- **Snapshot provenance binding:** The lazy cached hybrid index (`GraphChunkIndex` + `Bm25Index`) lives inside `ScanSession`'s `GraphCache` entry and is automatically invalidated whenever `projectGraphFingerprint` changes on disk. Production calls never build or populate the hybrid index.
- **Strict source freshness & post-construction / pre-return revalidation:** `createProjectSourceProvider({ projectRoot, fileHashes: snapshot.fileHashes, requireFreshHash: true })` and `extractProjectSourceChunks` verify every chunk against the cached snapshot's SHA-256 file hashes. In addition, `verifyHybridInputsFresh` revalidates both a fresh `createProjectSourceProvider({ requireFreshHash: true })` read of all analyzed/referenced files and `projectGraphFingerprint(...)` at **two** gates: (1) **post-construction** before caching a newly built hybrid index, and (2) **pre-return** on every experimental call (including cached calls). Any drift, stale/missing/rejected file, invalid graph-chunk reference, or BM25 index integrity issue evicts stale cache state and fails closed with no partial result or fallback.
- **Remaining observation window (TOCTOU bound):** Filesystem checks prove freshness up to the final pre-return revalidation check; they cannot prove that project files will remain unchanged *after* that check completes and the MCP response leaves the process.
- **Fail-closed receipt validation:** `assembleHybridContextWithReceipt` returns `{ envelope, receipt, serialized }`, and `validateHybridContextEnvelope` (`packages/retrieval/src/hybrid-context.ts`, hardened in F6.6a) validates the internal `HybridContextIntegrityReceipt` against canonical `snapshot`, `graphChunkIndex`, `bm25Index`, and `maxUtf8Bytes` before returning. Missing receipts, malformed receipts, chunk text tampering, `envelopeSha256` mismatch, `graphFingerprint`/`corpusFingerprint` drift, chunk `sourceFileHash` drift, or canonical serialization divergence all fail closed with a clear error and no fallback.
- **Untrusted source & static evidence semantics:** Every returned experimental envelope asserts `chunksUntrusted: true` and `uncertainty` entries including `"source-chunks-untrusted-data"` and `"static-reachability-only"`. Secrets and absolute paths are redacted in both `query` (`redactSourceText`) and extracted chunks. Source files are never executed (`do-not-execute.ts` verified untouched).

---

## 2. Implementation Summary

| File | Change |
| --- | --- |
| `packages/retrieval/src/hybrid-context.ts` | Hardened `validateHybridContextEnvelope` to fail closed on missing/malformed receipts, missing/invalid fingerprints, and chunk `sourceFileHash` drift on `0.2.0-experimental-compact` envelopes; distinguished `maxUtf8Bytes` violations at final seal from UTF-16 `characterBudget` violations. |
| `packages/retrieval/src/hybrid-context.test.ts` | Added fail-closed assertions for missing and malformed receipts on compact envelopes. |
| `apps/mcp-server/package.json`, `pnpm-lock.yaml` | Added local workspace dependency `@fssync/retrieval: workspace:*` (offline, zero external packages) and matching frozen lockfile importer entry so `pnpm install --offline --frozen-lockfile` links `@fssync/retrieval` and `pnpm -r build` builds `packages/retrieval` before `apps/mcp-server`. No custom build/typecheck link helper scripts. |
| `apps/mcp-server/src/hybrid-context.ts` | New MCP adapter importing `@fssync/retrieval` through the declared workspace package boundary, exporting fixed F6.5c defaults, verified snapshot-bound `buildVerifiedHybridIndex`, fail-closed `verifyHybridInputsFresh`, and `assembleVerifiedHybridContext`. |
| `apps/mcp-server/src/session.ts` | Added lazy `hybrid` cache slot to `GraphCache` (invalidated with `projectGraphFingerprint`) and `experimentalHybridTaskContext(...)` with post-construction and pre-return freshness revalidation plus cache eviction on drift; production `taskContext(...)` unchanged. |
| `apps/mcp-server/src/server.ts` | Extended `get_task_context` input schema with optional `mode` (`"production" \| "experimental-hybrid"`) and `query`, enforcing strict mode/parameter boundaries and preserving all production behavior and accurate production/experimental budget descriptions. |
| `apps/mcp-server/src/hybrid-context.test.ts` | New MCP integration and regression test suite (8 test blocks) covering built stdio server, production regression (`v2` and `compact+snippets` including Unicode budget behavior), invalid modes/options, 1-hop diagnostics (max 6, excluding `framework-boundary` and unrelated files), orphan preservation, seed-free discovery, query redaction, untrusted source + `do-not-execute.ts`, cache invalidation on edit, mid-construction and cached-call source drift fail-closed rejection + recovery, stale/receipt fail-closed errors, and exact UTF-16 vs UTF-8 budget boundaries. |
| `docs/mcp-integration.md` | Documented opt-in `mode: "experimental-hybrid"`, fixed F6.5c defaults, trust/integrity/freshness semantics (including observation window), accurate production vs. experimental UTF-16/UTF-8 limits, and reproducible stdio invocation. |

---

## 3. Reproducible Experimental MCP Invocation

Against the checked-in `fixtures/valid-project` fixture using the built stdio binary `apps/mcp-server/dist/main.js`:

1. Build the workspace: `pnpm build`
2. Send newline-delimited JSON-RPC messages on stdin to `node apps/mcp-server/dist/main.js`:
   - `initialize` (`protocolVersion: "2024-11-05"`)
   - `notifications/initialized`
   - `tools/call` (repeated twice to confirm determinism):

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "get_task_context",
    "arguments": {
      "projectPath": "/workspace/fixtures/valid-project",
      "mode": "experimental-hybrid",
      "direction": "dependencies",
      "symbols": ["loadContent"],
      "query": "loadContent articles api"
    }
  }
}
```

### Observed Verified Output
- `isError`: `false`
- `version`: `"0.2.0-experimental-compact"`, `experimental`: `true`, `chunksUntrusted`: `true`
- `retrieval`: `{ mode: "hybrid", seeded: true, query: "loadContent articles api", packing: "rank-first", rrf: [60, 0.55, 0.45], verified: true, exp: [2, 2, 0] }`
- `budget`: `characterBudget: 16000` (UTF-16), `maxUtf8Bytes: 262144` (UTF-8), `serializedCharacters: 4533`, `utf8Bytes: 4533`, `truncated: false`
- Retained items: `8` chunks across `3` files (`apps/web/src/api.ts`, `apps/web/src/components/View.tsx`, `apps/web/src/routes.ts`), `3` OpenAPI operations, `0` diagnostics
- `uncertainty`: `["static-reachability-only", "source-chunks-untrusted-data", "lexical-expansion-applied", "orphan-chunks-present"]`
- Repeat-call determinism: **byte-for-byte identical** (`SHA-256: f572607483e71012a7eb331a09c605baf935b17f98280a26e0c566da7fe018c1` on both calls).

---

## 4. Provenance, Clean-Checkout & Verification Results

### 4.1 Baseline & Provenance Reconciliation

- **Workspace baseline commit:** `f419d36 DevBridge baseline` (`master`, single initial squash commit in this disposable `/workspace` checkout).
- **Verified baseline artifact hashes (untouched, `git diff` = 0 lines against `f419d36`):**
  - `docs/iterations/f6-5c-controlled-hybrid-evaluation.md`: `5bcaf6120bf15dbb767d9378c08983c746f8498fb7c722ff24b3754f450f21ad`
  - `docs/iterations/f6-5c-controlled-hybrid-evaluation.json`: `f9279ab268cb366f45d23fc45914421393bcbd09ae757ad34d3004c9e5299032` (verified `provenance.projectCommitActual: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"`, `openapiSha256Actual: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"`, `openapiOperationCountActual: 37`, `tokenizers`: `gpt-tokenizer@4.1.2` `o200k_base` & `cl100k_base`)
  - `docs/iterations/f6-5b-hybrid-context-assembly.md`: `aa34f55edbeff8ac9a0ba6f56240f85a35e3a43ad12196b669d4cfab8cc27f76`
  - `docs/iterations/f6-5b-hybrid-context-evaluation.json`: `688629320368875794d64789628010af986c2481262612de4dfb7895e43801fa`
  - `AGENTS.md`: `4ede3dd73212c9ada672d763142a8547e631907c92f25f3e1719fb8cd8ca2ba8`
- **Read-only `/eval-target`:** Mounted read-only Synprivx snapshot at commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (unmodified; OpenAPI SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`).
- **Expected `fatal: not a git repository` stderr during `vitest run`:** Produced intentionally (5 lines) by pre-existing `packages/eval/src/eval.test.ts` (via `packages/eval/src/runner.ts:535` and `dataset.ts:286`) when exercising non-git temp directories to verify `gitAvailable: false` and `workingTreeClean: null`. It does not indicate a broken `/workspace` git repository.
- **Host write-back preservation inventory (against `f419d36` baseline):**
  The disposable `/workspace` sandbox starts from DevBridge's single-commit squash baseline `f419d36`; the host's `7f4bc1e` git history and working tree are outside `/workspace` and cannot be read directly from inside the sandbox. To enable mechanical pre-apply preservation verification on the host, the exact `f419d36` base SHA-256 prefix (16 hex) and post-F6.6a SHA-256 prefix for every touched code/doc/lockfile are listed below:

| File | `f419d36` Base SHA-256 (16 hex) | Post-F6.6a SHA-256 (16 hex) | Scope & Overlap Note |
| --- | --- | --- | --- |
| `apps/mcp-server/package.json` | `fa66c9a0cf9761cc` | `1e79c610958225aa` | `+1` line (`@fssync/retrieval: workspace:*`) |
| `pnpm-lock.yaml` | `f89b69cd1c0e784d` | `84461752ac488310` | `+3` lines (matching workspace importer link) |
| `apps/mcp-server/src/server.ts` | `7ad4f0f399635eb0` | `92743d0621c289c8` | Optional `mode`/`query` on `get_task_context`; production path unchanged |
| `apps/mcp-server/src/session.ts` | `1e583cb8300f6888` | `36af385e6442fbd4` | Lazy `hybrid` cache slot + `experimentalHybridTaskContext`; `taskContext` unchanged |
| `packages/retrieval/src/hybrid-context.ts` | `7b0168e5c4830038` | `8c3f9a896e5a35e3` | Only F6.5b/F6.5c code overlap: additive fail-closed receipt validation + final-seal `maxUtf8Bytes` error wording; zero ranking/packing changes |
| `packages/retrieval/src/hybrid-context.test.ts` | `47ce4340f6ada909` | `9d0858d364ec5b02` | Additive missing/malformed receipt unit assertions only |
| `docs/mcp-integration.md` | `d6f2d15f055de812` | `955fc2acf6de6161` | Opt-in experimental mode, limits, freshness/observation window, stdio example |
| `apps/mcp-server/src/hybrid-context.ts` | `(new)` | `a42f06f49321c9db` | New opt-in MCP hybrid adapter |
| `apps/mcp-server/src/hybrid-context.test.ts` | `(new)` | `40dc3284f83e3bd0` | New MCP integration, regression, drift, and budget boundary tests |
| `docs/iterations/f6-6a-experimental-mcp-hybrid.md` | `(new)` | *(this report)* | New F6.6a report + controlled live benchmark plan |

  **Retained provenance limitation:** Host-side write-back must verify that each of the 7 modified host files matches its `f419d36` base hash (or merge any host-only edits outside `f419d36`) before applying; zero historical F6.4b/F6.5a/F6.5b/F6.5c reports/JSONs are touched (`git diff docs/iterations/f6-4* docs/iterations/f6-5*` = `0` lines).

### 4.2 Direct Pre-Change (`f419d36`) vs. Proposed Built-Stdio Production Comparison

Built the exact pre-change baseline server (`git archive f419d36` -> isolated `/tmp` copy -> offline frozen `pnpm install` -> `pnpm build`) and ran identical newline-delimited JSON-RPC stdio sessions against both the pre-change `f419d36` `apps/mcp-server/dist/main.js` and the proposed F6.6a `apps/mcp-server/dist/main.js` (with `mode` omitted on all calls, stripping only explicitly nondeterministic `timing`, `durationMs`, `analysisDurationMs`, and `retrieval.serializedCharacters` whose length varies by ±1 when `timing.assemblyDurationMs` crosses a digit boundary):

| Scenario (`mode` omitted) | Result | Pre-Change `f419d36` Hash | Proposed F6.6a Hash | Notes |
| --- | --- | --- | --- | --- |
| `tools/list` | **PASS** | — | — | All 6 other tool schemas byte-identical; `get_task_context` adds only optional `["mode", "query"]`, removes `[]`, `required` identical |
| `get_task_context` `v2` cold (`valid-project`) | **EXACT MATCH** | `8569804ff6e1f053` | `8569804ff6e1f053` | `cached: false` on both |
| `get_task_context` `v2` cached (`valid-project`) | **EXACT MATCH** | `8569804ff6e1f053` | `8569804ff6e1f053` | `cached: true` on both |
| `get_task_context` `compact` + `includeSnippets: true` 16K (`valid-project`) | **EXACT MATCH** | `bcbeb303d9fa2810` | `bcbeb303d9fa2810` | `cached: true` on both |
| `get_task_context` `compact` + `includeSnippets: true` cached (`valid-project`) | **EXACT MATCH** | `bcbeb303d9fa2810` | `bcbeb303d9fa2810` | `cached: true` on both |
| `get_task_context` `compact` + `includeSnippets: false` (`broken-project`) | **EXACT MATCH** | `1a15ebef848d4d3b` | `1a15ebef848d4d3b` | `cached: false` on both |
| Error: `characterBudget: 10` (too small) | **EXACT MATCH** | `3dd0338d000a26a8` | `3dd0338d000a26a8` | Identical error payload |
| Error: missing seeds | **EXACT MATCH** | `b53fc09188376969` | `b53fc09188376969` | Identical error payload |
| Error: `characterBudget: 300000` (> 256 KiB) | **EXACT MATCH** | `3b93ed0b3df16c67` | `3b93ed0b3df16c67` | Identical schema/error payload |
| Error: unknown `direction: "sideways"` | **EXACT MATCH** | `be3dc7783248e896` | `be3dc7783248e896` | Identical schema/error payload |
| `get_dependency_graph` (`valid-project`) | **EXACT MATCH** | `ad761e002ca347b7` | `ad761e002ca347b7` | Identical graph page |
| `scan_project` (`valid-project`) | **EXACT MATCH** | `b2418e613c64a1b0` | `b2418e613c64a1b0` | Identical scan report; `0` stderr bytes on both servers |

### 4.3 Developer Verification Results

#### A. Isolated Clean Checkout Verification (`/tmp` copy, zero pre-existing `node_modules/`, zero pre-existing `dist/`, zero manual links)
Performed in a temporary copy without modifying or deleting any existing artifacts in `/workspace`:
- `pnpm install --offline --frozen-lockfile --ignore-scripts --config.minimum-release-age=0 --store-dir /workspace/node_modules/.pnpm-store`: **PASS** (`exit 0`; created `apps/mcp-server/node_modules/@fssync/retrieval -> ../../../../packages/retrieval` solely from `package.json` + `pnpm-lock.yaml`).
- `pnpm typecheck` **before** `pnpm build`: exited `1` on pre-existing baseline monorepo behavior (`packages/core/src/api-graph.ts:1` — `TS2307: Cannot find module '@fssync/graph'`), because all `@fssync/*` workspace packages export `"types": "./dist/index.d.ts"` without TypeScript project references and require `pnpm build` first (matching `AGENTS.md`).
- `pnpm build` (clean, no pre-existing `dist/`): **PASS** (`exit 0`; builds `packages/retrieval` before `apps/mcp-server`).
- `pnpm typecheck` (after build): **PASS** (`exit 0`, 10/10 packages).
- `pnpm lint`: **PASS** (`exit 0`, 0 errors).

#### B. Workspace Verification (`/workspace`)

| Check | Command | Developer Workspace Result |
| --- | --- | --- |
| Offline frozen install | `pnpm install --offline --frozen-lockfile --ignore-scripts --config.minimum-release-age=0` | **PASS** (lockfile up to date; `@fssync/retrieval` linked by pnpm) |
| Build | `pnpm build` | **PASS** (10/10 packages) |
| Lint | `pnpm lint` | **PASS** (0 errors) |
| Typecheck | `pnpm typecheck` | **PASS** (10/10 packages) |
| Full test suite (with `/eval-target`) | `FSSYNC_SYNPRIVX_ROOT=/eval-target pnpm test` | **PASS — 35/35 files, 334/334 tests, 0 failed, 0 skipped** |
| Built stdio MCP invocation | `node apps/mcp-server/dist/main.js` against `fixtures/valid-project` | **PASS** (`isError: false`, `repeatMatch: true`, `SHA-256: f572607483e71012a7eb331a09c605baf935b17f98280a26e0c566da7fe018c1`) |

Delta vs. handover comparison baseline (`34 files / 326 tests`): `+1` test file (`apps/mcp-server/src/hybrid-context.test.ts`), `+8` integration/regression/drift/boundary tests, plus strengthened missing/malformed receipt assertions in `packages/retrieval/src/hybrid-context.test.ts`.

### 4.4 Independent Runner Gate Results & Status
- **Prior failed run (session `551da4b3-a0b6-414d-ab75-e90aeea6cdef`, before runner offline frozen install support):** `build` failed (`exit 1`, `TS2307` on `@fssync/retrieval`), `typecheck` failed (`exit 2`, same `TS2307`), `lint` passed (`exit 0`), and `test` failed `1/334` (`apps/mcp-server/src/hybrid-context.test.ts` built-stdio test observed the stale pre-build `dist/main.js` schema; `333/334` passed).
- **Latest passing independent run (with network-isolated offline frozen `pnpm install` on the exact same code/lockfile diff; only this report was updated afterward):**

| Independent Gate Check | Status | Duration | Verified Detail |
| --- | --- | ---: | --- |
| Offline frozen `pnpm install` (`reconciliation`) | **PASSED** | `705 ms` | `lockfileSha256: 84461752ac4883103e6cef07a473757f8936bf3d3ba2246981fa6f6f29992ad5`; `resolved 143, reused 143, downloaded 0` |
| `build` | **PASSED** (`exit 0`) | `12,712 ms` | Clean workspace build |
| `lint` | **PASSED** (`exit 0`) | `4,235 ms` | 0 errors |
| `typecheck` | **PASSED** (`exit 0`) | `11,836 ms` | Clean typecheck across all packages |
| `test` (with read-only `/eval-target`) | **PASSED** (`exit 0`) | `46,163 ms` | **35/35 files, 334/334 tests passed, 0 failed, 0 skipped** (including built-stdio, integrity, freshness, drift, and budget tests) |

- **Remaining pre-apply step:** Confirm final independent runner re-verification on this documentation-updated diff and verify host-side `7f4bc1e` file preservation against the Section 4.1 base SHA-256 table before write-back.

---

## 5. Controlled Live Benchmark Plan (Next Iteration — Not Executed in F6.6a)

This plan specifies a bounded, read-only paired live benchmark comparing production MCP context against the F6.6a experimental hybrid mode **without tuning retrieval parameters against benchmark outcomes**.

### 5.1 Frozen Target, Revision & Read-Only Conditions
- **Target repository:** Synprivx at commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`.
- **Pinned OpenAPI contract:** SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (`37` operations, local file via `fssync.config.json`).
- **Expected corpus fingerprint:** `d1409eae45bf20baeb02a5af151f995930c5fc456c1753029443a9c7a13f4145` (`333` chunks, `2,338` terms, `18,796` postings).
- **Cleanliness & read-only enforcement:** Record `git rev-parse HEAD` and `git status --porcelain` before and after every run; prompts explicitly forbid file edits, installs, or network calls; any run that dirties Synprivx is invalidated and recorded as a protocol violation.

### 5.2 Predeclared Tasks (Frozen `synprivx-f6-3d-v2` Suite)
No task prompts or rubrics are edited after pilot start. All 7 predeclared tasks from `synprivx-f6-3d-v2` are scored against the existing frozen-source rubric (25 analyzable frontend evidence requirements + 1 explicitly separated outside-frontend-scope backend handler requirement):
1. `content-editor-save-publish` (`ContentEditorPage.tsx` — save/publish flow, validation schemas, 8 static + 1 dynamic endpoint)
2. `saved-library-bookmark-removal` (`SavedPage.tsx` / `savedLibrary.ts` — concurrent removal guard, cache invalidation, 1-hop diagnostic)
3. `explore-search-pagination` (`ExplorePage.tsx` — search/filter/pagination state and feed API)
4. `auth-session-guards` (`stores/auth.ts` / auth route guards — login/logout/session bootstrap)
5. `content-detail-reading` (`ContentDetailPage.tsx` — slug fetch, reader state, bookmark toggle)
6. `admin-review-moderation` (`AdminQueuePage.tsx` — moderation workflow and admin endpoints)
7. `api-contract-changes` (`DELETE /api/example/bookmarks/{contentId}` — static frontend dependents; backend handler explicitly tracked as out-of-frontend-scope)

*(Phase 1 pilot may run a predeclared 3-task subset — tasks 1, 2, and 7 — before deciding whether to run all 7; subset choice is locked before inspecting any live outputs.)*

### 5.3 Fixed Arms & Budgets (No Tuning)
- **Control Arm A (Production compact+snippets):** `get_task_context` with `mode` omitted, `format: "compact"`, `includeSnippets: true`, `characterBudget: 16000` (exact F6.3d.7 E4 baseline configuration).
- **Treatment Arm B (Experimental hybrid):** `get_task_context` with `mode: "experimental-hybrid"`, fixed F6.5c defaults (`compact`, `rank-first`, `diagnosticScopeHops: 1`, `maxOneHopDiagnostics: 6`, `rrfK: 60`, `graphWeight: 0.55`, `bm25Weight: 0.45`, `enableOrphanPreservation: true`), `characterBudget: 16000`.
- **Optional sensitivity arm (predeclared only, not tuned):** `characterBudget: 8000` on both Arm A and Arm B if 16K saturates on pilot tasks.
- **No tuning rule:** Weights, `rrfK`, packing policy, diagnostic caps, and prompts remain frozen throughout the campaign.

### 5.4 Repeated-Run Procedure & Provenance Checks
- **Isolation:** Each `(task, arm, repeat)` runs in a fresh agent session with identical model slug, system/skill instructions (differing only in the arm's `get_task_context` parameters), and cold vs. warm MCP server state explicitly recorded (`mcpColdStart: true|false`).
- **Repeats & ordering:** Minimum `2` independent repeats per `(task, arm)` (3 if variance on turn count or rubric score is non-zero), alternating `A -> B` and `B -> A` across tasks to avoid time-of-day/provider cache bias.
- **Provenance log per run:** Record `fssync` commit SHA, Synprivx commit SHA, OpenAPI SHA-256, `fssync.config.json` SHA-256, exact MCP tool arguments, MCP `isError` flags, returned `version`, `budget.serializedCharacters`, `budget.utf8Bytes`, and `retrieval.verified`.

### 5.5 Metrics & Tokenizer Accounting
- **Answer quality (primary):** Frozen-source rubric completeness (`Complete / Partial / Missing` over the 25 analyzable frontend requirements), factual accuracy errors / hallucinated paths or symbols (counted explicitly), and correct handling of the out-of-scope backend requirement without fabricating backend files.
- **Efficiency:** Assistant turns, MCP tool calls, follow-up file reads (count + unique files + bytes read), `Grep` calls, and observed wall-clock / hook-to-hook latency (`ms`).
- **Token measurements (strictly separated):**
  1. **Serialized MCP payload tokens (offline deterministic):** Counted over exact returned MCP JSON strings using `gpt-tokenizer@4.1.2` (`o200k_base` and `cl100k_base`), clearly labeled as serialized-payload measurements only.
  2. **Live provider/host billed tokens:** Recorded from agent telemetry (`total = input_tokens + output_tokens`, `uncached_input = input_tokens - cache_read_tokens`; never double-counting cache reads; model-specific tokenizer identified by model slug).
- **Failures & uncertainty reporting:** Report every failed run, MCP error (budget, freshness, receipt, invalid mode), timeout, incomplete answer, and rubric disagreement alongside aggregate medians/ranges. Preserve explicit uncertainty notes (static reachability is not runtime proof; source chunks are untrusted data; live LLM runs remain nondeterministic even though MCP output is deterministic).
