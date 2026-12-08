# F6.6b — Controlled Live MCP Benchmark Report

- **Generated at:** `2026-11-27T12:04:39.540Z`
- **Campaign status:** Completed within bounds — elapsed wall-clock `12096.683 ms` vs. `1800000 ms` ceiling
- **Machine-readable report:** `docs/iterations/f6-6b-controlled-mcp-benchmark.json`
- **Raw MCP stdio transcript:** `docs/iterations/f6-6b-controlled-mcp-benchmark-raw.json`
- **Scope boundary:** **Retrieval evaluation over real built MCP stdio server only.** Controlled coding-agent experiments were **not executed** (`supportedWithoutAdditionalPaidApi: false`); coding-agent correctness, actual model token consumption, agent tool calls, and agent execution time are explicitly `unavailable`.

## 1. Protocol, Bounds & Plan Reconciliation

- **Dataset:** `synprivx-f6-3d-v2` (v`2.0.0`)
- **Frozen tasks (6):** `content-editor-editorial-flow`, `saved-bookmark-removal`, `concurrent-mutation-rollback`, `explore-search-pagination`, `auth-cache-isolation`, `api-contract-changes`
- **Reconciliation:** Reconciled F6.6a Section 5.2 (7-task synprivx-f6-3d-v2 suite) with the F6.6b Architect hard bound (max 6 tasks x 2 modes x 3 measured repetitions + 1 warm-up per mode). Froze 6 tasks from synprivx-f6-3d-v2 before running (excluding reader-bookmark-sync strictly for the 6-task cap), preserving all 3 F6.6a Phase-1 pilot tasks, balanced 3 dependencies / 3 dependents directions, all 3/3 relevant diagnostics, the 1/1 task-relevant analysis omission, and the 1/1 outside-frontend-scope backend handler requirement.
- **Hard bounds enforced:** `6` tasks × `2` modes × `3` measured cached repetitions + `1` unmeasured cold-start warm-up per mode; wall-clock ceiling `1800000 ms` (30 min).
- **Identical budget across both arms:** `characterBudget = 16000` UTF-16 code units; MCP UTF-8 cap `262144` bytes.
- **Pinned payload tokenizers (serialized JSON payload only):** `gpt-tokenizer@4.1.2` (`o200k_base` and `cl100k_base`).
- **Protocol config SHA-256:** `2d11847464b22b3600f019e48205274edbabb11515d35bce72d17b623a10e369`
- **Frozen tasks & labels SHA-256:** `30d4cd13e17964146b2d498e681c79abc1526d3c6dc78f346193c9ee2339cf2f`

### Compared Modes (Zero Tuning, Production Default Preserved)

- **Control Arm A — Production MCP (mode omitted, format="compact", includeSnippets=true)** (`production-compact-snippets`): Production get_task_context default path (mode omitted); description is stored as metadata only (descriptionUsedForRetrieval: false); bounded AST snippets enabled.
- **Treatment Arm B — Experimental Compact Hybrid MCP (mode="experimental-hybrid")** (`experimental-hybrid-compact`): Explicit opt-in mode="experimental-hybrid" with server-enforced F6.5c defaults: compact (0.2.0-experimental-compact), rank-first, diagnosticScopeHops=1, maxOneHopDiagnostics=6, RRF k=60 (graph 0.55 / BM25 0.45), orphan preservation enabled, fail-closed receipt & freshness verification.

## 2. Provenance, Environment & Honest Gaps

### 2.1 Environment & Scanner Repository

- **Runtime:** Node `v24.22.1`, pnpm `12.18.0`, `linux/x64`, CPU `unknown` (`12` logical cores)
- **Built MCP server:** `apps/mcp-server/dist/main.js` (SHA-256: `ebf50e48993e785bd3d094f5edd4111e32134d9d2431b47bafa37c73cf66aa14`)
- **Scanner Git state:** `gitAvailable=true`, branch `master`, HEAD `400d2208c2c47fca33f600ee6da4a3304dd309d8`, `workingTreeClean=false`, unstaged diff SHA-256 `d44873a57519921094f3e45639cba4d34345ed1ec17b683936ca12dae87854c4`

