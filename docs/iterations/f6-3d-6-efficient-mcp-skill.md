# F6.3d.6 / F6.3d.6a — Efficient MCP Skill, Activation & F6.3d.7 Pilot Prep

- **Status**: Refined Skill validated and activated in Synprivx; F6.3d.7 manual pilot prepared (not run)
- **Staged Skill**: `docs/skills/synprivx-fullstack-sync-ai/SKILL.md` (`SHA-256: 8b41b256fa547c302f73a926390c4f3162089f7888bc796d5f1551340cb8596f`)
- **Activated Skill**: `/home/devuser/Desktop/example-eval-app/.cursor/skills/fullstack-sync-ai/SKILL.md` (verified identical via `sha256sum`, `cmp -s`, and `diff -u`)
- **Original Skill Backup (outside repo)**: `/home/devuser/.local/share/fssync-backups/synprivx-fullstack-sync-ai-SKILL.md.pre-f6-3d-6a.bak` (`SHA-256: 7ebfb086019610b980082c9682454d189d075d1cdc86e335f1731f5be81b0614`)

---

## 1. Refinement Summary (F6.3d.6 → F6.3d.6a)

Refinements applied to `docs/skills/synprivx-fullstack-sync-ai/SKILL.md`:
1. **Tightened size into 700–900 `o200k_base` target**: Reduced from `1,233` to **`895` `o200k_base` tokens** (`887` `cl100k_base`, `442` total words / `397` body words, `44` lines) by removing repeated tool/flag prose while preserving all routing, correctness, and safety rules.
2. **Evidence-level reading guidance**: Replaced file-level duplicate-read prohibition with evidence-level guidance — avoid re-reading covered snippet ranges, but use targeted `Read` for uncovered logic, including when `status: "complete"` snippets are insufficient for the requested behavior, or when snippets are `callsite-window`, `truncated-lines`, or budget-omitted.
3. **Separated stale/unavailable from security-rejected snippets**:
   - `snippetSummary.stale > 0` or `unavailable > 0` → treat coordinates as unreliable and `Read` directly.
   - `snippetSummary.rejected > 0` → never bypass security rejection via ordinary `Read` calls.
4. **Scoped scan follow-ups**: Clarified to call `get_scan_summary`, `get_findings`, or `get_contract_operation` after `scan_project` only when their extra detail is needed.
5. **Preserved core routing invariants**: Compact routing, `characterBudget: 16000` initial cap, intentional `direction` (`dependencies` / `dependents`, `both` only when required), no prerequisite `scan_project` before graph tools, untrusted-data boundary, and authoritative `AGENTS.md` / `.cursor/rules/engineering-safety.mdc` verification rules.

### Token & Size Comparison (`gpt-tokenizer@4.1.2`, offline payload tokenizers)

| Metric | Original Synprivx Skill | F6.3d.6 Draft | F6.3d.6a Final Skill | Delta vs Original | Delta vs Draft |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lines | 50 | 58 | **44** | -6 | -14 |
| Total words | 242 | 669 | **442** | +200 | -227 |
| Body words | 204 | 621 | **397** | +193 | -224 |
| Characters | 1,733 | 5,105 | **3,548** | +1,815 | -1,557 |
| UTF-8 bytes | 1,741 | 5,123 | **3,562** | +1,821 | -1,561 |
| `o200k_base` tokens | 407 | 1,233 | **895** | +488 | **-338 (-27.4%)** |
| `cl100k_base` tokens | 407 | 1,219 | **887** | +480 | **-332 (-27.2%)** |

---

## 2. Personal `api-contract-validation` Skill Overlap Audit (Unmodified)

Inspected `/home/devuser/.cursor/skills/api-contract-validation/SKILL.md` (`SHA-256: 7d0f82657b6d94204f2bc7253820ca1efb33`, untouched):

- **Shared scope**: Both trigger on OpenAPI/endpoint/DTO/generated-type contract changes and mention `scan_project`.
- **Minor tension on contract-change tasks**: Line 15 of the personal skill says `Scan with FullStack Sync AI MCP (scan_project → summary/findings/graph)`, which could nudge an agent on contract-edit tasks to call follow-up summary/findings/graph tools unconditionally even when `scan_project` output suffices or graph inspection is unneeded. The refined project Skill clarifies calling follow-up scan tools only when needed and avoiding unfiltered graph dumps.
- **No conflict on F6.3d.7 (`ContentEditorPage` analysis) or non-contract tasks**: The personal skill is explicitly scoped to `"When contracts change"` and will not compete on read-only behavioral/dependency analysis.
- **Aligned safety rules**: Both forbid fake UI calls, suppressing warnings, treating static scans as runtime/auth/FK proof, and committing machine-specific MCP paths or secrets.
- **Status**: Reported only; global skill was **not** modified.

