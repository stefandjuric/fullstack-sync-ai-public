# FullStack Sync AI — F6.6h and F7 Developer Productization Campaign Report

- **Campaign ID:** `f7-productization-20261128`
- **Date:** 2026-11-28
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch `feature/context-budget-optimization`, `HEAD 7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`)
- **Specification:** `docs/roadmap/f7-productization-campaign.md`
- **Checkpoint:** `docs/roadmap/f7-productization-progress.md`
- **Outcome:** All 10 authorized phases (`A–J`) completed and verified; zero commits/pushes/npm publishes; all changes left uncommitted for architect review.

---

## 1. Executive Summary

This campaign transformed FullStack Sync AI from a benchmark-focused monorepo prototype into a deterministic, locally installable developer preview (`0.1.0-preview.1`) without changing stable production MCP defaults, without adding external npm dependencies, and without running live coding-agent benchmarks.

### Distinction Between Implemented, Verified, and Proposed Items

- **Implemented & Locally Verified:**
  - Bounded deterministic release validation (`pnpm test:release`) passing **44/44 TypeScript test files (378/378 tests)** in a single run (`121.06s`, exit `0`), plus **30/30 Python tests** (`3.11s`, exit `0`), `pnpm build` (`10/10`), `pnpm lint` (`0` errors), and `pnpm typecheck` (`10/10`).
  - Opt-in experimental composite MCP tool `analyze_api_change` behind `--experimental-tools` / `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1`, leaving the default production MCP discovery surface unchanged at **7 tools**.
  - Cohesive `fullstack-sync-ai` CLI (`init`, `scan`, `doctor`, `explain`, `impact`, `mcp`, `--help`, `--version`) tested across external working directories, paths with spaces, and non-ASCII paths.
  - Bounded static project discovery (`discoverProject`) and structured diagnostics (`runDoctor`) with zero code execution (`tests/no-execute.test.ts` extended and passing).
  - Backward-compatible JSON Schema (`schemas/fssync.config.schema.json`) preserving existing Synprivx and fixture configs.
  - Project-scoped Cursor MCP integration template + minimal stable skill (`docs/skills/stable-fullstack-sync-ai/SKILL.md`), verified over real built stdio MCP.
  - Self-contained single-tarball preview packager (`pnpm pack:preview` -> `fullstack-sync-ai-0.1.0-preview.1.tgz`, `261,773` B, `159` files, `0` forbidden matches, `4` runtime dependencies) verified end-to-end across a 10-step clean disposable installation.
  - Multi-project generalization across 7 deterministic fixtures, including an explicitly synthetic 512-file repository (`1.12s` scan, `1.89s` graph with `1,104` nodes / `2,544` edges, strictly bounded `<16 KB` MCP contexts).
- **Documented Only (Not Locally Verified):**
  - Codex CLI MCP integration (`codex` CLI was absent in the validation environment; no Codex configuration schema was invented).
  - Downstream live coding-agent session-token impact of `analyze_api_change` (offline serialized payload savings of `-71%` to `-72%` are verified; live session-token savings remain an **unverified hypothesis**).
- **Future Proposals (Not Implemented):**
  - Open-source license selection, public npm/beta publishing, OpenAPI YAML/Swagger 2.0 converters, live multi-repo pilot validation of `analyze_api_change`, and any promotion of experimental adaptive retrieval.

---

## 2. Release Validation Stabilization (`F6.6h.1` / Phase A)

### Root Cause Investigation

Reproducing the two prior failures in `packages/eval/src/mcp-benchmark.test.ts` (lines `220` and `1604`) under controlled idle vs parallel load established the exact cause:

