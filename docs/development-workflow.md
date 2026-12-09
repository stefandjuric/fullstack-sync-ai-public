# Development workflow

This document is normative for humans and coding agents working on FullStack Sync AI.

Related: [AGENTS.md](../AGENTS.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [ROADMAP.md](../ROADMAP.md), [F14-OSS.1 publication plan](iterations/f14-oss-1-publication-plan.md).

## Branch model

| Branch | Purpose |
| --- | --- |
| `main` | Stable / release-oriented |
| `develop` | Active integration |
| `feature/*` | Feature work |
| `fix/*` | Regression repairs |
| `docs/*` | Documentation / audit prep when useful |
| `v*` tags | Versioned releases |

## Mandatory Git history preservation

The public open-source project must include **meaningful Git history**, not a single squashed dump of the tree.

Priority order:

1. **Publish original history** if the complete history passes security, privacy, and licensing audit.
2. If sanitization is required, **preserve individual commits**, authentic author metadata, timestamps, commit messages, and development structure wherever safe (for example filter/rewrite unsafe blobs while retaining topology).
3. Use a **single snapshot / orphan tip only as a last resort**, with **explicit owner approval**.

Forbidden:

- Squashing the entire project history into one commit as the default publication method
- Fabricating historical commits, timestamps, or contribution activity
- Deleting the private repository or public repository
- Exposing previously private history before the publication candidate is reviewed and approved

Preserve the original private repository and a verified backup at all times.

## Mandatory iterative commits

Every implementation iteration must produce meaningful commits for completed logical units:

- Feature implementations
- Bug fixes
- Refactoring
- Tests
- Documentation
- Architecture decisions
- Evaluation infrastructure
- Iteration reports

Do **not** accumulate multiple completed iterations into a single commit.

An iteration is **not fully completed** until its reviewed changes are committed.

### Conventional Commits

Use types: `feat`, `fix`, `refactor`, `test`, `docs`, `perf`, `build`, `ci`, `chore`.

Include the affected package or functional area in the scope when appropriate (for example `fix(docs): …`, `feat(retrieval): …`).

Commit messages must describe **actual** changes.

## Public push policy

Applies **only after** the public repository transition is explicitly approved and completed:

1. Push reviewed commits after every completed iteration to the appropriate public feature, fix, or develop branch.
2. Verify the remote commit identity (`git ls-remote` / `git rev-parse` against the remote tip).
3. Preserve individual meaningful commits on the remote.
4. Integrate into `develop` after mandatory regression gates pass.
5. Keep `main` as the stable release-oriented branch.

Do **not** force-push.

Do **not** publish credentials, private datasets, unrelated application source, or unauthorized third-party code.

A local commit is **not** equivalent to successful remote publication.

## Iteration completion report (required)

Every iteration completion report must include:

1. Starting HEAD
2. Changed files and implementation summary
3. Test results
4. Commit messages and SHAs
5. Final local HEAD
6. Remote branch
7. Verified push status
8. Remaining uncommitted changes

Do not claim an iteration has been published unless the remote commit has been verified.

Template: [docs/templates/iteration-completion-report.md](templates/iteration-completion-report.md).

## Local commands (reminder)

```bash
pnpm install
pnpm build:csharp-analyzer   # when Roslyn / F9 accuracy paths matter
pnpm build
pnpm typecheck
pnpm test
pnpm lint
```

## Current publication gate

Until OSS transition approval:

- Continue committing locally with this policy
- Do **not** push previously private history to a public remote
- Do **not** change repository visibility
- Follow `docs/iterations/f14-oss-1-publication-plan.md`