| Scanner Input File | SHA-256 |
| --- | --- |
| `apps/mcp-server/dist/main.js` | `ebf50e48993e785bd3d094f5edd4111e32134d9d2431b47bafa37c73cf66aa14` |
| `apps/mcp-server/src/server.ts` | `92743d0621c289c8009d95bfb31cb4bc58d7759e26c59328e2a3d5853bffb2c3` |
| `apps/mcp-server/src/session.ts` | `36af385e6442fbd48d335bf72b47e922aae227d74b7e4c49e2e4765373084409` |
| `apps/mcp-server/src/hybrid-context.ts` | `a42f06f49321c9dbcc76f1245185cd871006c47214be6eae5a32db13d1c320d1` |
| `packages/retrieval/src/hybrid-context.ts` | `8c3f9a896e5a35e39e55038717a093cc26604963790bbf3a7ebe4090d7e5c55b` |
| `packages/context/src/compact.ts` | `85a7873d538e6eb8e428a2f84862b4f73ea04606ca638044d201cca398536225` |
| `packages/eval/src/dataset.ts` | `8352763f81d22530aee9c33dc118c211373420ef199d186a68974d4c14c9fe70` |
| `packages/eval/src/mcp-benchmark.ts` | `0a8860b4755e9936c6ba9d52b545275601fd99b40112636f98e4de6801cc0afa` |
| `packages/eval/src/mcp-benchmark-cli.ts` | `00c3f6f790229e1ab6bdcd95e842d791c9399d5b1cd7e4d2e48db0476add5f3e` |

### 2.2 Target Provenance (`/eval-target`)

- **Target kind:** `read-only-partial-synprivx-target` (`/eval-target`)
- **Current Target Git state (before / after):** **`unverifiable`** / **`unverifiable`** (`gitAvailable=false`, `gitHead=null`, `workingTreeClean=null`). Target directory does not expose an accessible Git repository (.git missing or git command failed); current commit SHA and working-tree cleanliness are unverifiable.
- **Historical `provenance.txt`:** present=`true`, SHA-256=`340ac2b40d0ff0dde8ec48f3fdd4514d2de4711c00dddaa64b66777ac6a3ec0b`, status=`historical-evidence-only`, `proofOfCurrentState=false` (Historical metadata file copied with read-only partial target; NOT proof of current Git commit or working-tree cleanliness. Current Git state is never inferred from this file.)
- **Target config (`fssync.config.json`):** SHA-256 `45242daa7ffedbd6f927c9dd301ee4e778dc01f3f0434416f13326bacf2a3a3c` (stable during run: `true`)
- **Target OpenAPI (`openapi.json`):** SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (matches pinned dataset SHA-256: `true`, operations: `37/37`, stable: `true`)
- **Target tsconfig (`apps/web/tsconfig.json`):** SHA-256 `0870725828890efa165627b682ba57135317ca2c5e3534350c95a75c7d1b4e67` (stable: `true`)
- **Analyzed frontend files:** `47` before / `47` after; content fingerprint `5b53bf04366845f23ae56f92f2f670562cbc85376fbbcc41e783009e2f6aabe3`; `inputsStableDuringRun=true` (`changedDuringRun=0`); target files referenced in MCP responses: `35` (all SHA-256 hashes recorded in JSON artifact).

### 2.3 Explicit Provenance Gaps

- target-git-state-unverifiable: Target directory has no accessible .git metadata; current Git commit and working-tree cleanliness are explicitly marked unverifiable (historical provenance.txt is not proof of current state).
- coding-agent-effectiveness-unavailable: Controlled coding-agent experiments are unavailable without additional paid API usage; task correctness, actual model token consumption, agent tool calls, and agent execution time are reported as unavailable.

## 3. Coding-Agent Experiment Availability Assessment

- **Supported without additional paid API usage:** `false` (executed: `false`)
- **Reason:** Controlled coding-agent experiments are unavailable in this isolated sandbox without additional paid API usage: no offline local LLM/coding-agent runner with identical model controls and token/tool telemetry is available, network access to external model providers is prohibited, and /eval-target is a read-only partial frontend-only Synprivx snapshot without backend code, node_modules, or Git metadata.
- **Unavailable metrics (explicitly marked unavailable):** `taskCorrectness`, `actualModelTokenConsumption`, `agentToolCalls`, `agentExecutionTimeMs`
- **Metric boundary:** All token numbers in this F6.6b report are deterministic local BPE tokenizer counts (gpt-tokenizer@4.1.2 o200k_base and cl100k_base) of serialized MCP response payloads only. They measure retrieval payload size and are NOT actual model token consumption, prompt-cache usage, or coding-agent task effectiveness.