1. **Test 1 (`line 220`, real stdio MCP harness benchmark):** Spawns **4 cold built Node.js MCP stdio subprocesses** (`ts-morph` + OpenAPI parsing + `gpt-tokenizer`). Idle duration was `13.5s`; under 4 parallel Vitest workers, CPU/I/O contention stretched it to `30.1s` (crossing the `30,000ms` global timeout).
2. **Test 2 (`line 1604`, CLI/MCP rejection + drift-race + cache test):** Executed **6 serial `execFileSync` CLI rejection subprocesses**, plus 2 concurrent file-mutation race subprocesses, plus full CLI/MCP runs (`10+` Node cold starts total). Idle duration was `15.6s`; under 4 parallel workers it hit `39.1s`.

### Root-Cause Remediation

- **`vitest.config.ts`:** Bounded `maxWorkers` to `Math.max(1, Math.min(2, Math.floor(os.availableParallelism() / 2)))` to prevent subprocess fan-out thrashing while preserving the `30,000ms` global test timeout.
- **`package.json`:** Added `"test:release": "pnpm build && vitest run --maxWorkers=2"`.
- **`packages/eval/src/mcp-benchmark.test.ts`:** Parallelized the 6 independent read-only CLI rejection subprocess invocations via async `execFile` + `Promise.all` (cutting wall-clock startup overhead without removing any assertion) and added explicit, justified `60_000ms` per-test timeouts **only** on those two multi-subprocess integration tests.

### Verified Result

- Final single bounded run (`pnpm test:release`): **`44/44` files, `378/378` tests passed, `0` failed, `0` skipped, `121.06s`, exit `0`**. Zero isolated reruns were required.

---

## 3. Task-Oriented MCP Experiment (`F6.6h.2` / Phase B)

### Telemetry Audit (`F6.6g` Raw Evidence)

Inspecting prior `F6.6g` raw telemetry confirmed a real multi-call pattern on API-change tasks (e.g., `T1__D1_ablation_skill_prod` called `get_task_context` and `get_contract_operation` separately; a full cross-layer API change investigation otherwise chains `scan_project` -> `get_contract_operation` -> `get_change_impact` -> `get_task_context`).

### Opt-In Composite Operation: `analyze_api_change`

- **Implementation:** `apps/mcp-server/src/analyze-api-change.ts`, wired through `session.ts`, `server.ts`, and `main.ts`.
- **Strict opt-in isolation:** Registered **only** when `experimentalTools: true` (`--experimental-tools` CLI flag or `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1`). Default production servers continue exposing exactly **7 tools** with zero extra tool-discovery tokens.
- **Deterministic reuse:** Resolves the operation by `(method, path)` or `operationId` from the cached `ApiContract`, walks static semantic dependents via `analyzeChangeImpact(snapshot, { nodeId, maxDepth, relation: 'semantic' })`, assembles freshness-verified, redacted, untrusted-framed context via `assembleVerifiedAdaptiveGraphFirstContext`, extracts static TanStack Query / cache clues (`queryKey`, `invalidateQueries`, `useQuery`, `useMutation`) and related types, and reports explicit `potentialImpactAreas`, `uncertainty`, `omissions`, and `suggestedVerification`.
- **Hard byte ceiling:** Enforces exact final serialized UTF-8 byte limits (`default 24,000 B`, `max 36,000 B`, schema version `0.1.0-experimental-task-operation`).

### Offline Deterministic Evaluation (Frozen Synprivx Snapshot `aaaaaaaa`)

Measured offline against calling `get_contract_operation` + `get_change_impact` + `get_task_context(experimental-adaptive-graph-first)` separately:

| Endpoint | 3 Separate Calls (Bytes / o200k Tokens) | 1 `analyze_api_change` Call (Bytes / Tokens) | Payload Delta | Retained Units |
| --- | --- | --- | --- | --- |
| `GET /api/categories` | `68,345 B` / `17,349` tok | `18,916 B` / `5,083` tok | **-72.3% B / -70.7% tok** | 1 op, 5 direct callers, 11 transitive dependents, 14 cache clues, 14 fragments, 4 uncertainty notes |
| `DELETE /api/admin/content/{id}` | `60,281 B` / `15,231` tok | `17,423 B` / `4,829` tok | **-71.1% B / -68.3% tok** | 1 op, 2 direct callers, 5 transitive dependents, 5 related types, 6 cache clues, 2 completeFiles, 7 fragments |

