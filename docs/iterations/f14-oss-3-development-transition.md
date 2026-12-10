# F14-OSS.3 — Public development transition

## Active public workflow

Canonical public repository: `https://github.com/stefandjuric/fullstack-sync-ai-public`

| Branch | Role |
| --- | --- |
| `develop` | Active integration (complete sanitized product source + history) |
| `main` | Stable / release-oriented (preserves `v0.1.0-alpha.1` snapshot) |
| `feature/*` | Feature work (including future SAP) |
| `fix/*` | Regression repairs |
| `v*` tags | Releases |

Normative process: [docs/development-workflow.md](../development-workflow.md), [CONTRIBUTING.md](../../CONTRIBUTING.md), [AGENTS.md](../../AGENTS.md).

## Mandatory habits

1. Commit each completed logical unit with Conventional Commits.
2. Push reviewed iteration commits to the appropriate public branch.
3. Verify remote SHA after every push (`git ls-remote` / compare to local tip).
4. Integrate into `develop` only after mandatory regression gates.
5. Keep `main` release-oriented. Do not force-push.

## SAP readiness

Do **not** merge any unsanitized private SAP branch into the public repository.

When SAP CAP CSN work begins, create a **new** public-safe branch from the verified sanitized public `develop` tip, for example:

```bash
git fetch public
git checkout -b feature/f14-3-sap-csn public/develop
```

## Private archive

`stefandjuric/fullstack-sync-ai` remains the private backup/archive. Do not change its visibility in this transition. Do not publish backup tags or private-only refs.

## Rename (later)

Eventual canonical name `stefandjuric/fullstack-sync-ai` is deferred. A later controlled rename must preserve public metadata and the private backup. Not part of F14-OSS.3.

## Default branch

Preferred public default branch is `develop` so the repository landing page shows the complete current product. If API permissions block the change, run:

```bash
gh repo edit stefandjuric/fullstack-sync-ai-public --default-branch develop
```
