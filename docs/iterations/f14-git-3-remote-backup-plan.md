# F14-GIT.3 — Private Remote Backup Plan (NOT EXECUTED)

- **Date:** 2026-12-08
- **Remote push authorization:** **NOT granted** by F14-GIT.3
- **Expected private remote:** `git@github.com:stefandjuric/fullstack-sync-ai.git`
- **Verified locally:** `git remote -v` → `origin` matches expected private URL

## Refs to push (after separate owner approval)

Local SHAs at planning time (update if a docs follow-up commit lands on the same branches):

| Ref | SHA |
| --- | --- |
| `checkpoint/private-alpha-f14-2` | `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae` |
| `develop` | same as checkpoint tip |
| `feature/f14-sap-csn` | same as checkpoint tip |
| `feature/f14-retrieval-optimization` | same as checkpoint tip |

Private `main` (`b3eace8…`) must **not** be updated by this plan.

## Exact non-force commands (do not run until authorized)

```bash
# 1) Confirm remote identity and that this is NOT the public repo
git remote -v
# expect: stefandjuric/fullstack-sync-ai.git

# 2) Confirm local SHAs
git rev-parse checkpoint/private-alpha-f14-2 develop feature/f14-sap-csn feature/f14-retrieval-optimization

# 3) Push reviewed refs only (no --force)
git push -u origin checkpoint/private-alpha-f14-2
git push -u origin develop
git push -u origin feature/f14-sap-csn
git push -u origin feature/f14-retrieval-optimization

# 4) Verify remote SHAs match
git ls-remote origin refs/heads/checkpoint/private-alpha-f14-2 refs/heads/develop
```

## Reachability / sensitive-history review (pre-push)

Objects that become newly reachable from these refs include the full private development tree through F14.2 (Living Docs, Test Intelligence, MCP expansions, `@fssync/intelligence`, evaluation docs).

Notable contents for owner awareness before any push:

| Item | Assessment |
| --- | --- |
| `fixtures/test-execution-isolation/credential-sentinel.env` | Synthetic isolation sentinel fixture (not a production secret) |
| Unit-test Stripe/`BEGIN PRIVATE KEY` shaped strings | Intentional detector fixtures |
| Paths/docs named `synprivx-*` under `packages/docs/examples`, scripts, skills | Private evaluation examples/artifacts — expected for **private** remote; must not enter public export without sanitization |
| Excluded from commit (remain local-only) | `docs/iterations/example-fixture-ground-truth.json`, `.local/`, `.cursor/mcp.json`, fixture `.fssync/` |

No high-risk credential filenames (`.env` production, `id_rsa`, raw `mcp.json`) are in the committed tree except the synthetic sentinel fixture above.

## Forbidden

- `git push --force` / force-with-lease to rewrite remote history
- Push to `stefandjuric/fullstack-sync-ai-public`
- Moving `v0.1.0-alpha.1` or publishing npm
- Updating private `main` in this step

## Local bundle already created

Offline bundle (recovery for committed history; not a substitute for the F14-GIT.2 working-tree archive):

`/home/devuser/Backups/fullstack-sync-ai/f14-git-3-20261208T0751Z/checkpoint-private-alpha-f14-2.bundle`  
SHA-256: `3fcfe045139cfbae680e0c28b287fda5d2153a2d3565e9fc6d61e0dd07959521`