- **Real MCP stdio tests (`apps/mcp-server/src/analyze-api-change.test.ts`):** `3/3` passed (verifies default 7-tool invisibility, opt-in `operationId` and `(method, path)` resolution, UTF-8 byte enforcement, determinism, and fail-closed stale source drift rejection).
- **Important caveat:** Downstream live coding-agent session-token reduction is reported strictly as an **unverified hypothesis** (live sessions were prohibited in this campaign).

---

## 4. CLI Implementation (`F7.1` / Phase C)

Audited `apps/cli` and extended the existing CLI cleanly without duplicating scanning or graph logic:

- **Bin entries (`apps/cli/package.json`):** `fullstack-sync-ai` and `fssync` (plus `fssync-mcp` in the preview package).
- **Subcommands (`apps/cli/src/main.ts`, `help.ts`, `explain.ts`):**
  - `init` — runs `discoverProject`, previews with `--dry-run`, outputs machine-readable JSON with `--json`, refuses silent overwrite without `--force`, and refuses silent guessing on ambiguous multi-frontend / multi-OpenAPI repos (exits `2`). Preserves starter template creation for empty directories.
  - `scan` — reuses `scanProject` and `@fssync/reporter` (`console`, `json`, `markdown`), distinguishing contract errors, warnings, `UNRESOLVED_CALL`, unsupported patterns, and missing/invalid artifacts.
  - `doctor` — runs `runDoctor`, supports `--format json` and opt-in `--debug`.
  - `explain [topic]` — documents all 10 `RULE_IDS` plus `supported`, `exit-codes`, and `modes`, explicitly clarifying that `UNRESOLVED_CALL` is a warning, not a confirmed defect.
  - `impact` — walks static dependents from `--operation "METHOD /path"` or `--node <id>`, supporting `--relation all|semantic|imports`, `--depth`, `--limit`, and `--format json`.
  - `mcp` — spawns the read-only stdio MCP server (passes through `--experimental-tools` when explicitly requested).
  - `--help` and `--version` (`0.1.0-preview.1`).
- **Exit codes:** `0` success / zero error findings; `1` scan errors or doctor failures; `2` bad CLI usage, ambiguous/invalid config, unreadable OpenAPI, or I/O error.
- **CLI integration tests (`apps/cli/src/cli.test.ts`):** `4/4` passed, including invocations from unrelated working directories and paths containing spaces and non-ASCII characters (`čćž`).

---

## 5. Project Discovery (`F7.2` / Phase D)

Implemented `discoverProject(projectRoot)` in `packages/core/src/discovery.ts`:

- **Bounded traversal:** Stays strictly inside `projectRoot`, blocks symlink escapes (`fs.realpathSync`), and skips `node_modules`, `.git`, `dist`, `build`, `coverage`, `.next`, `out`, `generated`, `vendor`, `.local`, `.venv`, and `.env*` files. Never executes code or npm scripts, never starts backends, and never opens network connections.
- **Classifications:** `confirmed`, `ambiguous`, `incomplete`, `unsupported`.
- **Detected signals:** `package.json` (React/TypeScript dependency signals), workspace manifests (`pnpm-workspace.yaml`, npm/yarn workspaces), `tsconfig.json`, React/TS source roots, local OpenAPI 3.x JSON documents, and informational ASP.NET Core `.csproj` / `.sln` markers.
- **Honest ambiguity & unsupported handling:** Presents all candidates with explicit config guidance instead of arbitrarily picking one when multiple frontend roots or OpenAPI files exist; classifies Swagger 2.0, Vue, and Python-only projects as `unsupported`.
- **Unit tests (`packages/core/src/discovery.test.ts`):** `10/10` passed covering all 10 fixture scenarios from the specification (single frontend, frontend+backend, monorepo, multiple frontend roots, multiple OpenAPI files, missing OpenAPI, invalid config, unsupported framework, non-ASCII paths, and ignored/sensitive directories).

