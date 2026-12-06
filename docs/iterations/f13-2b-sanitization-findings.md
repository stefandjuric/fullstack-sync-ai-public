# F13.2b — Safe grouped sanitization findings

**No secret values are printed.** Heuristics do not prove absence of secrets.

## Before → after (export audit classifications)

| Category | F13.2 before | F13.2b after | Delta |
| --- | --- | --- | --- |
| HEURISTIC_SECRET_INDICATOR | 55 | 55 | 0 |
| PRIVATE_PROJECT_MATERIAL | 38 | 34 | −4 |
| ABSOLUTE_DEVELOPER_PATH | 12 | 12 | 0 |
| UNKNOWN_CONTENT | 2 | 2 | 0 (observational / excluded) |
| HUMAN_REVIEW_REQUIRED | 2 | 2 | 0 (observational / excluded) |
| UNAPPROVED_LICENSE | 1 | 0 | −1 (Decision A + LICENSE/NOTICE) |
| LOCAL_SNAPSHOT / GIT_HISTORY | 1+1 | 1+1 | Excluded roots |
| Confirmed sensitive | 0 | 0 | — |

Candidate private-marker **content** files after remediation: **8** (all intentional detector/policy/pack deny-list / tests).  
`packages/retrieval/src/seed-discovery.test.ts` no longer carries private project path names (replaced with synthetic `Demo.Api`).

## Grouped classifications

### G1 — Synthetic heuristic detector fixtures

| Field | Value |
| --- | --- |
| Safe refs | `packages/context/src/*.test.ts`, `packages/core/src/{chunks,source-provider}.test.ts`, `packages/retrieval/src/*.test.ts`, `packages/react-analyzer/src/*.test.ts`, `packages/docs/src/docs-foundation.test.ts`, `apps/mcp-server/src/{server,hybrid-context}.test.ts`, `tools/release-export/release-export.test.ts` |
| Category | HEURISTIC_SECRET_INDICATOR (55) |
| Reason | Token-like strings exercise redaction/credential detectors |
| Required in public source? | Yes — regression coverage for redaction/export safety |
| In distribution package? | No (tests not packed) |
| Removable/replaceable? | Not without weakening detectors; keep |
| Owner acknowledgement | Decision D |

### G2 — Intentional private-project detector / policy markers

| Field | Value |
| --- | --- |
| Safe refs | `tools/release-export/policy.v1.json`, `src/sensitive.ts`, `src/classify.ts`, `src/validate.ts`, `release-export.test.ts`, `sanitization-classification-report.md`, `frozen-verification-manifest.json`, `scripts/pack-preview.mjs` (deny-list regex) |
| Category | PRIVATE_PROJECT_MATERIAL |
| Reason | Fail-closed export/pack must detect historical private evaluation names |
| Required in public source? | Yes for export tooling integrity |
| In distribution package? | `pack-preview.mjs` not in npm tarball; detector source may appear in source export |
| Removable/replaceable? | Replacing markers would weaken detection of real private materials |
| Owner acknowledgement | Decision E |

### G3 — Excluded private-named example/eval materials (observational)

| Field | Value |
| --- | --- |
| Safe refs | `packages/docs/examples/*synprivx*` (and similar excluded paths) |
| Category | PRIVATE_PROJECT_MATERIAL (audit hits; not copied into candidate) |
| Reason | Path/policy exclusions keep them out of the public candidate |
| Required in public source? | No |
| In distribution package? | No |
| Removable/replaceable? | Keep as private-repo historical evidence; do not modify historical private evidence |
| Owner acknowledgement | Decision E (residual acceptance) |

### G4 — Synthetic absolute developer paths in tests/docs

| Field | Value |
| --- | --- |
| Safe refs | `packages/context/src/{compact,context,snippets}.test.ts`, `packages/core/src/{api-graph,chunks}.test.ts`, `tools/release-export/release-export.test.ts`, classification report |
| Category | ABSOLUTE_DEVELOPER_PATH (12) |
| Reason | `/home/alice`-style fixtures for path redaction/containment tests |
| Required in public source? | Yes for path-safety regression |
| In distribution package? | No |
| Removable/replaceable? | Already synthetic; further rename optional only |
| Owner acknowledgement | Decision E |

### G5 — Observational excluded roots / review sentinels

| Field | Value |
| --- | --- |
| Safe refs | `.local`, `.git`, `node_modules`, `fixtures/valid-project/fssync-report.json`, `.prettierignore`, `fixtures/test-execution-isolation/credential-sentinel.env` |
| Category | LOCAL_SNAPSHOT / GIT_HISTORY / UNKNOWN_CONTENT / HUMAN_REVIEW_REQUIRED |
| Reason | Observed during walk; excluded from candidate copy |
| Required in public source? | No |
| In distribution package? | No |
| Removable/replaceable? | N/A (not shipped) |
| Owner acknowledgement | Decision D/E as residual process risk |

### G6 — License (resolved for Decision A)

| Field | Value |
| --- | --- |
| Safe refs | `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, package manifests, `scripts/pack-preview.mjs` |
| Category | Was UNAPPROVED_LICENSE; now `APACHE_2_0_APPLIED_PUBLICATION_PENDING` |
| Reason | Owner selected Apache-2.0; publication still blocked by B–J |
| Required in public source? | Yes |
| In distribution package? | Yes |
| Owner acknowledgement | A done; B/C/J still open |

## Remediation performed in F13.2b

- Replaced unnecessary private API path names in `packages/retrieval/src/seed-discovery.test.ts` with synthetic `Demo.Api` (coverage preserved).
- Did **not** weaken scanner rules or remove detector markers.
- Did **not** modify historical private evaluation evidence under excluded paths.

## Remaining owner review

Decisions **D** (heuristics ≠ proof) and **E** (residual detector/test markers + excluded historical materials) remain PENDING.