---

## 3. Revalidation Against Live MCP Schema & 12 Routing Scenarios

### Live MCP `tools/list` & `tools/call` Verification (`apps/mcp-server/dist/main.js`)

- **7/7 MCP tools verified**: `scan_project`, `get_scan_summary`, `get_findings`, `get_contract_operation`, `get_dependency_graph`, `get_change_impact`, `get_task_context` — **0 mismatches**.
- **22/22 referenced parameters & enum values verified**: `format: ["v2", "compact"]`, `includeSnippets: boolean`, `characterBudget: integer`, `direction: ["dependents", "dependencies", "both"]`, `relation: ["semantic", "module", "all"]`, plus `projectPath`, `configPath`, `description`, `nodeIds`, `symbols`, `files`, `operations`, `maxDepth`, `edgeType`, `classifications`, `nodeId`, `nodeType` — **0 mismatches**.
- **Live compiled binary smoke call** (`get_task_context` on frozen Synprivx `ContentEditorPage`, `format: "compact"`, `includeSnippets: true`, `characterBudget: 16000`): `ok: true`, `isError: false`, `compactVersion: "1.0.0"`, `15,787` chars (`<= 16,000`), `8` operations, `9` files, `20` retained snippets, `0` stale/rejected/unavailable/redacted.

### 12 Routing Scenarios Revalidation

| # | Scenario | Routed action under refined Skill | Result |
| --- | --- | --- | --- |
| 1 | Known single-file edit (`Footer.tsx:12-28`) | `Read` (`offset`/`limit`); 0 MCP calls | PASS |
| 2 | Exact string search (`"Publication failed"`) | `Grep`; 0 MCP calls until seeds known | PASS |
| 3 | Architecture / API usage map (`HomePage`) | `get_task_context` (`format: "compact"`, `includeSnippets: false`, `direction: "dependencies"`, `characterBudget: 16000`); no `scan_project` | PASS |
| 4 | Cross-file mutation/cache behavior (`useLikeMutation`) | `get_task_context` (`format: "compact"`, `includeSnippets: true`, `characterBudget: 16000`); avoid re-reading covered ranges; targeted `Read` only if uncovered logic needed | PASS |
| 5 | Monolithic component inline logic (`ExplorePage`) | `get_task_context` (`compact` + snippets) → targeted `Read` for uncovered inline debounce/query lines (not budget-bump re-call) | PASS |
| 6 | Dynamic API URL template (`ContentEditorPage` `` `${action.path}` ``) | `get_task_context` (`compact` + snippets) → targeted `Read` of transition callsite & JSX buttons; backend rules not inferred from frontend | PASS |
| 7 | Known `nodeId` blast radius (`api:GET:/api/content`) | `get_change_impact`; no `scan_project`; reachability ≠ breakage | PASS |
| 8 | Operation blast radius without `nodeId` (`POST /api/content/{id}/submit`) | `get_task_context` (`format: "compact"`, `direction: "dependents"`, `characterBudget: 16000`) | PASS |
| 9 | Contract drift after API/DTO/OpenAPI edits | `scan_project`; call `get_scan_summary`/`get_findings`/`get_contract_operation` only when needed; still run required tests | PASS |
| 10 | Ambiguous symbol (`seeds.ambiguous`) | Re-query once with `{ name, file }` or exact `nodeIds` | PASS |
| 11 | Unknown or missing seed (`seeds.missing`) | Locate/verify exact names/paths via `Grep`/`Glob`; never invent seeds | PASS |
| 12a | Stale/unavailable snippets (`stale > 0` or `unavailable > 0`) | Treat coordinates as unreliable; `Read` file directly | PASS |
| 12b | Security-rejected snippets (`rejected > 0`) | **Do NOT bypass** security rejection via ordinary `Read` | PASS |
| 12c | MCP unavailable or `isError: true` | Immediate fallback to `Grep`/`Glob`/`Read`; explicitly note static checks did not run | PASS |

---

## 4. Pre-Activation & Activation Verification