---

## 6. Configuration Schema (`F7.3` / Phase E)

- **Schema file:** `schemas/fssync.config.schema.json` (also exported as `FSSYNC_CONFIG_JSON_SCHEMA` from `packages/core/src/config.ts`).
- **Backward compatibility:** 100% compatible with existing `fssync.config.json` files (including Synprivx and all checked-in fixtures; live Synprivx was untouched).
- **Additions:** Optional `$schema` string and optional `mcp` block (`mode: 'production' | 'experimental-adaptive-graph-first'`, `characterBudget`, `maxUtf8Bytes`, `experimentalTools: boolean`) defaulting to stable production settings (`mode: 'production'`, `experimentalTools: false`).
- **Onboarding & troubleshooting documentation:** Written in `docs/developer-preview-guide.md` and `README.md`, covering the 7-step onboarding flow, missing/stale OpenAPI troubleshooting, and the statically-analyzable vs `UNRESOLVED_CALL` capability matrix.

---

## 7. Cursor Integration (`F7.4` / Phase F)

- **Project-scoped template:** Preserved `.cursor/mcp.example.json` and documented project-scoped `.cursor/mcp.json` usage (`npx fullstack-sync-ai mcp`) without modifying `~/.cursor/mcp.json` (verified mtime `2026-11-24` untouched).
- **Minimal recommended stable skill:** Created `docs/skills/stable-fullstack-sync-ai/SKILL.md` targeting only the 7 production tools with no experimental adaptive defaults.
- **Experimental adaptive skill:** Kept strictly separate and clearly labeled experimental (existing `docs/skills/experimental-adaptive-mcp/`).
- **Verification:** Verified locally over real MCP stdio startup, 7-tool discovery, config resolution, project-root handling, `scan_project` + `get_findings`, invalid-config error handling, and clean shutdown.

---

## 8. Codex Integration (`F7.4` / Phase F)

- **Environment check:** `which codex` confirmed `codex` CLI is **not installed** in this environment.
- **Honest documentation:** `docs/integrations/cursor-and-codex.md` and `README.md` explicitly mark Codex setup as **documented manual guidance — not locally verified**, provide the standard stdio entrypoint (`fullstack-sync-ai mcp`), do not invent unverified Codex config schemas, do not touch global Codex directories, and do not access credentials.

---

## 9. Developer Diagnostics (`F7.5` / Phase G)

Implemented `runDoctor()` in `packages/core/src/doctor.ts` and `packages/core/src/doctor.test.ts` (`2/2` passed):

- **9 prerequisite & runtime checks:** Node.js version (`>=22`), project root readability/permissions, configuration JSON & Zod validation, experimental MCP config notice, frontend root boundary & `.ts`/`.tsx` file count, `tsconfig.json` availability, OpenAPI 3.x JSON parsing & operation count, supported analyzer capabilities summary, and MCP stdio entrypoint readiness.
- **Actionable structured diagnostics:** Every check reports `id`, `component`, `severity` (`ok` / `warning` / `error`), `message`, optional `path`, optional `suggestion`, and overall `canScan` boolean. Stack traces are suppressed by default; detailed metadata is opt-in via `--debug` or `--format json`.
- **Zero unnecessary prerequisites:** Does not require Docker, `.NET SDK`, databases, or paid APIs, and never auto-installs missing dependencies.

---

## 10. Package Architecture (`F7.6` / Phase H)

Designed the smallest maintainable distribution model in `scripts/pack-preview.mjs` (`pnpm pack:preview`):

