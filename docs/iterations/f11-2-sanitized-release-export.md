# F11.2 — Sanitized Open Source Release Export

- **F11.2 verdict:** COMPLETE
- **Public `v0.1.0-alpha` verdict:** NOT READY (unchanged)
- **Date:** 2026-12-05
- **Branch / HEAD:** `feature/context-budget-optimization` @ `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`
- **Working tree:** Substantial pre-existing uncommitted F1–F10 / F11.1 work **preserved** (no reset/clean/stash/commit/push)
- **Remote:** PRIVATE (unchanged)

---

## 1. Executive summary

F11.2 delivers a deterministic, allowlist-based, fail-closed **sanitized release export** process that stages approved files under ignored `.local/release-export/candidate` only. Frozen scenarios S01–S24 pass. An actual-repo export produced **639 files (~6.95 MiB)** with status **`NOT_READY_FOR_PUBLICATION`**.

Publication remains blocked by missing license approval, private project references in otherwise-public docs, stale `pack:preview`, and missing user-facing docs/TI CLI (F11.3+). A successful staging directory is **not** a release approval.

## 2. Repository identity

| Field | Value |
| --- | --- |
| Toplevel | `fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e` (matches F11.1 handover) |
| Visibility | PRIVATE |
| Source integrity around export | Unchanged (`git status --porcelain` fingerprint identical before/after) |

### Material discrepancies at session start

1. `docs/roadmap/open-source-release-roadmap.md` — **missing** (referenced by brief; created here)
2. `docs/roadmap/open-source-release-blockers.json` — **missing** (created here)
3. Branch/HEAD and uncommitted work matched prior report — **no conflict**

## 3. Release-export architecture

Maintainer tooling lives in `tools/release-export/` (not a second product tree):

| Piece | Path |
| --- | --- |
| Versioned policy | `tools/release-export/policy.v1.json` |
| Implementation | `tools/release-export/src/*` |
| Frozen scenarios | `tools/release-export/frozen-verification-manifest.json` |
| Tests | `tools/release-export/release-export.test.ts` |
| License checklist | `tools/release-export/license-decision-checklist.md` |
| Architecture note | `docs/architecture/open-source-release-export-policy.md` |

Commands:

```bash
pnpm release:export:plan
pnpm release:export
pnpm release:export:verify
```

Flow: policy → allowlist walk → classification → provenance → path/symlink/size/type safety → sensitive heuristics → package closure → copy to staging → public/internal manifests → verify.

## 4. File classification policy

Explicit classifications (no automatic “all markdown is public”):

`PUBLIC_SOURCE` · `PUBLIC_BUILD_INPUT` · `PUBLIC_TEST` · `PUBLIC_SYNTHETIC_FIXTURE` · `PUBLIC_DOCUMENTATION` · `INTERNAL_DOCUMENTATION` · `PRIVATE_EVALUATION` · `PRIVATE_PROJECT_MATERIAL` · `GENERATED_ARTIFACT` · `SENSITIVE_OR_REVIEW_REQUIRED` · `UNKNOWN`

Unknown / non-allowlisted content cannot silently enter the candidate.

## 5. Dependency closure assessment

Required workspace packages for static + passive MCP are present in the candidate, including:

- `@fssync/docs`
- `@fssync/test-intelligence`
- `@fssync/test-execution` (for `/passive`)

Passive entry `packages/test-execution/src/passive.ts` is included. Controlled execution remains disabled for public alpha messaging.

**F11.5 exact packaging blockers:**

1. `scripts/pack-preview.mjs` omits `@fssync/docs`, `@fssync/test-intelligence`, `@fssync/test-execution`
2. Preview metadata incorrectly stamps `license: 'MIT'`
3. Do not claim install success until F11.6 clean-environment verification

No execution-package redesign was performed in F11.2.

## 6. Private-content handling

Excluded by default: `.git`, `.local`, `node_modules`, dist/coverage, agent-telemetry, Synprivx/Synprivy path markers, campaign eval scripts, non-allowlisted fixtures/docs.

Best public demo fixture candidate: **`fixtures/valid-project`** (synthetic; already required by AGENTS.md zero-findings gate).

Private markers still appear **inside** some allowlisted public docs/README/tests → findings require F12 rewrite/exclude work. No automatic text rewriting was performed.

## 7. Sensitive-content validation

Bounded local heuristics detect PEM markers, provider tokens, JWTs, credential URLs, hardcoded secret assignments, absolute developer paths, and private project name markers.

