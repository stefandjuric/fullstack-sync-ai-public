# F14-GIT.2 — Checkpoint Approval Gate Report

- **Date:** 2026-12-08
- **Verdict:** `BACKUP_VERIFIED_CHECKPOINT_APPROVAL_REQUIRED`
- **Executed:** Phase A backup + Phase B inventory only
- **Not executed:** commits, branch switches, pushes, staging, F14.3

## 1. Actual repository state

| Item | Value |
| --- | --- |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Dirty porcelain paths | 315 |
| Private remote | `origin` → `stefandjuric/fullstack-sync-ai` (private) |
| Private `main` | Unchanged (no merge planned) |
| Public alpha | Frozen (GitHub `v0.1.0-alpha.1`, npm `0.1.0-alpha.1`) |

F14.2 remains complete; `@fssync/intelligence` is present in the working tree and in the offline archive.

## 2. Backup verification

| Check | Result |
| --- | --- |
| Location outside repo | `/home/devuser/Backups/fullstack-sync-ai/f14-git-2-20261208T005558Z/` |
| Permissions | `0700` / archive `0600` |
| Archive SHA-256 | `ebab1f72f118ef254fe02521a4a4bdbebaf37f2bb942aa437d94288b53b97d7f` |
| Archive size | 58,720,256 bytes |
| `sha256sum -c` | OK |
| Disk space before backup | ~149 GiB free |

Details: `docs/iterations/f14-git-2-backup-report.md`, pointer manifest `docs/iterations/f14-git-2-recovery-manifest.json`.

## 3. Recovery verification

Isolated temp extract: **PASS** (6802 files; intelligence/docs/TI/TE/retrieval/`.git`/`.local/public-release` present). Temp dir removed. Original dirty count still 315.

## 4. Proposed checkpoint content

Explicit allowlist of **313** `git status` paths (see `docs/iterations/f14-git-2-checkpoint-inventory.json`).

Includes:

- All F7–F14.2 product sources under `apps/`, `packages/` (including **`packages/intelligence/`**, `docs`, `retrieval`, `test-intelligence`, `test-execution`)
- Tests/fixtures (synthetic / product)
- Architecture + evaluation docs
- Lockfile, AGENTS.md, LICENSE/NOTICE, release-export tooling, schemas/scripts

Staging must use **path-by-path / directory allowlist adds**, never `git add -A`.

## 5. Excluded files and reasons

| Path | Reason |
| --- | --- |
| `fixtures/valid-project/.fssync/` | Generated reproducible artifacts |
| `docs/iterations/example-fixture-ground-truth.json` | Private evaluation ground truth — offline backup only pending sanitization/ownership review |
| `.local/` | Local staging/eval; in archive; not for commit |
| `.cursor/mcp.json` | Local/sensitive MCP config; gitignored |
| `node_modules/` | Reproducible; excluded from archive too |

## 6. Security review

**PASS_WITH_NOTES**

- No root `.env`
- Local `mcp.json` not in allowlist
- Test files matching Stripe/key-shaped patterns reviewed as **intentional detector fixtures** (do not weaken detectors)
- `credential-sentinel.env` is a synthetic isolation fixture (include as test fixture only)
- Suspicious values were not printed

## 7. Recommended commit boundaries

One honest checkpoint commit (history cannot be reliably split):

```text
chore: preserve verified private development checkpoint through F14.2
```

Represents current internal development state through F14.2 — **not** a reconstruction of public `e24308c`.

## 8. Exact proposed migration commands (DO NOT RUN until approved)

```bash
# 0) Confirm backup still verifies
sha256sum -c /home/devuser/Backups/fullstack-sync-ai/f14-git-2-20261208T005558Z/working-tree-with-git.sha256

# 1) Create checkpoint branch from current working state (preserves dirty tree)
git switch -c checkpoint/private-alpha-f14-2

# 2) Stage ONLY allowlisted paths (example pattern — use inventory file, not -A)
#    Recommended: feed docs/iterations/f14-git-2-checkpoint-inventory.json
#    proposedAllowlistStatusPaths into a reviewed loop of `git add -- <path>`
#    NEVER: git add -A

# 3) Inspect staged set
git status
git diff --cached --stat
# Confirm excluded paths absent from staged set

# 4) Focused verification before commit
pnpm install
pnpm typecheck
pnpm exec vitest run packages/intelligence tests/no-execute.test.ts

# 5) Commit
git commit -m "$(cat <<'EOF'
chore: preserve verified private development checkpoint through F14.2

EOF
)"

# 6) Record SHA
git rev-parse HEAD

# 7) Local bundle of checkpoint commit/branch
git bundle create ~/Backups/fullstack-sync-ai/checkpoint-private-alpha-f14-2.bundle checkpoint/private-alpha-f14-2

# 8) Confirm remote is private only
git remote -v
# must show stefandjuric/fullstack-sync-ai — NOT fullstack-sync-ai-public

# 9) Push ONLY after separate owner authorization
# git push -u origin checkpoint/private-alpha-f14-2

# 10) After push verified, create develop from checkpoint
# git branch develop checkpoint/private-alpha-f14-2
# git push -u origin develop   # separate approval

# 11) Prepare feature branches from develop (no implementation yet)
# git branch feature/f14-sap-csn develop
# git branch feature/f14-retrieval-optimization develop
```

## 9. Planned private backup

1. Offline archive (done)
2. Post-commit `git bundle` of `checkpoint/private-alpha-f14-2`
3. Private remote push of that branch only (separate approval)
4. Never push to public repo / never npm publish

## 10. Planned feature branches

From verified `develop` (itself from checkpoint):

- `feature/f14-sap-csn`
- `feature/f14-retrieval-optimization`

Use separate worktrees for parallel agents. Coordinate shared packages (`core`, `graph`, `retrieval`, `context`, `intelligence`).

## 11. Remaining blockers / approvals needed

1. **Owner approval** of the 313-path allowlist and exclusions  
2. Authorization to run Phase D commands (branch create + stage + commit)  
3. Separate authorization for private remote push  
4. Decision on later sanitization of `example-fixture-ground-truth.json`  
5. F14.3 remains blocked until checkpoint commit exists and G-criteria satisfied  

## Proposed branch creation summary

| Branch | From | When |
| --- | --- | --- |
| `checkpoint/private-alpha-f14-2` | current dirty tip | after inventory approval |
| `develop` | checkpoint SHA | after commit verified |
| `feature/f14-sap-csn` | `develop` | after develop exists |
| `feature/f14-retrieval-optimization` | `develop` | after develop exists |
| private `main` | — | **unchanged** |

## Stop

Awaiting explicit approval of the reviewed checkpoint inventory before any commit or branch switch.