- **Single consolidated developer-preview tarball** (`fullstack-sync-ai-0.1.0-preview.1.tgz`, `"private": true`) instead of publishing 9 internal `@fssync/*` packages separately.
- **Bundled runtime artifacts:** Compiled `dist/` outputs (`.js` + `.d.ts`) of the 9 runtime packages (`openapi`, `graph`, `react-analyzer`, `core`, `context`, `retrieval`, `reporter`, `cli`, `mcp-server`), with internal `@fssync/*` ESM specifiers rewritten to relative paths, plus `schemas/fssync.config.schema.json` and `README.md`.
- **Exposed binaries:** `fullstack-sync-ai`, `fssync`, `fssync-mcp`.
- **Runtime dependencies (4):** `@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod`.
- **Automated exclusion audit:** Built into `scripts/pack-preview.mjs`; verifies `0` forbidden matches (`@fssync/eval`, `fixtures/`, `.env`, `.local/`, `.cursor/mcp.json`, transcripts, credentials, `.test.ts`, `node_modules`).
- **Final tarball metrics:** `261,773` B gzipped (`1,150,772` B unpacked), `159` files, `0` forbidden matches.

---

## 11. Clean Installation Results (`F7.6` & `F7.8` / Phases H & J)

Installed `fullstack-sync-ai-0.1.0-preview.1.tgz` via `pnpm add -D` into a completely detached disposable directory containing spaces and non-ASCII characters (`/tmp/fssync-final-e2e-*/demo project čćž`) and verified all 10 steps without referencing the source monorepo:

| Step | Action | Verified Result |
| --- | --- | --- |
| 1 | Local tarball install (`pnpm add -D`) | `node_modules/.bin/fullstack-sync-ai` present; `--version` -> `0.1.0-preview.1`; `--help` lists all 6 subcommands |
| 2 | `init --dry-run --json` + `init` | Discovery `confirmed`; `fssync.config.json` generated |
| 3 | `doctor --format json` | `ok: true`, `canScan: true`, `9/9` checks passed |
| 4–5 | Introduce missing `author` field, run `scan` + `explain` | Exit `1`, `1` error (`MISSING_REQUIRED_REQUEST_FIELD`), `explain` output verified |
| 6 | `impact --operation "GET /api/books" --format json` | `impactedCount: 3` (`GET /api/books`, `loadBooks`, `BooksPage`) |
| 7–8 | `fullstack-sync-ai mcp` over stdio | `7` production tools discovered; `scan_project` OK; `get_findings` returned `1` finding; clean shutdown |
| 9–10 | Restore `author` field and re-scan | Exit `0`, `0` errors, `2/2` matched calls |

---

## 12. Multi-Project Evaluation (`F7.7` / Phase I)

Evaluated across **7 deterministic synthetic fixtures** (including a **512-file explicitly synthetic scale repository**; live Synprivx and Synprivy were untouched):