## 4. Aggregate Retrieval Comparison (6 Frozen Tasks × 3 Cached Repetitions @ 16,000 Chars)

| Metric | Control Arm A (`production-compact-snippets`) | Treatment Arm B (`experimental-hybrid-compact`) | Observed Delta (B − A) |
| --- | ---: | ---: | ---: |
| Measured calls completed (errors / integrity failures) | 18/18 (0 / 0) | 18/18 (0 / 0) | — |
| Repeat determinism (canonical / raw) | 6/6 / 0/6 | 6/6 / 6/6 | — |
| Total UTF-16 chars (mean/task) | 87,199 (14,533) | 95,852 (15,975) | +8653 |
| Total UTF-8 bytes (mean/task) | 87,247 (14,541) | 95,904 (15,984) | +8657 |
| Payload `o200k_base` tokens (mean/task) *(payload-only)* | 27,278 (4,546) | 30,022 (5,004) | +2744 |
| Payload `cl100k_base` tokens (mean/task) *(payload-only)* | 26,827 (4,471) | 29,521 (4,920) | +2694 |
| Mean source text share of payload | 52.36% | 54.41% | +2.05 pp |
| Analyzable requirements (`Complete / Partial / Missing` of 22; +1 outside-scope) | `11 / 6 / 5` | `14 / 2 / 6` | +3 complete |
| Analyzable required code fragments | `46/62` (74.19%) | `39/62` (62.9%) | -7 frags |
| Graph IR relevant units (micro snapshot recall) | `59/59` (100%) | `44/59` (74.58%) | -15 units |
| Relevant OpenAPI operations retained | `17/17` | `17/17` | +0 |
| Relevant diagnostics retained (total returned) | `3/3` (44 total) | `3/3` (40 total) | +0 rel / -4 total |
| Task-relevant `analysisOmissions` retained (total returned) | `0/1` (0 total) | `1/1` (1 total) | +1 |
| Snippets / chunks retained (unique source lines) | 86 (1268 lines) | 98 (1357 lines) | +12 |
| Server startup + MCP handshake (ms) *(separate)* | 641.161 ms | 629.266 ms | -11.89 ms |
| Cold-start warm-up latency (ms) *(graph/index build; separate)* | 2782.653 ms | 3546.68 ms | +764.03 ms |
| Cached retrieval latency — median of task medians [min..max] (ms) | 35.574 [9.592..48.874] | 49.669 [33.006..65.482] | +14.1 ms |

## 5. Cold-Start vs. Cached Session Timing Boundaries

| Mode | Tool Discovery Preserved | Startup + Handshake (ms) | Warm-Up Task | Cold-Start Warm-Up (ms) | Server `cached` / `analysisMs` / `assemblyMs` | Warm-Up Integrity | Stderr Bytes |
| --- | --- | ---: | --- | ---: | --- | --- | ---: |
| `production-compact-snippets` | YES (7/7) | 641.161 | `content-editor-editorial-flow` | 2782.653 | `false` / `2710` / `30` | PASS | 0 |
| `experimental-hybrid-compact` | YES (7/7) | 629.266 | `content-editor-editorial-flow` | 3546.68 | `null` / `null` / `null` | PASS | 0 |

## 6. Per-Task & Per-Mode Measured Results

