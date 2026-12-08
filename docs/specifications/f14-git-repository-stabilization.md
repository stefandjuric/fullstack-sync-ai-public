# F14-GIT — Repository Stabilization Specification

- **Status:** Active — F14-GIT.2 offline backup **verified**; checkpoint commit **awaiting owner approval**
- **Date:** 2026-12-08
- **Prerequisite closed:** F14.2 `F14_2_COMPLETE` (SARIF / `@fssync/intelligence`)
- **Explicitly deferred:** F14.3 SAP CSN implementation — **do not start**
- **Hard rule:** Existing public alpha release must remain unchanged
- **F14-GIT.2 reports:** `docs/iterations/f14-git-2-backup-report.md`, `f14-git-2-approval-report.md`

## 1. Objective

Recover a durable **private alpha baseline** that preserves all F7–F14.2 development work currently trapped in a large dirty working tree, establish clean branch boundaries, and define a reviewed private checkpoint plus backup strategy.

This iteration is **git/process stabilization**, not product feature work.

## 2. Why now (updated after F14.2)

| Fact | Implication |
| --- | --- |
| F14.2 complete: A1–A14 14/14 PASS; synthetic P/R 1.0; 0 false exact merges | Intelligence foundation is worth checkpointing; not “in progress” |
| `@fssync/intelligence` + SARIF fixtures live only in the working tree | Loss of this tree loses F14.2 |
| Graph schema `1.1.0` + 19 MCP tools preserved | Stabilization must not rewrite those contracts |
| npm `fullstack-sync-ai@0.1.0-alpha.1` verified via `npm view` | Public package channel exists; **do not republish or retag** |
| Authentic SARIF validation still pending | Product backlog item — not a git blocker |
| F14.3 CSN spec ready | Parked until after private checkpoint |

## 3. Current repository audit (observed 2026-12-08)

### 3.1 Git identity

| Item | Value |
| --- | --- |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| HEAD subject | `feat(context): optimize evidence compression and budget retention` |
| Relation to `main` | HEAD is **10 commits ahead** of `main` (`b3eace8`); early F5/F6 graph/context lineage |
| Tracking | Local branch; not described as a full F7–F14 integration branch |
| Private remote | `origin` → `git@github.com:stefandjuric/fullstack-sync-ai.git` (**must stay private**) |
| Public remote | Separate repo `stefandjuric/fullstack-sync-ai-public` — **out of scope for mutation** |

### 3.2 Working-tree risk

| Metric | Observed |
| --- | --- |
| Dirty path count | ~313 (`56` modified, `257` untracked) |
| Dominant untracked | `docs/` (~175), `packages/` (~83), `apps/` (~22), `fixtures/` |
| Packages on HEAD | `context`, `core`, `eval`, `graph`, `openapi`, `react-analyzer`, `reporter` |
| Packages **only in working tree** (untracked trees) | `docs`, `retrieval`, `test-intelligence`, `test-execution`, **`intelligence`** |
| Stashes | None listed |
| Public alpha git object `e24308c…` in this clone | **Absent** (export/publish lived outside this private history) |

**Conclusion:** Almost all Living Documentation, Test Intelligence, MCP expansion, F11–F13 release work, F14.1 architecture docs, and F14.2 `@fssync/intelligence` exist as **uncommitted working-tree content** on top of an early context-budget HEAD. This is the primary data-loss risk.

### 3.3 Release / artifact surfaces (do not confuse)

| Surface | Role | Stabilization rule |
| --- | --- | --- |
| Private working tree (current) | True development tip through F14.2 | **Preserve first** |
| Private `origin` / `main` | Sparse baseline relative to tip | Do not force-push; do not rewrite public history |
| `.local/public-release/` | Local staging of sanitized public alpha | Keep as reference; do not commit; do not use to overwrite private tip |
| GitHub public repo + `v0.1.0-alpha.1` | Published public alpha | **Frozen** — no push, no tag move, no force |
| npm `0.1.0-alpha.1` `@alpha` | Published package (verified) | **Frozen** — no republish/retag/`latest` |
| `.local/` eval caches | Ephemeral | Never commit |

## 4. Goals and non-goals