| # | Fixture (Label) | Discovery | Doctor | Files | Calls (Matched / Unresolved) | Findings | Scan / Graph Time | Graph (Nodes / Edges) | MCP Prod / Adaptive Bytes (<=16 KB) |
| --- | --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| 1 | `1-small-react-openapi` (`synthetic-small`) | `confirmed` (`13ms`) | `ok` | 1 | `1 / 0` | `0` | `423ms` / `531ms` | `5 / 3` | `1,959 B` / `2,481 B` (`true`) |
| 2 | `2-multi-feature-frontend` (`synthetic-multi-feature`) | `confirmed` (`1ms`) | `ok` | 4 | `3 / 0` | `1` err (`INVALID_ENUM_VALUE`) | `268ms` / `457ms` | `17 / 9` | `2,038 B` / `3,537 B` (`true`) |
| 3 | `3-monorepo-fe-be` (`synthetic-monorepo`) | `confirmed` (`1ms`) | `ok` | 1 | `1 / 0` | `0` | `218ms` / `438ms` | `5 / 3` | `1,900 B` / `2,387 B` (`true`) |
| 4 | `4-multiple-api-clients` (`synthetic-multi-client`: `fetch`, `axios`, `axios.create`) | `confirmed` (`1ms`) | `ok` | 1 | `3 / 0` | `0` | `222ms` / `434ms` | `9 / 6` | `1,748 B` / `2,769 B` (`true`) |
| 5 | `5-ambiguous-openapi` (`synthetic-ambiguous`) | `ambiguous` (`0ms`) | `ok` (after explicit config) | 1 | `1 / 0` | `0` | `206ms` / `474ms` | `4 / 2` | `1,723 B` / `2,265 B` (`true`) |
| 6 | `6-dynamic-unresolved` (`synthetic-dynamic-patterns`) | `confirmed` (`1ms`) | `ok` | 1 | `1 / 1` | `1` warn (`UNRESOLVED_CALL`, `0` err) | `210ms` / `431ms` | `5 / 2` | `1,926 B` / `2,540 B` (`true`) |
| 7 | `7-synthetic-512-files` (`synthetic-scale-512`, **explicitly synthetic**) | `confirmed` (`5ms`) | `ok` | **512** | `32 / 0` | `0` (`0` false positives) | **`1,122ms`** / **`1,887ms`** | **`1,104 / 2,544`** | `11,070 B` / `15,976 B` (`true`) |

Every fixture achieved `mcpScanOk: true`, zero false positives, accurate ambiguity/unresolved distinction, and strict serialized UTF-8 ceiling adherence (`15,976 B <= 16,000 B` even on the 512-file synthetic graph).

---

## 13. Example Developer Workflow (`F7.8` / Phase J)

Added a minimal synthetic sample project under `examples/minimal-react-openapi/` (`package.json`, `tsconfig.json`, `openapi.json`, `fssync.config.json`, `src/BooksPage.tsx`, `README.md`) and verified `doctor`, `scan`, `impact`, and the full 10-step mismatch -> fix -> re-scan workflow on a disposable copy without modifying any real application.

---

## 14. Security and Privacy

- **Non-execution guarantee:** Extended `tests/no-execute.test.ts` (`6/6` passed) so `discoverProject` and `runDoctor` are verified alongside `scanProject` against `fixtures/broken-project/apps/web/src/do-not-execute.ts`.
- **Boundary & redaction preservation:** No security boundary was relaxed. Symlink escapes remain blocked, `.env*` and ignored directories remain excluded, auth headers and sensitive query parameters remain redacted, and experimental source excerpts remain freshness-verified and marked `sourceUntrusted: true`.
- **Privacy disclosure:** `README.md` and `docs/developer-preview-guide.md` state clearly that while the scanner makes zero network calls, an MCP client (Cursor/Codex) receives tool payloads and may send them to its configured LLM provider.
- **Preserved protected artifacts:** Confirmed `HEAD` unchanged (`7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`), historical `F6.6f`/`F6.6g` reports untouched, `~/.cursor/mcp.json` untouched (`2026-11-24`), and temporary `/tmp/f7-productization-20261128` cleaned up.

---

## 15. Supported Technologies

- **Implemented & Verified:** React + TypeScript (`.ts`, `.tsx`), `fetch`, `window.fetch` / `globalThis.fetch`, `axios`, `axios.create({ baseURL })`, local pass-through wrappers, React components/hooks, Zustand `create(...)` stores & selectors, local OpenAPI 3.x JSON (`#/` refs), Node.js `>=22` (verified on `v24.14.1`), and informational discovery of pnpm/npm/yarn workspaces and ASP.NET Core `.csproj` / `.sln` markers.
- **Not Implemented (Explicitly Excluded):** OpenAPI YAML, Swagger 2.0, remote `$ref`/HTTP OpenAPI fetching, `.js`/`.jsx`, backend C#/server AST parsing, GraphQL, Vue/Angular/Svelte, embeddings, vector databases, cloud SaaS services, telemetry uploads.

