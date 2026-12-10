# F14-OSS.3 — Full public repository publication report

## Verdict

**F14_OSS_3_PUBLICATION_PARTIAL**

Complete sanitized `develop` history was pushed and verified on the existing public repository. Default-branch switch to `develop` requires a manual `gh` auth step in this environment. npm publication remains out of scope.

## 1. Final security audit

Before push, OSS.3 removed private-evaluation **data** (not only names):

- Deleted synprivx-named example dumps derived from private application analysis (API inventories, DTO/rule samples).
- Removed private ground-truth bindings and recovery/backup manifests from the publication candidate.
- Redacted private OpenAPI/commit digests to public-safe hex placeholders.
- Scrubbed residual private path fragments (`/tmp/...synprivx...`, truncated digests).
- Reconfirmed tip + reachable history: no `/home/stefan`, no `sk_live_*`/`ghp_*` fixtures, no `ContentWriteModel`, no private digests `51dbe980` / `08c3d417`.

Detectors still match real credential shapes. Synthetic fixtures use `fssync_syn_secret_*`.

Intentionally retained: `zrnce|rivio|synprivx|synprivy` markers inside release-export classifiers only.

## 2. Resolution of remaining export warnings

`pnpm release:export:plan` remains `NOT_READY_FOR_PUBLICATION` for **npm packaging**, not as a git-history blocker:

| Category | Role | Git publish |
| --- | --- | --- |
| `.local` / `node_modules` / `.git` | Packaging exclusions | Not committed product source |
| `HEURISTIC_SECRET_INDICATOR` | Synthetic redaction fixtures | Expected; detectors not weakened |
| `PRIVATE_PROJECT_MATERIAL` | Pseudonym mentions / policy paths | Packaging review; underlying private dumps removed |
| `ABSOLUTE_DEVELOPER_PATH` | Redaction-test absolute paths / `/home/devuser` docs | Packaging review |
| `HUMAN_REVIEW_REQUIRED` | Sentinel fixtures / ignore files | Packaging review |

Git source publication proceeded after private-data removal. npm remains unauthorized.

## 3. Verified history counts

| Metric | Value |
| --- | --- |
| Original private `develop` commits (`2583da8`) | 71 |
| Published public `develop` commits | 82 |
| Original commits rewritten & preserved | 71 / 71 (100%) |
| Original commits pruned | 0 |
| Empty intermediate tip commits pruned across filter passes | sanitization-only empties (not originals) |
| New public-safe sanitization / docs / test-hygiene commits | included in the 82 |

Authentic authors/timestamps/messages preserved via history filter (not fabricated).

## 4. Package and capability parity

All 12 packages present, including `@fssync/intelligence` and `@fssync/eval`, plus docs/test-intelligence, SARIF foundation, experimental hybrid/compact paths, and public-safe fixtures/tests.

Invariants: MCP **19**, graph **1.1.0**, BM25 **1.1.0**, compact opt-in, controlled execution disabled.

## 5. Regression results

Pre-push gate: **843 passed, 1 skipped** (Model2Vec research optional). Roslyn source build + typecheck green. Timeout/headroom hygiene only; accuracy thresholds unchanged.

## 6. Exact published branch

`develop` → `stefandjuric/fullstack-sync-ai-public` (`git push public develop:develop`)

## 7. Final local and remote commit SHAs

Recorded externally at publication time (pre-docs tip):

- Local/remote audited tip: `9e6fa89b335497b7853ff9a0a0641b0bc41efbc0`
- Post-docs tip: see final push verification in the completion summary (not self-embedded here)

## 8. Public repository URL

https://github.com/stefandjuric/fullstack-sync-ai-public

## 9. Default branch

**Closed (F14.5.1 verification):** GitHub default branch is now `develop` (confirmed via `gh repo view … --json defaultBranchRef`). The earlier OSS.3 manual `gh repo edit --default-branch develop` blocker is resolved independently of this agent session.

## 10. Verified public accessibility

HTTP 200 for `/tree/develop` and raw `package.json` on `develop` without private-repo credentials.

## 11. Existing release preservation

`main` and tag `v0.1.0-alpha.1` remain at `e24308c09aa8a8bc2fe45269f33b09094f59bcef`. No force-push.

## 12. Private backup preservation

Private repo `stefandjuric/fullstack-sync-ai` unchanged (visibility not flipped). Local backup tip `2583da8` retained. No backup tags pushed.

## 13. Individual new OSS.3 commit themes

- Remove private-evaluation derived artifacts
- Hex-shaped public-safe digest placeholders (+ revert of accidental metric churn)
- Residual path/digest fragment scrub
- README/roadmap alignment for full public develop
- F9.3 / MCP benchmark suite-load timeout/headroom hygiene
- This publication documentation set

## 14. Uncommitted changes

None intended after the documentation commit/push.

## 15. Remaining limitations

- Default branch not yet `develop` (manual)
- npm not published; release-export packaging still `NOT_READY`
- Eventual rename to `fullstack-sync-ai` deferred
- L2/L3 deferred; character budgets ≠ LLM token savings
- Controlled execution remains disabled

## 16. SAP public development readiness

Ready to branch from sanitized public `develop` only. Do not import unsanitized private SAP history. See `f14-oss-3-development-transition.md`.
