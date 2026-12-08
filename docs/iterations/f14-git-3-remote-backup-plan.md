# F14-GIT.3 — Private Remote Backup Plan (NOT EXECUTED)

- **Date:** 2026-12-08
- **Remote push authorization:** **NOT granted** by F14-GIT.3
- **Expected private remote:** `git@github.com:stefandjuric/fullstack-sync-ai.git`
- **Verified locally:** `git remote -v` → `origin` matches expected private URL

## Refs to push (after separate owner approval)

Resolve exact SHAs immediately before push:

```bash
git rev-parse checkpoint/private-alpha-f14-2 develop feature/f14-sap-csn feature/f14-retrieval-optimization
# or read operator LIVE_STATE.json beside the Git bundle
```

| Ref | Identity |
| --- | --- |
| `checkpoint/private-alpha-f14-2` | live tip (docs + product) |
| `develop` | same tip |
| `feature/f14-sap-csn` | same tip |
| `feature/f14-retrieval-optimization` | same tip |

Product tree checkpoint (first commit): `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae`  
Private `main` (`b3eace83e92748ad48af969d8d34f731d618bbd2`) must **not** be updated by this plan.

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
Authoritative checksum: `bundle.sha256` / `LIVE_STATE.json` in that directory (regenerated with tip).