---

## 16. Experimental Retrieval Limitations

- **Adaptive graph-first retrieval (`F6.6g`):** Remains opt-in (`mode: "experimental-adaptive-graph-first"`). In the accepted `F6.6g` 18-session Synprivx benchmark, it achieved `0/18` spills, `100/100` correctness parity, and `-15.9%` uncached input reduction, but increased cross-layer total session tokens by `+11.3%` (`T1` `cacheRead` amplification), leaving promotion gates G3/G5 unmet.
- **Composite operation (`analyze_api_change`, `F6.6h.2`):** Remains opt-in (`--experimental-tools` / `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1`). Offline payload reduction (`-71%` to `-72%` bytes) is verified; live coding-agent session-token impact is unverified.
- **Embeddings:** Remain deferred.

---

## 17. Final Test Results

All validations executed after final edits (single bounded runs; no isolated-rerun substitution):

| Check | Command | Exact Result | Duration | Exit Code |
| --- | --- | --- | --- | ---: |
| Build | `pnpm build` | `10/10` packages compiled | ~11s | `0` |
| Lint | `pnpm lint` | `0` errors, `0` warnings | ~3s | `0` |
| Typecheck | `pnpm typecheck` | `10/10` packages passed | ~9s | `0` |
| Full bounded TS test suite | `pnpm test:release` (`vitest run --maxWorkers=2`) | **`44/44` files passed, `378/378` tests passed, `0` failed, `0` skipped** | `121.06s` | `0` |
| Python telemetry suite | `python3 -m unittest discover -s tools/agent-telemetry -p 'test_*.py' -v` | **`10/10` passed, `0` failed, `0` skipped** | `2.033s` | `0` |
| Python pilot/policy suite | `python3 -m unittest discover -s tools/agent-telemetry/f6_6c_pilot -p 'test_*.py' -v` | **`20/20` passed, `0` failed, `0` skipped** | `1.079s` | `0` |
| Preview tarball build & audit | `node scripts/pack-preview.mjs --out-dir ...` | `261,773 B`, `159` files, `0` forbidden matches | `0.78s` | `0` |
| Clean tarball 10-step E2E (spaces + non-ASCII path + stdio MCP) | Disposable `demo project čćž` | **10/10 steps passed** | `10.17s` | `0` |

*(Note: `pnpm test:release` includes all unit tests, CLI integration tests, `tests/no-execute.test.ts`, real MCP stdio tests including `analyze-api-change.test.ts`, `discovery.test.ts`, `doctor.test.ts`, `cli.test.ts`, and both stabilized `mcp-benchmark.test.ts` multi-subprocess tests.)*

---

## 18. Exact Changed-File Inventory

The working tree on branch `feature/context-budget-optimization` already contained earlier uncommitted `F6.3d–F6.6g` work prior to this campaign. Below is the exact inventory of files modified or added **specifically by this `F6.6h` + `F7` Productization Campaign**:

### Modified Files (13)

1. `vitest.config.ts` — bounded default Vitest worker concurrency (`maxWorkers <= 2`).
2. `package.json` — added `test:release` and `pack:preview` scripts.
3. `packages/eval/src/mcp-benchmark.test.ts` — parallelized 6 read-only CLI rejection subprocesses and added explicit `60_000ms` per-test timeouts on the 2 multi-subprocess integration tests.
4. `packages/core/src/config.ts` — added backward-compatible optional `$schema` and `mcp` fields plus `FSSYNC_CONFIG_JSON_SCHEMA`.
5. `packages/core/src/index.ts` — exported discovery, doctor, and config schema APIs.
6. `apps/cli/package.json` — added `fullstack-sync-ai` bin entry alongside `fssync`.
7. `apps/cli/src/main.ts` — implemented `init` (`--dry-run`, `--json`, `--force`), `doctor` (`--debug`, `--format json`), `explain`, `impact`, `mcp` (`--experimental-tools`), `--version`, and consistent exit codes.
8. `apps/cli/src/help.ts` — updated CLI help text for all subcommands, options, and exit codes.
9. `apps/mcp-server/src/session.ts` — added `analyzeApiChange(...)` with pre/post freshness checks.
10. `apps/mcp-server/src/server.ts` — added opt-in `experimentalTools` registration (default `false`).
11. `apps/mcp-server/src/main.ts` — wired `--experimental-tools` / `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1`.
12. `tests/no-execute.test.ts` — added non-execution assertions for `discoverProject` and `runDoctor`.
13. `README.md` — upgraded to developer-preview documentation.