| Task | Mode | Chars (UTF-16) | Bytes (UTF-8) | `o200k` | `cl100k` | Src% | Reqs (`C/P/M_an`) | Frags | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Cached Lat ms (reps) | Integrity / Det |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | --- | --- | --- |
| `content-editor-editorial-flow` | `prod-compact` | 15885 | 15887 | 5017 | 4922 | 46.52% | `4/1/1` | `16/20` | `8/8` | `0/0` (2) | `0/1` (0) | 34.903 (34.903, 38.498, 29.596) | OK / det |
| `content-editor-editorial-flow` | `exp-hybrid` | 15951 | 15959 | 4994 | 4914 | 46.02% | `2/1/3` | `8/20` | `8/8` | `0/0` (8) | `1/1` (1) | 46.116 (37.895, 46.116, 46.408) | OK / det |
| `saved-bookmark-removal` | `prod-compact` | 15970 | 15971 | 5197 | 5116 | 46.36% | `2/1/0` | `8/10` | `4/4` | `2/2` (9) | `0/0` (0) | 36.245 (36.245, 37.619, 32.726) | OK / det |
| `saved-bookmark-removal` | `exp-hybrid` | 15969 | 15972 | 5168 | 5078 | 48.76% | `2/0/1` | `6/10` | `4/4` | `2/2` (9) | `0/0` (0) | 52.399 (45.8, 52.399, 53.607) | OK / det |
| `concurrent-mutation-rollback` | `prod-compact` | 8595 | 8595 | 2438 | 2404 | 56.97% | `2/1/0` | `7/7` | `0/0` | `1/1` (11) | `0/0` (0) | 10.004 (10.004, 10.132, 9.592) | OK / det |
| `concurrent-mutation-rollback` | `exp-hybrid` | 15968 | 15974 | 4884 | 4843 | 58.5% | `3/0/0` | `7/7` | `0/0` | `1/1` (6) | `0/0` (0) | 47.243 (47.243, 50.533, 43.486) | OK / det |
| `explore-search-pagination` | `prod-compact` | 15957 | 15971 | 5325 | 5247 | 40.85% | `1/0/3` | `4/10` | `3/3` | `0/0` (3) | `0/0` (0) | 34.693 (34.693, 34.125, 34.862) | OK / det |
| `explore-search-pagination` | `exp-hybrid` | 15967 | 15989 | 5137 | 5056 | 50.07% | `2/0/2` | `6/10` | `3/3` | `0/0` (3) | `0/0` (0) | 42.762 (42.845, 42.762, 33.006) | OK / det |
| `auth-cache-isolation` | `prod-compact` | 15240 | 15254 | 4601 | 4509 | 60.91% | `1/1/1` | `5/9` | `1/1` | `0/0` (8) | `0/0` (0) | 41.273 (43.416, 40.211, 41.273) | OK / det |
| `auth-cache-isolation` | `exp-hybrid` | 15997 | 16007 | 4984 | 4870 | 58.62% | `2/1/0` | `6/9` | `1/1` | `0/0` (7) | `0/0` (0) | 52.095 (65.482, 52.095, 42.029) | OK / det |
| `api-contract-changes` | `prod-compact` | 15552 | 15569 | 4700 | 4629 | 62.56% | `1/2/0` | `6/6` | `1/1` | `0/0` (11) | `0/0` (0) | 44.361 (48.874, 44.361, 42.884) | OK / det |
| `api-contract-changes` | `exp-hybrid` | 16000 | 16003 | 4855 | 4760 | 64.5% | `3/0/0` | `6/6` | `1/1` | `0/0` (7) | `0/0` (0) | 58.161 (60.749, 58.161, 42.521) | OK / det |

## 7. Budget Omissions, Diagnostics & Per-Requirement Coverage Details

| Task | Mode | Budget Truncated | Omitted Nodes | Omitted Edges | Omitted Ops | Omitted Diags | Omitted AnalysisOmissions | Omitted Snippets/Chunks |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `content-editor-editorial-flow` | `prod-compact` | true | 3 | 3 | 0 | 17 | 1 | 26 |
| `content-editor-editorial-flow` | `exp-hybrid` | true | 0 | 0 | 0 | 4 | 0 | 86 |
| `saved-bookmark-removal` | `prod-compact` | true | 0 | 0 | 0 | 12 | 0 | 25 |
| `saved-bookmark-removal` | `exp-hybrid` | true | 0 | 0 | 0 | 4 | 0 | 80 |
| `concurrent-mutation-rollback` | `prod-compact` | false | 0 | 0 | 0 | 0 | 0 | 0 |
| `concurrent-mutation-rollback` | `exp-hybrid` | true | 0 | 0 | 2 | 19 | 1 | 47 |
| `explore-search-pagination` | `prod-compact` | true | 0 | 0 | 0 | 17 | 0 | 35 |
| `explore-search-pagination` | `exp-hybrid` | true | 0 | 0 | 0 | 7 | 0 | 79 |
| `auth-cache-isolation` | `prod-compact` | true | 10 | 11 | 0 | 57 | 2 | 22 |
| `auth-cache-isolation` | `exp-hybrid` | true | 0 | 0 | 5 | 36 | 0 | 87 |
| `api-contract-changes` | `prod-compact` | true | 0 | 0 | 0 | 15 | 0 | 9 |
| `api-contract-changes` | `exp-hybrid` | true | 0 | 0 | 2 | 3 | 0 | 90 |

### 7.1 Returned Relevant Diagnostics & Analysis Omissions

