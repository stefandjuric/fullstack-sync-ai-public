# F6.3d.7 — Live Benchmark Evaluation & Phase Closure (`A2 / B2 / C2 / A3 / E3 / E4`)

- **Status**: Phase F6.3d closed (offline & live pilot evaluation complete; no production code, Skill, MCP, or telemetry changes made in F6.3d.7c)
- **Frozen target repository**: Synprivx at commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`
- **Pinned OpenAPI snapshot**: `/tmp/example-eval-app-z27-openapi.json` (OpenAPI `3.1.1`, `37` operations, `SHA-256: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`)
- **Telemetry source**: `/home/devuser/Desktop/example-eval-app/.cursor/agent-telemetry/events.jsonl`
- **Accounting rules**:
  - `Total tokens = input_tokens (inclusive) + output_tokens` (cache read tokens are **not** added twice)
  - `Uncached input = input_tokens - cache_read_tokens` (verified across all 6 runs)
  - `Observed span` is hook-to-hook span, **not** full wall-clock session duration
  - `Model request count` is `unavailable` from Cursor hooks; assistant turn counts are measured from local transcripts

---

## 1. E4 Transcript Inspection & Exact MCP Call Arguments (`8d28ebc3-9cb8-41d5-ba24-9d7878367ba0`)

E4 executed **9 assistant turns** (`msg 1..9`) with **2 MCP calls** (`0` errors), **7 file reads** (`6` unique files, `40,561` bytes), and **2 Grep calls** (`11` observed tool calls, `101,038 ms` observed span).

### MCP Call #1 (`msg 3` — `298` input bytes, `17,823` response bytes, `6,575.35 ms`, `is_error: false`)
```json
{
  "projectPath": "/home/devuser/Desktop/example-eval-app",
  "description": "ContentEditorPage load validate save publish",
  "symbols": [
    {
      "name": "ContentEditorPage",
      "file": "apps/web/src/features/admin/ContentEditorPage.tsx"
    }
  ],
  "direction": "dependencies",
  "format": "compact",
  "includeSnippets": true,
  "characterBudget": 16000
}
```

### MCP Call #2 (`msg 6` — `296` input bytes, `8,972` response bytes, `36.39 ms`, `is_error: false`)
```json
{
  "projectPath": "/home/devuser/Desktop/example-eval-app",
  "description": "ContentEditorPage dynamic API diagnostics",
  "symbols": [
    {
      "name": "ContentEditorPage",
      "file": "apps/web/src/features/admin/ContentEditorPage.tsx"
    }
  ],
  "direction": "dependencies",
  "format": "compact",
  "includeSnippets": false,
  "characterBudget": 48000
}
```

---

## 2. E4 Configuration, Seed Selection, Format, Snippets & Budget Verification

- **Configuration identity**: `configPath` was omitted on both calls; the MCP server resolved the Git-excluded project-local `/home/devuser/Desktop/example-eval-app/fssync.config.json` (`SHA-256: f4029318...`), pointing to the pinned Z2.7 OpenAPI snapshot (`bbbbbbbb...`). **Zero** config errors and **zero** external config-hunting turns occurred (compared to 1 error + 3 hunting turns + stale config in E3).
- **Seed selection**: Exact file-qualified symbol seed (`ContentEditorPage @ apps/web/src/features/admin/ContentEditorPage.tsx`, `1` resolved seed `s15`), eliminating E3's 40-entry `files`-seed budget bloat.
- **Format, snippets & budget**:
  - Call #1 used `format: "compact"`, `includeSnippets: true`, `characterBudget: 16000`, `direction: "dependencies"`, returning `8/8` static API operations, `61` nodes across `9` files, and `20` `status: "complete"` snippets (`191` unique source lines), including `contentForm.ts`, `editorialActions.ts`, and `stores/auth.ts`.
  - Call #2 used `format: "compact"`, `includeSnippets: false`, `characterBudget: 48000`, `direction: "dependencies"`.

---

## 3. Why the Second MCP Call Occurred

Even though the F6.3d.7b Skill advised avoiding diagnostic-only MCP re-queries after inspecting the source callsite, E4 made Call #2 (`msg 6`, `mcpDetails.description: "Retrieve omitted ContentEditorPage API diagnostics"`) because:
1. Call #1 reported `retrieval.omittedByBudget.analysisOmissions: 1` (compact budget shedding drops `analysisOmissions` before non-core snippets at `16000` chars).
2. The user prompt explicitly asked for *"Every backend API endpoint it calls (method and path), including any dynamic endpoint that static analysis may flag."*
3. After reading `ContentEditorPage.tsx` (`msg 4–5`), Grok 4.7 High issued Call #2 (`48000` budget, `includeSnippets: false`, `8,972` response bytes) to verify the exact static-analysis omission record for line 314 (`/api/admin/content/${id}/${action.path}`), followed by 2 sequential backend `Grep` turns (`msg 7–8`) in `apps/api` to cross-check the C# route literals.

---

## 4. E4 Answer Accuracy vs. Frozen-Source Rubric

Verified against frozen Synprivx (`aaaaaaaa...`) `ContentEditorPage.tsx`, `contentForm.ts`, `editorialActions.ts`, and `stores/auth.ts`:
- **Helper modules & stores**: Complete (`contentForm` — `publicationBlock`, `toContentInput`, `emptySourceLink`, messages; inline Zod `schema` & `sourceLinkSchema`; `editorialActions`; `stores/auth` — `useAuth`, `isAdmin`; `lib/api`, `lib/format`, `lib/title`).
- **API endpoints**: Complete — all **8 static endpoints** (`GET /api/categories`, `GET /api/admin/sources`, `GET /api/admin/content/{id}`, `POST /api/admin/content`, `PUT /api/admin/content/{id}`, `POST /api/admin/content/{id}/publish`, `POST /api/admin/content/{id}/submit-review`, `DELETE /api/admin/content/{id}`) plus the **dynamic template** (`POST /api/admin/content/${id}/${action.path}`, line 314) with all 3 literals (`approve`, `return-draft`, `unpublish`) and exact static-analysis omission explanation.
- **Client-side publish rules (`IDEA` vs. `BOOK_SUMMARY`)**: Complete — `IDEA` blocked when `cards.length !== 1`; `BOOK_SUMMARY` blocked when `!bookTitle.trim() || !bookAuthor.trim()`.
- **Overall accuracy**: **100% core rubric pass** (equivalent to A3 and E3).

---

## 5. Necessary vs. Redundant Source Reads in E4

| File read in E4 | Bytes | Classification | Reason |
| --- | ---: | --- | --- |
| `.cursor/skills/fullstack-sync-ai/SKILL.md` (`msg 1`) | `4,067` | Baseline skill load | Identical behavior in A3, E3, and E4 |
| `.cursor/skills/synprivx-architecture/SKILL.md` (`msg 1`) | `1,890` | Baseline skill load | Identical behavior in A3, E3, and E4 |
| `ContentEditorPage.tsx` (`msg 4` `limit: 360` + `msg 5` `offset: 360`) | `15,395` + `12,397` (`27,792`) | **Mostly necessary** | Call #1 omitted inline Zod schemas (lines 17–53), hydration/generation guards (lines 117–188), `save` mutation (243–266), dynamic `transition` (312–321), and JSX action literals (490–550). Reading the 653-line component was required to answer the prompt accurately; ~10 small snippet ranges overlapped. |
| `contentForm.ts` (`msg 4`) | `3,697` | **Mostly redundant** | Call #1 already returned `status: "complete"` snippets for `emptySourceLink` (33–39), `publicationBlock` (41–45), and `toContentInput` (67–114). Only lines 3–5 (error strings) and 47–65 (`toSourceLinkInput`) were uncovered. |
| `editorialActions.ts` (`msg 4`) | `1,294` | **Redundant** | Call #1 already returned `status: "complete"` for `editorialActions` (lines 14–35). |
| `stores/auth.ts` (`msg 4`) | `1,821` | **Redundant** | Call #1 already returned `status: "complete"` for `useAuth` (line 17) and `isAdmin` (lines 57–59). |

**Key finding**: Fixing config discovery and symbol seeding delivered complete snippets for all 3 helper modules in Call #1, **yet Grok 4.7 High still read all 3 full helper files (`6,812` bytes) in `msg 4` anyway.**

---

## 6. Benchmark Comparability (`A3` vs. `E3` vs. `E4`)

| Condition | A3 (`c82ae57e...`) | E3 (`e363b18c...`) | E4 (`8d28ebc3...`) | Comparable? |
| --- | --- | --- | --- | --- |
| Model / Cursor version / mode | `grok-4.7-high` / `3.27.22` / `agent` | `grok-4.7-high` / `3.27.22` / `agent` | `grok-4.7-high` / `3.27.22` / `agent` | Exact match |
| `attachment_count` | `2` | `2` | `2` | Exact match |
| Prompt text & SHA-256 | `bde3c257...` (`534` B, 3 blank lines) | `bde3c257...` (`534` B, 3 blank lines) | `11ec5251...` (`531` B, single newlines; matches B2) | Identical wording (3-byte newline formatting diff only) |
| Skill files read (`msg 1`) | `fullstack-sync-ai` (`3,562` B) + `synprivx-architecture` (`1,890` B) | Same (`3,562` B + `1,890` B) | Updated `fullstack-sync-ai` (`4,067` B) + `synprivx-architecture` (`1,890` B) | Expected treatment delta (`+505` B) |
| MCP state | All disabled | User `fullstack-sync-ai` only | User `fullstack-sync-ai` only + local `fssync.config.json` | Controlled per arm |

---

## 7. Complete Live Pilot Summary (`A2 / B2 / C2 / A3 / E3 / E4`)

All runs used `Grok 4.7 High` (`grok-4.7-high`) on the frozen Synprivx `ContentEditorPage` task with verified token accounting (`Total = inclusive input + output`; `Uncached = inclusive input - cache_read`).

| Run | Conversation ID | Condition | Turns | MCP Calls (Err) | MCP Resp Bytes | File Reads (Bytes) | Grep Calls | Obs. Tools | Uncached Input | Cache Read | Output | **Total Tokens** | Obs. Span (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **A2** | `0069fd9c...` | No MCP (old Skill) | 6 | 0 (0) | 0 | 7 (40,406) | 4 | 11 | 27,220 | 107,520 | 4,694 | **139,434** | 68,071 |
| **B2** | `2d905000...` | MCP v2 (old Skill) | — | 2 (1) | 2,539 | 21 (81,625) | 15 | 39 | 92,615 | 428,288 | 8,277 | **529,180** | 126,350 |
| **C2** | `3fc36fa8...` | MCP v2 (explicit prompt) | — | 1 (0) | 17,536 | 7 (35,277) | 1 | 9 | 97,919 | 92,928 | 6,981 | **197,828** | 106,178 |
| **A3** | `c82ae57e...` | No MCP (refined Skill) | 7 | 0 (0) | 0 | 10 (57,527) | 5 | 15 | 85,787 | 94,464 | 6,915 | **187,166** | 107,291 |
| **E3** | `e363b18c...` | MCP compact (F6.3d.6a Skill, no local cfg) | 11 | 3 (1) | 29,898 | 8 (40,348) | 5 | 16 | 81,226 | 208,640 | 7,795 | **297,661** | 124,293 |
| **E4** | `8d28ebc3...` | MCP compact (F6.3d.7b Skill + local cfg) | 9 | 2 (0) | 26,795 | 7 (40,561) | 2 | 11 | **66,088** | 208,640 | 6,623 | **281,351** | 101,038 |

### Measured Results vs. Hypotheses

**Measured facts**:
1. **No end-to-end total token savings against standard Cursor (`A2`/`A3`) were achieved on this task**: E4 (`281,351`) used `+94,185` (`+50.3%`) more total tokens than A3 (`187,166`) and `+141,917` (`+101.8%`) more than A2 (`139,434`).
2. **E4 substantially improved over earlier unguided MCP runs**: `-46.8%` total tokens vs B2 (`529,180`), `-5.5%` total tokens vs E3 (`297,661`), `-18.6%` uncached input vs E3 (`66,088` vs `81,226`), `-22.9%` uncached input vs A3 (`66,088` vs `85,787`), `0` MCP errors, `11` observed tool calls (fewer than A3's `15` and E3's `16`), and faster observed span than A3 (`101.0 s` vs `107.3 s`).
3. **Cache-read token multiplication dominated total tokens**: E4's uncached input (`66,088`) and output (`6,623`) were **both lower than A3**, yet E4's `cache_read_tokens` (`208,640`) were `+114,176` higher than A3 (`94,464`).

**Unconfirmed hypotheses**:
- Why E4 (`9` turns) and E3 (`11` turns) produced the exact same `cache_read_tokens` (`208,640`): likely reflects Cursor/provider prefix-cache granularity (chunked cache blocks) combined with E4's larger Call #1 payload (`17,823` B) and 2 extra sequential backend `Grep` turns (`msg 7–8`), but per-request token logs are unavailable to prove the exact per-turn breakdown.
- Whether a **multi-file cross-module task** (where standard Cursor needs 10+ exploration turns across many files rather than reading one named 653-line component) would show net total-token savings for MCP compact+snippets remains untested in live benchmarks.

---

## 8. Limitations & Lessons Learned

1. **Offline payload token savings do not automatically translate to live end-to-end agent token savings**: Compact serialization cut offline payload tokens by `50.5%` (metadata) and packed 1,388 source lines into fewer tokens than `v2`, yet live agent total tokens are governed primarily by **turn count × cached prefix size**.
2. **Single-monolith component tasks are an unfavorable regime for MCP**: When the prompt names one 653-line file (`ContentEditorPage.tsx`) whose inline Zod schemas, effects, and JSX handlers must be read end-to-end, MCP cannot eliminate reading that file; it only adds `GetDynamicTools` + `get_task_context` turns unless it eliminates *more* turns elsewhere.
3. **LLMs still defensively re-read small helper files**: Even with `status: "complete"` snippets for `contentForm.ts`, `editorialActions.ts`, and `stores/auth.ts`, Grok 4.7 High read all 3 files anyway (`6,812` bytes).
4. **Budget-shed `analysisOmissions` trigger expensive re-queries**: Dropping a ~160-byte `analysisOmission` before non-core snippets under a `16000` budget repeatedly caused both E3 and E4 to issue a second `48000`-budget `get_task_context` call (`8.9–12.5 KB` + 1 full cached turn).

---

## 9. Recommendations for F6.4 (AST-Aware Chunking)

1. **Preserve tiny high-signal metadata (`analysisOmissions`) ahead of non-core snippets**: A ~160-byte dynamic-URL omission should never be shed before peripheral snippets (`lib/title.ts`, `lib/format.ts`); retaining it in Call #1 eliminates the #1 trigger for second high-budget MCP calls.
2. **AST-aware semantic chunking for oversized (`> 60`-line) components**: Current snippet extraction misses top-level inline Zod schemas, `useEffect` hooks, mutation definitions, and JSX action handlers inside monolithic components (`ContentEditorPage.tsx`, `ExplorePage.tsx`). F6.4 should chunk large components by logical AST sections (schemas/constants, hooks/effects, handlers/mutations, JSX action blocks) so a single compact call can actually cover inline component behavior without forcing full-file `Read` fallbacks.
3. **Design F6.4 live benchmarks around multi-file tasks, not single-file monoliths**: Pair single-file controls with genuinely cross-file tasks (e.g., `auth-cache-isolation`, `saved-bookmark-removal`, `reader-bookmark-sync`) where standard Cursor must hop across 5–8 files and where AST-aware chunking can measurably reduce **turn count** (the true driver of live total tokens).
4. **Keep `structuredContent` and telemetry hygiene in view**: Continue measuring `inclusive input`, `uncached input`, `cache_read`, `output`, and transcript turn counts together so future phases never mistake offline payload reduction for end-to-end agent savings.
