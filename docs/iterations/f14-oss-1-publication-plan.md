# F14-OSS.1 — Publication Plan (Owner Approval Required)

## Recommended canonical public repository

**Keep and grow:** `https://github.com/stefandjuric/fullstack-sync-ai-public`

Preserve existing `v0.1.0-alpha.1`, issues, stars, and external links.

**Keep as private backup:** `https://github.com/stefandjuric/fullstack-sync-ai`  
Do **not** delete. Preserve a verified backup before any history rewrite.

## History preservation (mandatory)

Owner policy (`docs/development-workflow.md`):

1. **Prefer publishing original Git history** if the complete history passes security, privacy, and licensing audit.
2. If sanitization is required, preserve **individual commits**, authentic authors, timestamps, messages, and structure wherever safe (history filter/rewrite of unsafe content — **not** a full squash).
3. Use a **single snapshot / orphan tip only as a last resort** with **explicit owner approval**.
4. Do **not** squash the entire project history. Do **not** fabricate commits or contribution activity.

The publication security audit still gates exposure of previously private history.

## Why a raw “make private repo public” is currently blocked

Private history currently contains (working-tree / history audit):

- Private evaluation project markers (`synprivx` / `synprivy`)
- Personal absolute paths
- Secret-shaped detector fixtures that GitHub push protection rejects

Removing files from HEAD does **not** remove them from history. Prefer audit → sanitize-preserving-commits → publish, not invisibility flip of the private remote.

## Exact proposed remote operations (AFTER owner approval)

```bash
# 0) Preconditions (local)
git checkout develop
pnpm build:csharp-analyzer && pnpm build && pnpm typecheck && pnpm test
# Complete sanitization that preserves commits where required
# Re-run scans + pack:preview + release:export:plan + history audit

# 1) Remotes (no push yet)
git remote add public git@github.com:stefandjuric/fullstack-sync-ai-public.git || true
# Keep origin = private backup

# 2A) Preferred — history passes audit as-is
#   git push public <audited-branch>:develop
#   Verify: git ls-remote public refs/heads/develop

# 2B) Preferred when scrub needed — preserve commits via history filter
#   Produce a sanitized clone/branch that keeps commit topology
#   (tooling TBD in follow-up: e.g. git filter-repo with documented path/blob rules)
#   Push sanitized branch to public develop
#   Verify remote SHA; retain private original untouched

# 2C) Last resort ONLY with explicit owner approval — orphan snapshot
#   git checkout --orphan public-develop-oss
#   … single tree commit …
#   Document why 2A/2B failed audit

# 3) Do NOT
# - squash all history by default
# - git push --mirror private → public without audit
# - force-push
# - gh repo edit --visibility public on the private repo until a history plan is approved
# - npm publish (out of scope for OSS.1)
# - delete either repository
```

## Sanitization work items (required before public history push)

1. Replace `sk_live_*` / `ghp_*` fixtures with `fssync_syn_secret_*` (match public alpha) — preferably as normal commits or a filtering pass that preserves authorship.
2. Pseudonymize or remove private project names in published docs/scripts (`synprivx`→`synprivx`, `synprivy`→`synprivy` or drop private-only narratives).
3. Replace `/home/devuser/...` with portable placeholders in docs/iterations.
4. Confirm `.local/`, competitor trees, and credentials remain gitignored / absent from published history.
5. Re-audit with release-export + secret scan + full regression + history exposure review.

## Branch model on public repo

| Branch | Purpose |
| --- | --- |
| `main` | Stable / release-oriented |
| `develop` | Active integration |
| `feature/*` | Features (including future SAP) |
| `fix/*` | Regression repairs |
| tags `v*` | Releases |

After transition: push each completed iteration’s reviewed commits and verify remote tips (`docs/development-workflow.md`).

## npm

No npm publish in OSS.1. Source openness may precede registry release.

## Verdict posture

Preparation + audits + workflow templates are ready for owner review.  
**Remote publication and visibility changes remain gated.**
