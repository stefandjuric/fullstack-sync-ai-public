# F15.2.2 — Public Alpha Release Candidate Preparation

## Objective

Prepare a secure, reproducible, installable release candidate of the current FullStack Sync AI product after F15.2.1 verification closure.

Accepted baselines:

- `F15_2_1_VERIFICATION_COMPLETE`
- `TECHNICALLY_READY_FOR_RELEASE_PREPARATION`
- Publication eligibility remains `NOT_READY_FOR_PUBLICATION` until owner gates clear

Proposed next public version: **`0.2.0-alpha.1`** (owner approval required). Do not publish or finalize that version in this iteration.

Technical pack-preview stamp remains **`0.1.0-preview.1`** (`private: true`, Apache-2.0) until the owner selects and authorizes the public version string.

## Scope

This iteration addresses release blockers and publication hygiene. It does **not** implement deeper SAP capabilities (CAP handler analysis, live `$metadata`, CDS aspects, SAP-aware impact, etc.).

In scope:

1. Export security audit and finding reconciliation
2. Sanitization / non-blocking classification of synthetic heuristic hits
3. Prevention of personal absolute paths in public-bound reports
4. Correlation freshness closure for F15.2.1 A21
5. Local release-candidate packaging and isolated install verification
6. Dual regression profiles
7. Public-safe release documentation and remaining owner gates

Out of scope:

- npm publication
- `main` merge / release tags
- Force-push / history rewrite
- Independent human pilot execution (protocol only)
- Claiming Cursor IDE validation complete without IDE evidence

## Versioning policy evaluation

| Layer | Current | Proposed | Notes |
| --- | --- | --- | --- |
| Workspace `package.json` | `0.1.0` | unchanged | Monorepo internal |
| Pack-preview tarball | `0.1.0-preview.1` | keep until owner retag | `private: true` |
| Published GitHub/npm alpha | `0.1.0-alpha.1` | **`0.2.0-alpha.1`** | Jump reflects F14/F15 intelligence surface; owner must approve |

## Deliverables

- `docs/iterations/f15-2-2-release-preparation-report.md`
- `docs/iterations/f15-2-2-export-finding-reconciliation.json`
- `docs/iterations/f15-2-2-security-audit-results.json`
- `docs/iterations/f15-2-2-package-verification-results.json`
- `docs/iterations/f15-2-2-regression-results.json`
- `docs/iterations/f15-2-2-publication-acceptance-matrix.json`
- `docs/iterations/f15-2-2-remaining-owner-gates.md`
- Public-safe draft release notes / upgrade / Cursor / pilot protocol under `docs/launch/` and `docs/integrations/`

Sensitive evidence, tarballs, and SBOM sidecars stay under ignored `.local/` only.

## A21 correlation freshness

F15.2.1 recorded A21 as `PARTIALLY_VERIFIED` because selective refresh could leave correlation freshness stale when an inventory fingerprint was passed as `expectedSourceSnapshotContentHash` against reused provider generation hashes.

F15.2.2 treats that as an **implementation defect**, not expected behavior under normal selective refresh + recorrelation flags. Fix: correlate using intrinsic provider freshness after selective import/reuse (CLI `correlate` / import `--correlate`, orchestration recomputation). Explicit drifted fingerprints still correctly mark stale evidence. Incomplete refresh (`skipCorrelation`) remains `generationConsistency=incomplete`.

Historical note: the A1–A31 reconstruction from F15.2.1 is **not** an exact reproduction of the original truncated owner prompt; that limitation is preserved.

## Non-goals

Do not disable scanners, weaken secret detection for production paths, fabricate owner approvals, or remove legitimate runtime packages (`@fssync/intelligence`, eval infrastructure) to clear export checks.