| Task | Mode | Retained Relevant Diagnostics | Returned Analysis Omissions (`file:line:reason`) |
| --- | --- | --- | --- |
| `content-editor-editorial-flow` | `prod-compact` | — | — |
| `content-editor-editorial-flow` | `exp-hybrid` | — | `apps/web/src/features/admin/ContentEditorPage.tsx:314:unresolved` |
| `saved-bookmark-removal` | `prod-compact` | `diagnostic:apps/web/src/features/bookmarks/savedLibrary.ts:16:unresolved-callee`, `diagnostic:apps/web/src/features/bookmarks/SavedPage.tsx:290:unresolved-callee` | — |
| `saved-bookmark-removal` | `exp-hybrid` | `diagnostic:apps/web/src/features/bookmarks/savedLibrary.ts:16:unresolved-callee`, `diagnostic:apps/web/src/features/bookmarks/SavedPage.tsx:290:unresolved-callee` | — |
| `concurrent-mutation-rollback` | `prod-compact` | `diagnostic:apps/web/src/features/bookmarks/savedLibrary.ts:90:unresolved-callee` | — |
| `concurrent-mutation-rollback` | `exp-hybrid` | `diagnostic:apps/web/src/features/bookmarks/savedLibrary.ts:90:unresolved-callee` | — |
| `explore-search-pagination` | `prod-compact` | — | — |
| `explore-search-pagination` | `exp-hybrid` | — | — |
| `auth-cache-isolation` | `prod-compact` | — | — |
| `auth-cache-isolation` | `exp-hybrid` | — | — |
| `api-contract-changes` | `prod-compact` | — | — |
| `api-contract-changes` | `exp-hybrid` | — | — |

### 7.2 Per-Requirement Evidence Coverage Breakdown

| Task | Requirement | Scope | Prod (`status`, frags) | Hybrid (`status`, frags) |
| --- | --- | --- | --- | --- |
| `content-editor-editorial-flow` | `ev-editor-persist-mutation` | `analyzable` | `complete` (4/4) | `complete` (4/4) |
| `content-editor-editorial-flow` | `ev-editor-form-payload` | `analyzable` | `complete` (3/3) | `missing` (0/3) |
| `content-editor-editorial-flow` | `ev-editor-publication-block` | `analyzable` | `complete` (3/3) | `missing` (0/3) |
| `content-editor-editorial-flow` | `ev-editor-role-actions` | `analyzable` | `complete` (4/4) | `missing` (0/4) |
| `content-editor-editorial-flow` | `ev-editor-dynamic-transitions` | `analyzable` | `missing` (0/2) | `complete` (2/2) |
| `content-editor-editorial-flow` | `ev-editor-form-generation-guard` | `analyzable` | `partial` (2/4) | `partial` (2/4) |
| `saved-bookmark-removal` | `ev-saved-inactive-tab-gating` | `analyzable` | `partial` (0/2) | `complete` (2/2) |
| `saved-bookmark-removal` | `ev-saved-run-removal-orchestration` | `analyzable` | `complete` (4/4) | `complete` (4/4) |
| `saved-bookmark-removal` | `ev-saved-take-restore-helpers` | `analyzable` | `complete` (4/4) | `missing` (0/4) |
| `concurrent-mutation-rollback` | `ev-rollback-claim-guard` | `analyzable` | `complete` (2/2) | `complete` (2/2) |
| `concurrent-mutation-rollback` | `ev-rollback-restore-isolated` | `analyzable` | `complete` (3/3) | `complete` (3/3) |
| `concurrent-mutation-rollback` | `ev-rollback-captured-userid` | `analyzable` | `partial` (2/2) | `complete` (2/2) |
| `explore-search-pagination` | `ev-explore-debounce` | `analyzable` | `missing` (0/2) | `missing` (0/2) |
| `explore-search-pagination` | `ev-explore-two-char-rule` | `analyzable` | `missing` (0/2) | `missing` (0/2) |
| `explore-search-pagination` | `ev-explore-kategorija-param` | `analyzable` | `missing` (0/2) | `complete` (2/2) |
| `explore-search-pagination` | `ev-explore-public-api-wrappers` | `analyzable` | `complete` (4/4) | `complete` (4/4) |
| `auth-cache-isolation` | `ev-auth-store-transitions` | `analyzable` | `partial` (2/2) | `complete` (2/2) |
| `auth-cache-isolation` | `ev-auth-require-guard` | `analyzable` | `complete` (3/3) | `complete` (3/3) |
| `auth-cache-isolation` | `ev-auth-userid-cache-keys` | `analyzable` | `missing` (0/4) | `partial` (1/4) |
| `api-contract-changes` | `ev-contract-bookmark-button` | `analyzable` | `partial` (2/2) | `complete` (2/2) |
| `api-contract-changes` | `ev-contract-content-helper` | `analyzable` | `complete` (2/2) | `complete` (2/2) |
| `api-contract-changes` | `ev-contract-saved-delete` | `analyzable` | `partial` (2/2) | `complete` (2/2) |
| `api-contract-changes` | `ev-contract-backend-handler` | `outside-frontend-scope` | `missing` (0/0) | `missing` (0/0) |