Diagnostics report **path / category / location / severity / required action** only — **never secret values**.

Heuristic hits in tests (54) are treated as **review-required** (likely synthetic false positives). Heuristics do **not** prove absence of all secrets.

## 8. Filesystem safety

Implemented: relative/normalized paths, traversal rejection, absolute rejection, external symlink rejection, destination containment under `.local/`, refusal to overwrite unrelated non-empty destinations, case-insensitive collision detection, max file/export size, unreviewed binary rejection.

## 9. License status

| Item | Result |
| --- | --- |
| Approved license | **No** |
| Preferred candidate | Apache-2.0 (pending) |
| LICENSE file added | **No** (forbidden until approval) |
| Preview MIT stamp | Still present → `INCONSISTENT_PREVIEW_STAMP` |
| Publication eligibility | `NOT_READY_FOR_PUBLICATION` |

Checklist: `tools/release-export/license-decision-checklist.md`

## 10. Frozen verification results

S01–S24 implemented in `tools/release-export/release-export.test.ts`.

**Result: 26/26 passed** (24 scenarios + frozen manifest + policy invariant).

## 11. Actual candidate export results

| Metric | Value |
| --- | --- |
| Status | `NOT_READY_FOR_PUBLICATION` |
| Staging | `.local/release-export/candidate` (ignored) |
| Files copied | 639 |
| Bytes | 6,946,992 |
| contentManifestSha256 | `eb75a52a008cb4744dd77781cd57c4c37027c0706cdad1468027cbf69962505e` |
| Package closure | complete |
| Passive dependency | present |
| Verify | ok |
| Public manifest absolute home paths | none |

## 12. Candidate file counts and sizes

See section 11 and `docs/iterations/f11-2-release-export-evaluation.json`.

Included package dirs: all required apps/packages for static+passive MCP plus `@fssync/eval` (optional contributor harness).

## 13. Source integrity verification

Export did not modify the source working tree outside staging. Porcelain fingerprint unchanged.

No commits, pushes, history rewrites, or visibility changes.

## 14. Remaining public-release blockers

1. License approval + NOTICE / metadata alignment
2. Remove incorrect MIT stamp + repair pack closure (F11.5)
3. User-facing docs/TI prepare CLI (F11.3)
4. Scrub/rewrite private project references & absolute paths in public surface (F12)
5. Resolve MCP 7-vs-19 documentation drift (F12)
6. Keep execution disabled; do not oversell planning/generation (F11.4/F13)
7. Review heuristic secret findings before publication

## 15. Exact F11.3 prerequisites

1. Reuse existing `@fssync/docs` / `@fssync/test-intelligence` APIs — do not invent a second artifact model
2. Smallest CLI surface: prepare/status for docs + tests; optional `setup cursor` (project-local only)
3. Fail closed on missing/stale artifacts with actionable recovery text
4. Do not implement packaging publish (F11.5) or clean-room install proof (F11.6) inside F11.3
5. Do not add LICENSE; do not create a public repository

## 16. Recommended architect decision

**Accept F11.2 as COMPLETE** for sanitized export machinery.

Authorize **F11.3** (Unified CLI and Artifact Lifecycle) next, in parallel with human license decision work, while keeping public readiness **NOT READY**.

---

## Persistent handover

| Item | Value |
| --- | --- |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Export policy | `tools/release-export/policy.v1.json` |
| Commands | `pnpm release:export:plan` / `export` / `verify` |
| Manifest schema | `1.0.0` (public + internal) |
| Staging | `.local/release-export/candidate` |
| Verification | 26/26 synthetic; actual export verify ok |
| Unresolved | license; private refs; pack:preview; docs/TI CLI; heuristic reviews |
| Next docs | this file; `f11-2-release-export-evaluation.json`; roadmap; blockers; export policy ADR |

### Files added (F11.2)

- `tools/release-export/**`
- `docs/architecture/open-source-release-export-policy.md`
- `docs/iterations/f11-2-sanitized-release-export.md`
- `docs/iterations/f11-2-release-export-evaluation.json`
- `docs/roadmap/open-source-release-roadmap.md`
- `docs/roadmap/open-source-release-blockers.json`

### Files modified (F11.2)

- `package.json` (release:export scripts)
- `vitest.config.ts` (include tools tests)
- `.gitignore` (explicit release-export staging note)
- `AGENTS.md` (maintainer release-export commands + boundary)

**Stop for architect review.**
