# F14-GIT — Stabilization Plan (post–F14.2)

- **Date:** 2026-12-08
- **Status:** F14-GIT.3 **local checkpoint verified**; remote push **awaiting separate approval**
- **Spec:** `docs/specifications/f14-git-repository-stabilization.md`
- **Checkpoint SHA:** `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae`
- **Reports:** `docs/iterations/f14-git-3-stabilization-report.md`, `f14-git-3-remote-backup-plan.md`

## Checkpoint update

F14.2 is **closed**. Offline recovery archive verified at `~/Backups/fullstack-sync-ai/f14-git-2-20261208T005558Z/` (SHA-256 in recovery manifest). `@fssync/intelligence` preserved in archive and working tree.

Do **not** start F14.3 until the private git checkpoint commit is approved and created.

## Priority order (current)

1. ~~Offline archive~~ **done (verified)**
2. **Owner approval** of staging allowlist (`f14-git-2-checkpoint-inventory.json`)
3. Create `checkpoint/private-alpha-f14-2` + single reviewed commit (Phase D, after approval)
4. Private bundle + optional private remote push (separate approval)
5. Create `develop`, then `feature/f14-sap-csn` and `feature/f14-retrieval-optimization`
6. Keep **public alpha frozen**
7. Only then F14.3

## Owner ask (now)

Approve the reviewed allowlist/exclusions and authorize Phase D commit commands in `docs/iterations/f14-git-2-approval-report.md`.

## Explicit non-actions until approval

- No commit, branch switch, push, publish
- No F14.3 code
- No public repo changes
- No private `main` changes
