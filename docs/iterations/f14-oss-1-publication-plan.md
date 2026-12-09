# F14-OSS.1 — Publication Plan (Owner Approval Required)

## Recommended canonical public repository

**Keep and grow:** `https://github.com/stefandjuric/fullstack-sync-ai-public`

Preserve existing `v0.1.0-alpha.1`, issues, stars, and external links.

**Keep as private backup:** `https://github.com/stefandjuric/fullstack-sync-ai`  
Do **not** delete. Do **not** flip to public until/unless a separate history-scrubbed archive plan is approved.

## Why not “make the private repo public”?

Private history contains:

- Private evaluation project markers (`synprivx` / `synprivy`)
- Personal absolute paths
- Secret-shaped detector fixtures that GitHub push protection rejects

Removing files from HEAD does not remove them from history.

## Exact proposed remote operations (AFTER owner approval)

```bash
# 0) Preconditions (local)
git checkout develop
pnpm build:csharp-analyzer && pnpm build && pnpm typecheck && pnpm test
# Apply sanitization PR on develop (secret fixtures, path scrub, private-name scrub)
# Re-run scans + pack:preview + release:export:plan

# 1) Add public remote (no push yet)
git remote add public git@github.com:stefandjuric/fullstack-sync-ai-public.git
# or: git remote set-url --add --push origin git@github.com:stefandjuric/fullstack-sync-ai-public.git

# 2) Publish sanitized tip as clean continuation (example)
# Option A — orphan/clean branch from sanitized tree (preferred if histories diverge heavily):
#   git checkout --orphan public-develop-oss
#   git add -A && git commit -m "feat: open-source develop continuation from sanitized F14 tip"
#   git push public public-develop-oss:develop
#   # then open PR on public repo into main, or fast-forward main after review

# Option B — if public repo agrees to reset develop to a reviewed sanitized commit:
#   git push public SANITIZED_SHA:refs/heads/develop
#   # NEVER --mirror private → public

# 3) Do NOT
# - git push --mirror
# - gh repo edit --visibility public on the private repo (until history plan exists)
# - npm publish (out of scope for OSS.1)
# - delete either repository
```

## Sanitization work items (required before step 2)

1. Replace `sk_live_*` / `ghp_*` fixtures with `fssync_syn_secret_*` (match public alpha).
2. Pseudonymize or remove private project names in published docs/scripts (`synprivx`→`synprivx`, `synprivy`→`synprivy` or delete private-only eval narratives).
3. Replace `/home/devuser/...` with portable placeholders in docs/iterations.
4. Confirm `.local/`, competitor trees, and credentials remain gitignored.
5. Re-audit with release-export + secret scan + full regression.

## Branch model on public repo

| Branch | Purpose |
| --- | --- |
| `main` | Stable / release-oriented |
| `develop` | Active integration |
| `feature/*` | Features (including future SAP) |
| `fix/*` | Regression repairs |
| tags `v*` | Releases |

## npm

No npm publish in OSS.1. Source openness may precede registry release.

## Verdict posture

Preparation + audits + workflow templates are ready for owner review.  
**Remote publication and visibility changes are gated.**