### Newly Added Files (22)

1. `docs/roadmap/f7-productization-campaign.md`
2. `docs/roadmap/f7-productization-progress.md`
3. `docs/iterations/f7-productization-campaign-report.md`
4. `apps/mcp-server/src/analyze-api-change.ts`
5. `apps/mcp-server/src/analyze-api-change.test.ts`
6. `packages/core/src/discovery.ts`
7. `packages/core/src/discovery.test.ts`
8. `packages/core/src/doctor.ts`
9. `packages/core/src/doctor.test.ts`
10. `apps/cli/src/explain.ts`
11. `apps/cli/src/cli.test.ts`
12. `schemas/fssync.config.schema.json`
13. `docs/skills/stable-fullstack-sync-ai/SKILL.md`
14. `docs/integrations/cursor-and-codex.md`
15. `docs/developer-preview-guide.md`
16. `scripts/pack-preview.mjs`
17. `examples/minimal-react-openapi/README.md`
18. `examples/minimal-react-openapi/package.json`
19. `examples/minimal-react-openapi/tsconfig.json`
20. `examples/minimal-react-openapi/fssync.config.json`
21. `examples/minimal-react-openapi/openapi.json`
22. `examples/minimal-react-openapi/src/BooksPage.tsx`

---

## 19. Remaining Developer-Preview Blockers

1. **License selection:** No open-source license has been chosen yet (`UNLICENSED` / `"private": true`). Public release or npm publication is blocked until a license is selected.
2. **Codex local verification:** `codex` CLI was unavailable in this environment; Codex MCP registration has not yet been tested end-to-end against a real Codex binary.
3. **External real-world repositories:** Generalization beyond Synprivx was validated on 7 deterministic synthetic fixtures (up to 512 files); testing on 2–3 additional authorized real-world React + OpenAPI codebases will expose real-world OpenAPI/wrapper edge cases before public beta.
4. **Live evaluation of `analyze_api_change`:** Offline payload savings (`-71%` to `-72%`) are proven, but live coding-agent session-token impact remains unverified.

---

## 20. Recommended Next Release Steps

1. **Architect review & commit split:** Review the uncommitted changes and split into clean reviewable commits (or PRs): (a) F6.6h.1 test stabilization, (b) F6.6h.2 opt-in `analyze_api_change`, (c) F7.1–F7.5 CLI/discovery/schema/doctor/integrations, (d) F7.6–F7.8 packaging/example/docs.
2. **Internal dogfooding via local tarball:** Distribute `pnpm pack:preview` tarballs to 2–3 internal developers/projects (`React + TypeScript + OpenAPI 3.x JSON`) to collect real onboarding & `doctor` feedback.
3. **Verify Codex MCP directly** once `codex` CLI is installed in a test environment, and update `docs/integrations/cursor-and-codex.md` with verified config syntax.
4. **Select a license** (e.g., MIT or Apache-2.0) before considering any public `0.2.0-beta.1` release.
5. **Optional future benchmark (separate campaign):** Run a small controlled live comparison of opt-in `analyze_api_change` vs multi-call stable MCP on cross-layer API changes before deciding whether any composite tool warrants promotion.
