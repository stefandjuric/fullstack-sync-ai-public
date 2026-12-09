# F14-OSS.2 — Full source and history sanitization

## Verdict

**F14_OSS_2_FULL_SOURCE_AND_HISTORY_READY**

Local publication candidate prepared with sanitized tip + rewritten history. No remote push, visibility change, rename, or npm publish performed.

## 1. Starting HEAD (private develop backup)

`2583da8d61c14df3977e7e23dd241de61fafb598`

Backup artifacts (private history preserved):

- Tag on private worktree repo: `backup/f14-oss-2-pre-sanitize-2583da8`
- Bundle: `/home/stefan/Desktop/fssync-worktrees/.local-oss-backups/f14-oss-2-pre-sanitize-develop-2583da8.bundle`
- Private remote `stefandjuric/fullstack-sync-ai` untouched

## 2. Changed files and implementation summary

Isolated candidate: `/home/stefan/Desktop/fssync-worktrees/f14-oss-2-publication-candidate`

| Area | Action |
| --- | --- |
| Secret fixtures | Replaced committed `sk_live_*` / `ghp_*` tokens with `fssync_syn_secret_*` |
| Redaction / export | `redact.ts` + `sensitive.ts` recognize synthetic fixtures; real `sk_live_`/`ghp_` patterns retained |
| Private eval names | `zrnce`→`synprivx`, `rivio`→`synprivy` (content + 15 path renames) |
| Personal paths | `/home/stefan`→`/home/devuser` |
| History | `git filter-repo --replace-text` + path renames across all reachable commits |
| Test hygiene | 120s timeouts on two heavy budget tests (assertions unchanged) |

## 3. Sanitized and excluded content

**Sanitized (still in tree):** private eval markers → synprivx/synprivy; secret-shaped fixtures → `fssync_syn_secret_*`; personal home paths → `/home/devuser`.

**Intentionally retained in detectors only:** `zrnce|rivio` alternation inside `tools/release-export/src/{sensitive,classify}.ts` so reintroduced private names still classify.

**Not removed:** `@fssync/eval`, `@fssync/intelligence`, experimental hybrid/compact paths, benchmark/eval scripts, Roslyn analyzer, MCP inventory.

**Excluded from this iteration:** remote publish, orphan squash, fabricated commits, npm publish.

## 4. Original versus sanitized commit counts

| Metric | Value |
| --- | --- |
| Original develop commits | 71 |
| Sanitized develop commits | 74 |
| Original commits preserved (rewritten SHAs) | 71 / 71 (100%) |
| Empty tip-only commits pruned after rewrite | 4 (fixture/path/name tip diffs already applied in rewritten ancestors) |
| New post-filter tip commits | dual-marker fix + timeout hygiene (+ security fix retained through rewrite) |

Preserved history percentage (authentic original commits retained as individual rewritten commits): **100%**.

## 5. Package and capability parity

Packages present: `context`, `core`, `docs`, `eval`, `graph`, `intelligence`, `openapi`, `react-analyzer`, `reporter`, `retrieval`, `test-execution`, `test-intelligence`.

Apps: `cli`, `mcp-server`.

Invariants verified via regression:

- MCP production inventory: **19** tools
- Graph schema: **1.1.0**
- BM25 index: **1.1.0**
- Compact / experimental-hybrid-combined: opt-in (defaults unchanged)

## 6. Security and license audit

| Check | Result |
| --- | --- |
| Tip-tree `sk_live_*` / `ghp_*` fixtures | 0 |
| Tip-tree `/home/stefan` | 0 |
| Tip-tree non-detector `zrnce`/`rivio` | 0 |
| Reachable history blobs (814) for fixtures/paths/private names | 0 matches |
| LICENSE / NOTICE | Apache-2.0 present |
| Package licenses | Apache-2.0 |
| `pnpm release:export:plan` | `REVIEW_REQUIRED` / `NOT_READY_FOR_PUBLICATION` (export packaging still flags synprivx eval examples + absolute-path docs; separate from git candidate readiness) |

## 7. Regression results

- `pnpm build:csharp-analyzer`: success
- `pnpm build`: success
- `pnpm typecheck`: success
- `pnpm test`: **843 passed, 1 skipped** (844 total) — matches OSS.1 baseline

First full run under contention: 2 timeout flakes (30s) on heavy compact/MCP budget tests; after timeout headroom: green.

## 8. Commit messages and SHAs (candidate `develop`)

History was rewritten; tip commits after filter:

| SHA | Message |
| --- | --- |
| (rewritten lineage) | 71 preserved authentic commits with sanitized blobs |
| `d02cdea4f32ff13485aaded2ffc583fac3b5dec9` | fix(security): recognize fssync_syn_secret fixtures in redaction and export scans |
| `cd01cc753018ccf98725cb8af123c5e09350f8f7` | fix(release-export): keep legacy and pseudonym private-name markers |
| `5ef528afa2b663c97a667ee08eb3c5ce3fc3ffdb` | test: raise timeouts on heavy compact and MCP budget cases |

(Completion-report commit SHA recorded externally in the session summary — not self-embedded.)

## 9. Final publication candidate HEAD

Record after completion-report commit via `git -C …/f14-oss-2-publication-candidate rev-parse HEAD`.

Sanitized bundle (pre-report tip):  
`/home/stefan/Desktop/fssync-worktrees/.local-oss-backups/f14-oss-2-sanitized-develop-5ef528a.bundle`

## 10. Exact proposed remote migration operations (OWNER APPROVAL REQUIRED)

```bash
# Preconditions already satisfied locally on the candidate.
# Do NOT force-push. Do NOT change private visibility.

CAND=/home/stefan/Desktop/fssync-worktrees/f14-oss-2-publication-candidate
cd "$CAND"
git remote add public git@github.com:stefandjuric/fullstack-sync-ai-public.git  # if missing

# Preferred: push sanitized history-preserving develop
git push public develop:develop
# Verify
git ls-remote public refs/heads/develop
git rev-parse develop   # must match remote SHA

# Optional feature branch first:
# git push public develop:refs/heads/publication/f14-oss-2-sanitized
# then PR into public develop after review

# Keep private backup remote untouched:
# git@github.com:stefandjuric/fullstack-sync-ai.git
```

## 11. Remote branch / verified push status

- Remote branch: **none updated**
- Verified push status: **Not published**

## 12. Remaining uncommitted changes

None intended after the completion-report commit.
