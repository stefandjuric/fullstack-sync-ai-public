# F14-OSS.1 addendum — Git history & public development policy

## 1. Starting HEAD

`44252a8e2cc1f4d0f2b8d86a99d6ffcba3301a21` (`develop`)

## 2. Changed files and implementation summary

Encoded the owner’s mandatory history-preservation and iterative-commit policy into permanent repository instructions and aligned the OSS.1 publication plan/spec away from orphan-first language.

| Path | Change |
| --- | --- |
| `AGENTS.md` | History preservation, iterative commits, push rules, completion-report fields |
| `CONTRIBUTING.md` | Conventional Commits + pointer to workflow |
| `docs/development-workflow.md` | **Added** — full policy |
| `docs/templates/iteration-completion-report.md` | **Added** — 8-field template |
| `docs/specifications/iteration-specification-requirements.md` | **Added** — future-spec requirements |
| `docs/specifications/f14-oss-1-full-open-source-transition.md` | History-first migration shape |
| `docs/iterations/f14-oss-1-publication-plan.md` | Prefer original/sanitized history; snapshot last resort |
| `ROADMAP.md` | History-preserving note on OSS.1 |
| `docs/iterations/f14-oss-1-git-history-policy-completion.md` | This completion report |

Does **not** bypass the OSS.1 publication security audit. No remote visibility change, force-push, or history rewrite executed.

## 3. Test results

Documentation-only change. No product code regression re-run required for this addendum. Prior F14-OSS.1 suite: 843 passed / 1 skipped (see `docs/iterations/f14-oss-1-regression-results.json`).

## 4. Commit messages and SHAs

| SHA | Message |
| --- | --- |
| `dcba3fd98cb847974226b26380f8df4b958d5b90` | docs: mandate history-preserving public development and iterative commits |
| (this commit) | docs(oss): record git history policy addendum completion |

## 5. Final local HEAD

Local `develop` tip after this completion-report commit (`git rev-parse HEAD`; message `docs(oss): record git history policy addendum completion`).

## 6. Remote branch

Local `develop` only. Tracking `origin/develop` (private). Public remote not updated.

## 7. Verified push status

**Not published.** Local commit only; `develop` ahead of `origin/develop`. No public push (publication gate still open).

## 8. Remaining uncommitted changes

None after the completion-report commit.
