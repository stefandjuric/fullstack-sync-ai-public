# F14-GIT.3 — Local Checkpoint & Development Branch Stabilization

- **Date:** 2026-12-08
- **Verdict:** `LOCAL_CHECKPOINT_VERIFIED_REMOTE_APPROVAL_REQUIRED`
- **Remote push:** not executed

## 1. Backup verification

| Artifact | Result |
| --- | --- |
| F14-GIT.2 archive + SHA-256 | **PASS** (`ebab1f72…`) |
| Recovery manifest present | **PASS** |
| Supplementary post-F14-GIT.2 docs archive | **PASS** (`d7b10dd0…`) |

## 2. Final checkpoint inventory

Staged via explicit allowlist (never `git add -A`). After removing accidental `bin/`/`obj/`/`__pycache__` staging and adding ignore rules, **860** paths committed in the checkpoint tree.

Hard exclusions held: `.local/`, fixture `.fssync/`, `.cursor/mcp.json`, `example-fixture-ground-truth.json`, `node_modules/`.

Included: `@fssync/intelligence`, docs/TI/TE/retrieval, F7–F14.2 apps/packages, lockfile, release-export sources, sanitized F14-GIT.2 docs.

## 3. Security review

- Recovery manifest sanitized (no `/home/devuser` absolute paths in-repo).
- Synthetic detector fixtures retained by design.
- `credential-sentinel.env` is a test isolation sentinel.
- Private-named evaluation examples (`synprivx-*`) remain in the **private** checkpoint; flagged for remote-push awareness.
- Local-only leftovers after commit: ground-truth JSON + fixture `.fssync/`.

## 4. Checkpoint commit

| Field | Value |
| --- | --- |
| Branch | `checkpoint/private-alpha-f14-2` |
| SHA | `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae (product tree); tip with F14-GIT.3 docs: be700d4c94cc7d9bdfacb6db99e5f3f318c8579e` |
| Parent | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Tree | `b1cf0d0350685c97d23c9b54d28b961568321272` |
| Message | `chore: preserve verified private development checkpoint through F14.2` |

Not a reconstruction of public `e24308c` / `v0.1.0-alpha.1`.

Minimal fixes included in the checkpoint for validation:

- Lint: attach `cause` on ELOOP error in `apps/cli/src/lifecycle/paths.ts`
- Tests: align `tests/no-execute.test.ts` `--output` with V26 project containment
- Ignore: csharp `bin/`/`obj/`, `__pycache__`, `fssync-report.json`

## 5. Test and clean-build results

| Environment | Build | Typecheck | Lint | Focused tests | MCP tools | Graph |
| --- | --- | --- | --- | --- | --- | --- |
| Pre-commit working tree | PASS | PASS | PASS | 84 PASS | 19 | — |
| Isolated worktree @ checkpoint | PASS | PASS | — | 62 PASS | 19 | `1.1.0` |

## 6. Git bundle

Path: `/home/devuser/Backups/fullstack-sync-ai/f14-git-3-20261208T0751Z/checkpoint-private-alpha-f14-2.bundle`  
SHA-256: `3fcfe045139cfbae680e0c28b287fda5d2153a2d3565e9fc6d61e0dd07959521`  
`git bundle verify`: **PASS** (requires `main` tip `b3eace8…` as basis).

## 7. Branch identities

All development refs initially at checkpoint SHA `a3e5fd6…`:

- `develop`
- `feature/f14-sap-csn`
- `feature/f14-retrieval-optimization`

Private `main` unchanged at `b3eace8…`.

## 8. Clean worktree verification

| Worktree | Path | Dirty |
| --- | --- | --- |
| SAP CSN | `/home/devuser/Desktop/fssync-worktrees/f14-sap-csn` | 0 |
| Retrieval optimization | `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization` | 0 |

## 9. Remaining local-only files

On `checkpoint/private-alpha-f14-2` working tree after commit:

- `docs/iterations/example-fixture-ground-truth.json`
- `fixtures/valid-project/.fssync/`

Plus ignored `.local/`, `node_modules/`, `.cursor/mcp.json`.

## 10. Private remote push plan

Documented in `docs/iterations/f14-git-3-remote-backup-plan.md`. **Not executed.**

## 11. Public release preservation

No public repo/tag/npm operations. Private `main` not modified.

## 12. Remaining blockers

1. Owner authorization for private remote push  
2. Optional sanitization review of `synprivx-*` evaluation examples before any future public export  
3. F14.3 still product-gated until remote backup policy satisfied (owner may allow local CSN work on `feature/f14-sap-csn` worktree)

## 13. Recommended next development branch

Use worktree `/home/devuser/Desktop/fssync-worktrees/f14-sap-csn` on `feature/f14-sap-csn` for F14.3 **after** product go-ahead; use the retrieval worktree for competitive/retrieval optimization in parallel — not the same mutable tree.

## Docs follow-up

F14-GIT.3 report/guidance commit: `be700d4c94cc7d9bdfacb6db99e5f3f318c8579e` (on `checkpoint/private-alpha-f14-2` / `develop` / feature branches). Product checkpoint tree remains parent `a3e5fd6…`.
