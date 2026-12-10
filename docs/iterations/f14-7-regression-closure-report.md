# F14.7 — Post-fix regression closure report

- **Date (UTC):** 2026-12-10
- **Branch:** `feature/f14-real-world-evaluation`
- **Base public develop HEAD:** `cabd5ac4dcd413a6775e70504065bcf00e4c04ca`
- **Prior F14.7 feature HEAD:** `e439a410d3570b713610d64c7ef6c95e8bec04eb`
- **Closure status:** `CLOSED_MEASURED`
- **Purpose:** Re-run the complete post-fix F14.7 regression gate with **measured** totals (not expected placeholders) before F14.8 authentic evaluation.

## Outstanding issue closed

F14.7 completion previously recorded:

1. Initial complete suite: **964 passed, 1 failed** (pack-preview missing `@fssync/intelligence`).
2. Packaging repaired in `e477bf9`.
3. Targeted post-fix verification: **28/28** pack-related / intelligence tests.
4. Expected final suite: **965 passed, 0 failed, 1 skipped**.
5. A **complete post-fix suite was not demonstrated** at that time.

This report records the missing complete suite execution.

## Environment

| Item | Value |
| --- | --- |
| Node.js | `v24.14.1` |
| OS | Linux 7.0.0-44-generic (Ubuntu) x86_64 |
| Workspace | `/home/stefan/Desktop/fssync-worktrees/f14-sap-csn-public` |
| Remote | `public` → `stefandjuric/fullstack-sync-ai-public` |

## Mandatory checks (measured)

| Step | Command / action | Result |
| --- | --- | --- |
| 1 | `pnpm build:csharp-analyzer` (Roslyn source build) | **PASS** — 0 warnings, 0 errors |
| 2 | `pnpm build` | **PASS** |
| 3 | `pnpm typecheck` | **PASS** |
| 4 | `pnpm test` (complete repository suite) | **PASS** — see totals below |
| 5 | `node scripts/pack-preview.mjs` | **PASS** — tarball includes `@fssync/intelligence` |
| 6 | Disposable `npm install --ignore-scripts` of preview tarball | **PASS** — runtime deps resolve |
| 7 | MCP tool inventory (existing MCP tests) | **PASS** — **19** tools |
| 8 | `includeIntelligence` via `get_task_context` | **PASS** — opt-in evidence returned |

### Complete suite totals (executed)

```
Test Files  109 passed (109)
Tests       965 passed | 1 skipped (966)
Duration    ~554s
Exit code   0
```

These totals were produced by a full `pnpm test` run on this worktree after the Roslyn/workspace build and typecheck. They are **not** copied from the prior “expected” note.

### Pack-preview verification (executed)

- Preview tarball: `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`
- `includedRuntimePackages` contains `@fssync/intelligence` (and docs / TI / TE / CLI / MCP)
- License `Apache-2.0`, `private: true`, `publicationEligibility: NOT_READY_FOR_PUBLICATION`
- Packed paths include `dist/internal/intelligence/`
- Runtime dependency `fast-xml-parser` declared and installable
- Clean install under `/tmp` resolved: `fast-xml-parser`, `zod`, `ts-morph`, `typescript`, `@modelcontextprotocol/server`
- MCP/CLI entrypoints present: `dist/mcp/main.js`, `dist/cli/main.js`

### MCP / includeIntelligence (executed)

Re-ran:

- `apps/mcp-server/src/server.test.ts`
- `apps/mcp-server/src/intelligence-context.test.ts`

Results: **23 passed / 23**. Confirmed:

- Production tool count remains **19**
- Default `get_task_context` omits `intelligence`
- `includeIntelligence: true` returns gated CSN/SARIF/correlation evidence with trust markers preserved
- Stdio MCP coverage remains in `server.test.ts` (“speaks MCP over stdio…”)

## Invariants preserved

| Invariant | Status |
| --- | --- |
| MCP inventory | 19 |
| Graph schema | 1.1.0 |
| BM25 index | 1.1.0 |
| Compact representation | opt-in |
| `includeIntelligence` | default off |
| Production retrieval defaults | unchanged |
| No automatic provider import from MCP | preserved |

## Conclusion

F14.7 post-fix regression gate is **closed with measured evidence**. Safe to begin F14.8 authentic corpus evaluation on this branch.

No product code changes were required for this closure; pack-preview intelligence mapping from `e477bf9` remains sufficient.