| Check | Status | Verified value |
| --- | --- | --- |
| Synprivx frozen commit | PASS | `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` |
| OpenAPI snapshot (`/tmp/example-eval-app-z27-openapi.json`) | PASS | SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (unchanged) |
| Benchmark config (`/tmp/example-eval-app-z27-fssync.config.json`) | PASS | Valid, SHA-256 `f4029318064e375015c07420ab7d8a036167fa13583c3eedac19f9aa2ca36f1d` |
| Telemetry hooks (`/home/devuser/Desktop/example-eval-app/.cursor/hooks.json`) | PASS | Unchanged; SHA-256 `9cf774d20030aaac25c38e62ad82b971bdf64bca10aece25d70a24a7d7a3d3b9` (identical to `synprivx.hooks.example.json`) |
| Compiled MCP binary (`apps/mcp-server/dist/main.js`) | PASS | Up-to-date (0 newer `src/` files), SHA-256 `ebf50e48993e785bd3d094f5edd4111e32134d9d2431b47bafa37c73cf66aa14`, live compact+snippets verified |
| MCP server configs (unmodified) | PASS | Both `/home/devuser/.cursor/mcp.json` (`c2179c07...`) and `/home/devuser/Desktop/example-eval-app/.cursor/mcp.json` (`5dd10262...`) point to `node /home/devuser/Desktop/fullstack-sync-ai/apps/mcp-server/dist/main.js` |
| Outside-repo backup created & verified | PASS | `/home/devuser/.local/share/fssync-backups/synprivx-fullstack-sync-ai-SKILL.md.pre-f6-3d-6a.bak` (`7ebfb086019610b980082c9682454d189d075d1cdc86e335f1731f5be81b0614`, `cmp -s` OK) |
| Activated Skill matches staged Skill | PASS | Both `8b41b256fa547c302f73a926390c4f3162089f7888bc796d5f1551340cb8596f` (`cmp -s` OK, `diff -u` empty) |
| No other Synprivx file modified | PASS | Only `.cursor/skills/fullstack-sync-ai/SKILL.md` changed |

### Exact Rollback Instructions

```bash
cp -p /home/devuser/.local/share/fssync-backups/synprivx-fullstack-sync-ai-SKILL.md.pre-f6-3d-6a.bak \
  /home/devuser/Desktop/example-eval-app/.cursor/skills/fullstack-sync-ai/SKILL.md

sha256sum \
  /home/devuser/.local/share/fssync-backups/synprivx-fullstack-sync-ai-SKILL.md.pre-f6-3d-6a.bak \
  /home/devuser/Desktop/example-eval-app/.cursor/skills/fullstack-sync-ai/SKILL.md
# Expected both: 7ebfb086019610b980082c9682454d189d075d1cdc86e335f1731f5be81b0614

cmp -s /home/devuser/.local/share/fssync-backups/synprivx-fullstack-sync-ai-SKILL.md.pre-f6-3d-6a.bak \
  /home/devuser/Desktop/example-eval-app/.cursor/skills/fullstack-sync-ai/SKILL.md && echo "ROLLBACK_OK"
```

---

## 5. F6.3d.7 Manual Pilot Benchmark Runbook (A3 vs. E3 — Not Run Yet)

### Shared Constants (Keep Identical Across A3 and E3)
- **Workspace**: `/home/devuser/Desktop/example-eval-app` at commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (do not edit files during runs).
- **Model**: `Grok 4.7 High` (`grok-4.7-high`) in Agent mode, fresh chat per run, no extra file attachments, same project rules/instructions and `.cursor/hooks.json` telemetry.
- **Exact verbatim A2/B2 prompt** (no added MCP instructions; matches prior A2 `prompt_sha256: bde3c257487ada3ec8959b3338f99177e475fd0a86882f168445f0f20a50b2d8`):

```text
In the current Synprivx project, explain how ContentEditorPage (apps/web/src/features/admin/ContentEditorPage.tsx) loads, validates, saves, and publishes content.

Return a structured report listing:

1. All helper modules and stores it depends on for validation, payload construction, and role-based actions.
2. Every backend API endpoint it calls (method and path), including any dynamic endpoint that static analysis may flag.
3. The exact client-side rules that block publishing an IDEA versus a BOOK_SUMMARY.

Do not edit any files.
```

### Step-by-Step Manual Execution

1. **Before A3 (No-MCP control)**:
   - Open Cursor Settings → Tools & MCP and **disable all MCP servers** (both User and Project `fullstack-sync-ai`, plus any others).
   - Open a **fresh chat** in `/home/devuser/Desktop/example-eval-app`, select **Grok 4.7 High**, paste the exact verbatim prompt above, and wait for completion.
   - Record the new `conversation_id` via `python3 /home/devuser/Desktop/fullstack-sync-ai/tools/agent-telemetry/summarize.py /home/devuser/Desktop/example-eval-app/.cursor/agent-telemetry/events.jsonl` and save the full assistant answer.