### Goals

1. Inventory and classify every dirty path (keep / ignore / secret / generated).
2. Create a **private, reviewed checkpoint** that captures F7–F14.2 including `@fssync/intelligence`.
3. Define clean branch names and what each branch is allowed to contain.
4. Define backup strategy (local bundle + private remote) with restore drills.
5. Keep public alpha byte-identical from a release-process perspective (no new public commits/tags/npm versions in this effort).
6. Leave F14.3+ implementation gated behind successful private checkpoint.

### Non-goals

- Starting F14.3 CSN implementation
- Public repo updates, announcements, or npm publish
- History rewrite of `main` or public tags
- Broad commit squashing without owner review
- Switching the agent’s current branch without approval
- Deleting untracked F7–F14.2 trees
- “Cleaning” by resetting hard to HEAD or `main`

## 5. Invariants (must hold through execution)

1. **No data loss** of F7–F14.2 sources, fixtures, docs, or `@fssync/intelligence`.
2. **No public mutation** of `fullstack-sync-ai-public`, release `v0.1.0-alpha.1`, or npm `0.1.0-alpha.1`.
3. **Private repo stays private.**
4. **No commits / branch switches / pushes** until owner approval of the exact command plan.
5. Graph schema `1.1.0` and production MCP tool set remain the product baseline (19 tools) unless a later iteration intentionally changes them.
6. `.env`, credentials, private project trees (Synprivx/Synprivy), and `.local/` stay out of git.

## 6. Proposed branch boundaries

Names are proposals pending owner approval.

| Branch | Purpose | Allowed content | Forbidden |
| --- | --- | --- | --- |
| `main` | Stable private baseline (eventually) | Reviewed checkpoints only | Dirty WIP dumps without review |
| `checkpoint/private-alpha-f14-2` (proposed) | Immutable-ish private tip capturing F7–F14.2 | Full private tree as reviewed | Public sanitization-only edits that delete private docs |
| `feature/context-budget-optimization` | Historical early context work | Leave as-is until checkpoint lands | Using it as sole backup of F14.2 |
| `public-alpha/v0.1.0-alpha.1` (optional mirror tag locally) | Pointer to **sanitized** public content if imported as orphan/read-only | Read-only reference | Merging into private tip without export review |
| Future `feature/f14-3-sap-csn` | CSN work **after** checkpoint | CSN only | Starting before F14-GIT complete |

**Do not** make `feature/context-budget-optimization` the long-term name for the F14.2 tip; the HEAD commit predates most of the dirty work.

## 7. Phased execution plan (approval-gated)

Each phase ends with an owner go/no-go. Agents must not run mutating git commands until the phase is explicitly approved.

### Phase A — Freeze & inventory (read-only + optional local copy)

**Actions (safe):**

1. Re-run `git status --porcelain`, path classification, and package inventory.
2. Confirm `packages/intelligence` and F14.2 docs present.
3. Confirm public npm/GitHub still untouched (read-only `npm view` / HTTP check OK).
4. Optional **non-git** backup: copy or `tar` the working tree to an owner-chosen path **outside** the repo (e.g. dated archive). Prefer excluding `node_modules/`, `.local/`, and secrets.

**Exit:** Inventory markdown/JSON attached to F14-GIT report; owner confirms backup location.

### Phase B — Ignore & secret scrub (working tree hygiene, still no commit)

**Actions:**

1. Ensure `.gitignore` covers `.local/`, `dist/`, `node_modules/`, env files, private fixtures.
2. Scan staged/untracked candidates for secrets (reuse release-export heuristics; do not print secret values).
3. List paths that must never enter the private checkpoint.

**Exit:** Clean “commit candidate set” vs “excluded set”.

### Phase C — Private checkpoint branch + commit(s) (mutating; needs approval)

**Proposed sequence (illustrative — exact commands require owner sign-off):**

1. Remain on current branch **or** create `checkpoint/private-alpha-f14-2` from current HEAD **without discarding work** (`git switch -c …` only when approved).
2. Add the reviewed candidate set (including `packages/intelligence`, docs F7–F14.2, apps MCP/CLI expansions, fixtures).
3. Create one or a **small number** of reviewable commits (prefer thematic splits if owner wants: platform / docs / intelligence). Default if owner wants speed: single “checkpoint: private alpha through F14.2” commit.
4. Record commit SHA(s) in `docs/iterations/f14-git-checkpoint-record.md`.

