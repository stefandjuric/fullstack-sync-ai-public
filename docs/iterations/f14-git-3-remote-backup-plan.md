# F14-GIT.3 — Private Remote Backup Plan (NOT EXECUTED)

- **Date:** 2026-12-08
- **Remote push authorization:** **NOT granted** by F14-GIT.3
- **Expected private remote:** `git@github.com:stefandjuric/fullstack-sync-ai.git`
- **Verified locally:** `git remote -v` → `origin` matches expected private URL

## Refs to push (after separate owner approval)

| Ref | SHA |
| --- | --- |
| `checkpoint/private-alpha-f14-2` | `b1fafc7a61cac6f40f13bdf698af822842307e50` |
| `develop` | `b1fafc7a61cac6f40f13bdf698af822842307e50` |
| `feature/f14-sap-csn` | `b1fafc7a61cac6f40f13bdf698af822842307e50` |
| `feature/f14-retrieval-optimization` | `b1fafc7a61cac6f40f13bdf698af822842307e50` |

Product tree checkpoint (first commit): `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae`  
Private `main` (`b3eace8…`) must **not** be updated by this plan.

## Exact non-force commands (do not run until authorized)

```bash
git remote -v
# expect: stefandjuric/fullstack-sync-ai.git

git rev-parse checkpoint/private-alpha-f14-2 develop feature/f14-sap-csn feature/f14-retrieval-optimization

git push -u origin checkpoint/private-alpha-f14-2
git push -u origin develop
git push -u origin feature/f14-sap-csn
git push -u origin feature/f14-retrieval-optimization

git ls-remote origin refs/heads/checkpoint/private-alpha-f14-2 refs/heads/develop
```

## Reachability / sensitive-history review (pre-push)

Newly reachable private development includes Living Docs, Test Intelligence, MCP expansions, `@fssync/intelligence`, and evaluation docs.

| Item | Assessment |
| --- | --- |
| `fixtures/test-execution-isolation/credential-sentinel.env` | Synthetic isolation sentinel fixture |
| Detector-shaped strings in unit tests | Intentional |
| `synprivx-*` examples under docs/scripts/skills | Private evaluation material — OK for private remote; sanitize before public export |
| Still local-only (uncommitted) | `docs/iterations/example-fixture-ground-truth.json`, `.local/`, `.cursor/mcp.json`, fixture `.fssync/` |

## Forbidden

- Force push / history rewrite
- Push to `fullstack-sync-ai-public`
- npm publish / tag moves
- Updating private `main`

## Local bundle

`/home/devuser/Backups/fullstack-sync-ai/f14-git-3-20261208T0751Z/checkpoint-private-alpha-f14-2.bundle`  
SHA-256: `f3d71c1434d17defce8ff82c1a2506c72da96db7f32c42019a9346174eb05f86`