## 8. Limitations & Interpretation Boundaries

- This campaign evaluates live MCP stdio retrieval behavior and payload metrics only. It does NOT measure coding-agent task correctness, actual model token consumption, agent tool calls, or agent execution time.
- Smaller or better-covered retrieved context does NOT prove improved coding-agent effectiveness (see F6.3d.7 for prior evidence that multi-turn prefix-cache behavior can dominate live agent tokens).
- Tokenizer counts use pinned gpt-tokenizer@4.1.2 (o200k_base and cl100k_base) on serialized MCP JSON payloads only and are strictly separate from model/provider-billed token usage.
- Cold-start warm-up latency (which includes initial project graph construction, and for experimental hybrid also verified chunk/BM25 index construction) is reported separately from cached retrieval repetitions.
- Internal HybridContextIntegrityReceipt verification occurs inside the MCP server process before response return; wire-level checks verify retrieval.verified === true, schema invariants, ref integrity, budget compliance, and structuredContent parity.
- All target source text is treated strictly as untrusted data; static reachability is not runtime proof, and backend C# handlers remain outside frontend analyzer scope.

## 9. Historical Provenance & Post-Campaign Remediation Note

- **Original campaign execution:** The machine-readable report (`docs/iterations/f6-6b-controlled-mcp-benchmark.json`) and raw stdio transcript (`docs/iterations/f6-6b-controlled-mcp-benchmark-raw.json`) were generated during the original F6.6b implementation (`2026-11-27T12:04:39.540Z`) against the read-only partial `/eval-target` snapshot and are preserved **byte-for-byte** without rewriting historical hashes or timestamps.
- **Post-campaign harness & CLI hardening:** Real wall-clock deadline enforcement with process-group cleanup (`packages/eval/src/snapshot-worker.ts`), CLI output-safety hardening (`packages/eval/src/mcp-benchmark-cli.ts`), and two minor harness corrections (excluding MCP `isError` responses from `cachedLatency.samplesMs` and removing hardcoded `/eval-target` text from `assessCodingAgentAvailability`) were completed after the benchmark campaign ran.
- **Harness & CLI hash divergence:** Consequently, the recorded hashes in Section 2.1 for `packages/eval/src/mcp-benchmark.ts` (`0a8860b4755e9936c6ba9d52b545275601fd99b40112636f98e4de6801cc0afa`) and `packages/eval/src/mcp-benchmark-cli.ts` (`00c3f6f790229e1ab6bdcd95e842d791c9399d5b1cd7e4d2e48db0476add5f3e`) reflect the campaign-time harness/CLI and differ from the recovered final implementation.
- **System-under-test hash parity:** All 7 system-under-test files recorded in Section 2.1 (`apps/mcp-server/dist/main.js`, `apps/mcp-server/src/server.ts`, `apps/mcp-server/src/session.ts`, `apps/mcp-server/src/hybrid-context.ts`, `packages/retrieval/src/hybrid-context.ts`, `packages/context/src/compact.ts`, and `packages/eval/src/dataset.ts`) were independently re-verified on the host repository and match the recorded campaign SHA-256 hashes byte-for-byte.
- **Synthetic baseline vs. host Git HEAD:** Section 2.1 records DevBridge's synthetic baseline commit (`400d2208c2c47fca33f600ee6da4a3304dd309d8` on `master`), which differs from the host repository Git HEAD (`7f4bc1e` on `feature/context-budget-optimization`, whose uncommitted F6.3d–F6.6a working tree matched `400d2208` across all 218 baseline files).
- **Token metric boundary:** Payload token counts (`gpt-tokenizer@4.1.2` `o200k_base` and `cl100k_base`) measure serialized MCP JSON payloads only and do **not** represent actual provider-billed coding-agent token consumption or end-to-end task effectiveness.