**Forbidden without separate explicit approval:** `--force`, history rewrite, `git reset --hard`, deleting untracked trees, amending published commits.

### Phase D — Private remote backup (mutating remote; needs approval)

1. `git push -u origin checkpoint/private-alpha-f14-2` (or approved name) to **private** remote only.
2. Verify `origin` URL remains private.
3. Optionally create an annotated private tag `private-alpha-f14-2` on that commit (**private remote only**).

**Forbidden:** push to `fullstack-sync-ai-public`; move/delete `v0.1.0-alpha.1`; npm publish.

### Phase E — Local disaster-recovery artifact (optional)

1. `git bundle create … checkpoint/private-alpha-f14-2` (or equivalent) written under an owner backup directory (not necessarily `.local/` if that is wiped often).
2. Document restore: `git clone …bundle` / `git fetch bundle`.

### Phase F — Branch policy & next work gate

1. Document that F14.3 may begin only after Phase C+D complete (or Phase C + local bundle if remote push deferred).
2. New feature work uses new branches from the checkpoint SHA.
3. Update AGENTS.md with the private checkpoint SHA once it exists.

## 8. Backup strategy

| Layer | Mechanism | Cadence | Restore test |
| --- | --- | --- | --- |
| L0 Working tree | Stop destructive cleans; keep Cursor/workspace intact | Continuous | N/A |
| L1 Offline archive | Dated `tar`/`rsync` of sources excluding `node_modules`/`.local` | Before Phase C | Untar smoke + `pnpm install` in disposable dir |
| L2 Private git commit | Checkpoint branch | Once per approved stabilization | `git show` / checkout in worktree |
| L3 Private remote | Push checkpoint branch/tag to private GitHub | After L2 | Clone fresh private URL (auth required) |
| L4 Bundle | `git bundle` file offline | After L2 | `git clone file.bundle` |

Public npm/GitHub are **not** backups of private F7–F14.2 content (sanitized/subset).

## 9. Public alpha freeze checklist

- [ ] No commits to `stefandjuric/fullstack-sync-ai-public`
- [ ] No updates to release `v0.1.0-alpha.1`
- [ ] No `npm publish` / dist-tag changes
- [ ] No copying private-only packages into a public export without a new F13-style sanitization pass
- [ ] Private checkpoint may contain more than public alpha; that divergence is expected and documented

## 10. Acceptance criteria for F14-GIT execution

| ID | Criterion |
| --- | --- |
| G1 | Inventory of dirty paths classified; F14.2/`intelligence` listed as **keep** |
| G2 | Non-git or git checkpoint exists that restores F7–F14.2 sources |
| G3 | Private checkpoint commit SHA recorded |
| G4 | Public alpha channels unchanged (GitHub release + npm version/tag) |
| G5 | Private remote remains private |
| G6 | Branch boundary doc updated with actual names/SHAs |
| G7 | F14.3 still not started; roadmap shows F14-GIT before F14.3 |
| G8 | No unauthorized force-push / hard reset / public publish occurred |

## 11. Immediate recommended owner decisions

1. Approve Phase A inventory + optional offline `tar` backup path.
2. Choose checkpoint branch name (`checkpoint/private-alpha-f14-2` vs other).
3. Choose single commit vs split commits for Phase C.
4. Approve or defer private remote push (Phase D).
5. Confirm F14.3 remains blocked until G2–G4 satisfied.

## 12. Relationship to product roadmap

```text
F14.1 (docs) → F14.2 (SARIF) → F14-GIT (stabilize) → F14.3 (CSN) → F14.4 …
```

Authentic SARIF corpus evaluation remains a product follow-up and is independent of git stabilization.

## 13. Agent constraints for this specification

- Audit and planning documents only until owner approval.
- Do not commit, switch branches, stash-drop, reset, push, or publish.
- Do not start F14.3 implementation in the same breath as “we should checkpoint.”
