# F14-R12 — Rollback Plan

## Non-destructive references (created at integration checkpoint)

| Ref | Points at | Purpose |
| --- | --- | --- |
| `f14-r12-rollback-develop` | `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` | Pre-integration local develop |
| `f14-r12-rollback-feature` | `a9fd32a507e940a5e12661328d13ac377659241c` | Feature tip before R12 hygiene |
| `feature/f14-retrieval-optimization` | preserved research history | Recover full R1–R11 commit stack |
| `integration/f14-r12-verify` | verified candidate | Auditable integration tip |

## If develop fast-forward must be undone (local only)

1. Confirm no remote push of develop occurred (R12 does not push).
2. From a clean develop worktree:

```bash
git checkout develop
git reset --soft f14-r12-rollback-develop   # preferred soft/mixed only with owner confirmation
# OR create revert commits for the fast-forward range without deleting refs
```

Prefer **new revert commits** or moving a temporary branch pointer over destructive hard resets when other worktrees may reference develop.

3. Re-run `pnpm build && pnpm typecheck` and MCP smoke on the restored tip.
4. Leave `feature/f14-retrieval-optimization` and rollback tags intact.

## Opt-in MCP compact modes

No forced client migration. Clients on production `get_task_context` mode are unaffected. Disable experimental modes by omitting `mode=experimental-hybrid*`.

## BM25 1.1.0

If lexical freshness regressions appear, revert slice A (`77cc417`) or restore develop from `f14-r12-rollback-develop`. Graph schema 1.1.0 is unchanged by R12.

## SAP worktree

`feature/f14-sap-csn` must remain untouched by R12 rollback operations.
