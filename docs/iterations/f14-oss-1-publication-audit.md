# F14-OSS.1 — Publication Audit

- **Date:** 2026-12-09
- **Audited tip:** local `develop` `e52e51d` (+ OSS.1 prep branch)
- **Private remote:** `stefandjuric/fullstack-sync-ai` (still private; `origin/develop` = `ee5ca43`, local ahead)
- **Public remote:** `stefandjuric/fullstack-sync-ai-public` (`main`/`v0.1.0-alpha.1` = `e24308c`)
- **License:** Apache-2.0
- **gh CLI auth:** unavailable in this environment; remotes probed via `git ls-remote`

## Strategic finding

Publishing the **private repository’s Git history as-is is not safe**. The working tree and history contain private evaluation project names, personal absolute paths, and GitHub-push-blocking secret-shaped test fixtures. The **complete product source** can still be published after sanitization via a **clean public continuation**, preserving the existing public repo’s releases/tags.

## Working-tree scan summary

| Class | Count / status | Disposition |
| --- | --- | --- |
| Private project markers (`synprivx`/`synprivy`/paths) | ~197 files | **EXCLUDE or scrub** before publish |
| Personal paths `/home/devuser` | 75 files | **Scrub** (replace with placeholders) |
| Stripe/GitHub-shaped test fixtures | Present in private tip; public alpha already uses `fssync_syn_secret_*` | **REQUIRED sanitize** to match public alpha policy |
| Real OpenAI keys / live credentials | Not observed as assigned secrets | Continue fail-closed scanning |
| Competitor installs / AGPL code | Not in package deps; research under `.local/` (gitignored) | **Keep excluded** |
| `.cursor/mcp.json` / `.env` | Not tracked product config | **Keep excluded** |
| Generated `.fssync` / recovery artifacts | Runtime-only | **Keep excluded** |

Credential-like hits in tests are **synthetic detector fixtures**, not live keys — but `sk_live_` / `ghp_` shapes still trip GitHub push protection (F13.4b lesson).

## Public vs private capability gap

| Capability | Private develop | Public alpha `e24308c` |
| --- | --- | --- |
| Core CLI / MCP / analyzers / docs / TI / TE | Present | Present |
| `@fssync/intelligence` (SARIF / F14.2) | Present | **Missing** |
| `@fssync/eval` (research harness) | Present | **Missing** |
| F14 retrieval experimental modules | Present | Partial / older |
| BM25 1.1.0 freshness | Present | Likely older |
| Roslyn analyzer source | Present | Present |

Full OSS candidate must close the intelligence/eval/research gap without shipping private corpora.

## Release-export / pack dry-run

```text
pnpm release:export:plan
  status=REVIEW_REQUIRED
  publicationEligibility=NOT_READY_FOR_PUBLICATION
  packageClosureMissing=(none)
  licenseApproved=true

pnpm pack:preview
  fileCount=452
  forbiddenMatches=0
  license=Apache-2.0
  private=true
```

Pack preview is an npm-shaped slice, not the full source repo. Full source publication is broader than the preview tarball.

## History exposure

- Private `develop` has many commits beyond public alpha; local tip is **49 commits ahead** of `origin/develop` alone, and substantially ahead of public `e24308c`.
- Removing files from HEAD does **not** remove them from history.
- **Do not** `git push --mirror` private → public.
- Prefer sanitized tree + new commits on public remote; keep private history private.

## Licensing

- First-party: Apache-2.0 (`LICENSE`, `NOTICE`, package manifests).
- Lockfile: no AGPL competitor packages, no `@sap/cds`, no OpenAI SDK dependency.
- AGPL competitor implementations must remain out-of-tree (`.local` research only).
- Attribution: keep `NOTICE` / `THIRD_PARTY_NOTICES.md` current.

## Research transparency (publish)

Preserve F14 decisions with honest limitations: L2/L3 deferred; no claimed LLM token savings; character ≠ token; SQLite rejected; incremental analysis limited. Do not publish unsupported marketing claims.

## Compatibility invariants to preserve

19 MCP tools · graph 1.1.0 · BM25 1.1.0 · compact opt-in · controlled execution disabled · production defaults unchanged.

## Approval gate

**STOP** before:

- Changing private or public repository visibility
- Pushing previously private branches/history
- npm publish
- Deleting either repository
