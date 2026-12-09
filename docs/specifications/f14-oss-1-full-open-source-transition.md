# F14-OSS.1 — Full Open Source Project Transition

- **Status:** Preparation complete for owner approval gate — **do not change visibility or push private history without explicit owner review**
- **Date:** 2026-12-09
- **Develop tip audited:** `e52e51d0c62d4e537dccc772bc1513557467235f` (+ OSS.1 prep commits on `docs/f14-oss-1-full-open-source-transition`)
- **Prior milestone:** `F14_R12_1_DOCUMENTATION_REGRESSION_REPAIR_COMPLETE`

## Strategic decision

Replace the private-complete / public-sanitized-alpha model with a **canonical public development repository** containing the complete owned product source, experimental implementations, architecture, tests, and public-safe research evidence.

Open source ≠ stable release maturity.

## Repository strategy (recommended)

| Repo | Role after transition |
| --- | --- |
| `stefandjuric/fullstack-sync-ai-public` | **Canonical public development repo** (preserve releases/tags/stars/URLs) |
| `stefandjuric/fullstack-sync-ai` | **Private backup / historical archive** — do not delete; do not force-push raw private history publicly |

Rationale: the public alpha already exists at `e24308c` / `v0.1.0-alpha.1`. Prefer continuing that repository rather than flipping private-repo visibility (which would publish unsanitized history).

### Preferred migration shape (history-preserving)

Owner policy: publish **meaningful Git history**, not a squashed snapshot. See `docs/development-workflow.md`.

1. Keep both remotes; no deletions; no visibility change until owner approval.
2. **First preference:** publish original private history onto the canonical public development remote **only if** the complete history passes security, privacy, and licensing audit.
3. **Second preference:** if sanitization is required, rewrite/filter unsafe blobs while **preserving individual commits**, authors, timestamps, messages, and topology wherever safe — then publish that sanitized history.
4. **Last resort only (explicit owner approval):** orphan/single-snapshot continuation. Do not default to squashing the entire project.
5. Preserve the original private repository and a verified backup at all times.
6. Optional later rename (`fullstack-sync-ai-public` → `fullstack-sync-ai`) after private archive rename — owner decision.

This policy does **not** bypass the publication audit: do not expose previously private history before owner review of the candidate.

## Mandatory pre-push sanitization (blockers)

1. Replace GitHub-push-blocking synthetic secret shapes (`sk_live_*`, `ghp_*`) with `fssync_syn_secret_*` (as already done on public alpha).
2. Scrub or pseudonymize private evaluation project markers (`synprivx` / `synprivy`) in docs/scripts/examples intended for publication.
3. Remove personal filesystem paths (`/home/devuser/...`) from published docs/iteration JSON.
4. Confirm `.local/`, competitor installs, private corpora, and credentials remain untracked / excluded.
5. Re-run secret scan + pack dry-run + full regression on the sanitized tree.

## Product inclusion (must publish)

All owned packages including `@fssync/eval` and `@fssync/intelligence` (missing from the alpha snapshot), Roslyn analyzer **source**, experimental retrieval modules (flags preserved), fixtures, architecture, and public-safe evaluation reports.

## Exit language

- `F14_OSS_1_FULL_SOURCE_READY_FOR_PUBLICATION`
- `F14_OSS_1_PUBLICATION_PREPARATION_PARTIAL`
- `F14_OSS_1_PUBLICATION_BLOCKED`