2. **Before E3 (Reload & verify compiled User MCP server)**:
   - In Cursor Settings → Tools & MCP: keep all other MCP servers disabled and enable **only** the **User** `fullstack-sync-ai` MCP server (`/home/devuser/.cursor/mcp.json` → `node /home/devuser/Desktop/fullstack-sync-ai/apps/mcp-server/dist/main.js`).
   - Click the refresh/reload toggle (or disable → wait 2s → re-enable) on User `fullstack-sync-ai` to ensure Cursor spawns a fresh process from the newly compiled `dist/main.js` (SHA-256 `ebf50e48993e785bd3d094f5edd4111e32134d9d2431b47bafa37c73cf66aa14`).
   - Verify the active MCP tool schema in Cursor's MCP tool inspector (click `fullstack-sync-ai` tools list) shows `get_task_context` with `format` (`v2` | `compact`) and `includeSnippets` (`boolean`). *(Optional OS check: `ps -ef | grep apps/mcp-server/dist/main.js` shows a fresh start timestamp after Nov 25 11:10.)*
   - Open a **fresh chat** in `/home/devuser/Desktop/example-eval-app` (ensuring the newly activated Skill is loaded), select **Grok 4.7 High**, paste the exact same verbatim prompt above (no MCP hints), and wait for completion.
   - Summarize the new `conversation_id` with `summarize.py` and save the full assistant answer.

### Telemetry Accounting Rules
- **Total tokens** = inclusive `input_tokens` + `output_tokens` (do **not** add `cache_read_tokens` twice).
- **Uncached input** = inclusive `input_tokens` − `cache_read_tokens` (only when `Token accounting status = verified`).
- **Observed span** is hook-to-hook observed span, **not** full wall-clock session duration.
- **Model request count** remains `unavailable`.

### Frozen-Source `ContentEditorPage` Correctness Rubric (Commit `aaaaaaaa...`)
Verify A3 and E3 answers strictly against frozen source (`ContentEditorPage.tsx`, `contentForm.ts`, `editorialActions.ts`, `stores/auth.ts`):
1. **Helper modules & stores**:
   - Validation / payload: `@/features/admin/contentForm` (`publicationBlock`, `toContentInput`, `emptySourceLink`, `bookRemovalMessage`, `bookPublicationMessage`, `ideaPublicationMessage`) plus inline `zod` schemas (`schema`, `sourceLinkSchema`) and `mapSourceLinks` in `ContentEditorPage.tsx`.
   - Role-based actions: `@/features/admin/editorialActions` (`editorialActions`) + `@/stores/auth` (`useAuth`, `isAdmin`).
   - Supporting utilities (optional bonus, verify accuracy): `@/lib/api` (`api`, `errorText`), `@/lib/format` (`kindLabel`, `statusLabel`), `@/lib/title` (`useTitle`).
2. **Backend API endpoints called**:
   - Static calls (8):
     1. `GET /api/categories`
     2. `GET /api/admin/sources`
     3. `GET /api/admin/content/${id}` (edit mode when `id` present)
     4. `POST /api/admin/content` (create mode `persist`)
     5. `PUT /api/admin/content/${id}` (edit mode `persist`)
     6. `POST /api/admin/content/${saved.id}/publish` (`publishNow` in edit mode; create mode sends `status: "PUBLISHED"` directly to `POST /api/admin/content`)
     7. `POST /api/admin/content/${saved.id}/submit-review` (`submitReview`, after `persist(values, "DRAFT")`)
     8. `DELETE /api/admin/content/${id}` (`remove`)
   - Dynamic endpoint template flagged by static analysis:
     - `POST /api/admin/content/${id}/${action.path}` (`ContentEditorPage.tsx:314`), resolving at runtime to:
       - `POST /api/admin/content/${id}/approve` (`line 513`)
       - `POST /api/admin/content/${id}/return-draft` (`line 524`, body `{ comment: returnComment }`)
       - `POST /api/admin/content/${id}/unpublish` (`line 531`)
3. **Exact client-side rules blocking publishing `IDEA` vs `BOOK_SUMMARY`** (`contentForm.ts:41-45`, enforced on `publishNow`, `approve`, and `save` when `status === "PUBLISHED"`):
   - **`IDEA`**: blocked if `values.cards.length !== 1` (must have **exact 1 card**; message: `"Samostalna ideja mora imati tačno jednu karticu pre objave."`).
   - **`BOOK_SUMMARY`**: blocked if `!values.bookTitle.trim() || !values.bookAuthor.trim()` (both trimmed `bookTitle` and trimmed `bookAuthor` required; message: `"Sažetak knjige mora imati naslov i autora knjige pre objave."`).
   - Note also general Zod form validation constraints (`title` 8–140, `summary` 20–600, `categoryId` required, `cards` 1–8 each with `title` 3–140 and `body` 10–2000, `estimatedReadingMinutes` int 1–15, optional `http(s)` URLs, `publicationYear` int 1–2200, source links require `sourceId` or `http(s)` `url`).
4. **Loading & race-safety mechanics** (bonus accuracy check): `formGeneration` / `submittedGeneration` / `applyingServer` / `hydrated` / `pendingTarget` guards prevent server re-fetch from clobbering dirty user edits; `clearBookDetails` / `sendIncompleteBook` / `replaceCards` payload flags.
