# F14.2 — Implementation Specification

- **Status:** Ready for implementation
- **Date:** 2026-12-08
- **Depends on:** F14.1 architecture deliverables
- **Verdict gate for start:** `ARCHITECTURE_READY_FOR_F14_2`

## 1. Goal

Implement the **internal intelligence provider foundation** and the **SARIF 2.1.0 passive importer** vertical slice end-to-end (normalize → correlate → persist → project), without a public plugin SDK and without external scanner execution.

## 2. In scope

1. Internal provider lifecycle types and stage result enums (Discover…Project)
2. Shared validation helpers: path containment, size/cardinality caps, JSON parse fail-closed
3. `EvidenceReference` reuse for finding evidence
4. SARIF importer per `docs/specifications/f14-sarif-reference-slice.md`
5. Persistence under `.fssync/intelligence/providers/sarif/`
6. Unit/fixture tests + `tests/no-execute.test.ts` extension
7. Package boundary decision recorded in code comments / AGENTS.md (new package **or** internal module — prefer avoiding cycles)

## 3. Out of scope

- CSN importer implementation (F14.3; spec already written)
- MCP tool registration for intelligence findings (F14.4)
- CLI `refresh` wiring beyond optional minimal library API (prefer library-first)
- Semgrep/Sonar/CodeQL execution
- Graph schema changes / new dependency edge types
- SQLite / new runtime dependencies
- Public SDK, dashboard, npm publish, commits-as-release

## 4. Proposed module layout

Prefer one of:

**Option A (recommended if import graph stays clean):**  
`packages/intelligence/` → `@fssync/intelligence`  
deps: `@fssync/docs` (EvidenceReference), `@fssync/graph` (read-only types), zod  

**Option B:** `packages/docs/src/intelligence/` temporary home if package split is premature — must not create docs ↔ TI cycles.

Do **not** put SARIF parsing inside `@fssync/graph` or `@fssync/test-execution`.

## 5. Public-ish API (internal package exports)

```text
assessProviderReadiness(...)
importSarifArtifact(request) -> SarifImportSnapshot
validateSarifImportSnapshot(snapshot)
persistSarifImportSnapshot(projectRoot, snapshot)  # atomic
loadSarifImportSnapshot(projectRoot) -> availability + snapshot | null
projectSarifFindings(snapshot, budget) -> redacted projection
```

No CLI subcommand is required to accept F14.2 if tests cover the API; a thin `fssync` flag is optional.

## 6. Measurable acceptance criteria

| ID | Criterion | Measure |
| --- | --- | --- |
| A1 | Valid SARIF fixture imports | ≥1 fixture with ≥3 findings; snapshot validates |
| A2 | Fingerprint dedupe | Duplicate results collapse to one logical finding |
| A3 | Path escape rejected | `../` and absolute external paths fail closed |
| A4 | Remote URI rejected | `https://` artifact location does not fetch; marked unresolved |
| A5 | Size cap | Oversized file → failed; no partial corrupt write |
| A6 | Malformed partial | One bad run + one good run → `partial` with diagnostics |
| A7 | Results absent | Empty/missing results → explicit diagnostic; not “secure/clean” |
| A8 | Correlation outcomes | Fixture covers exact + ambiguous + unresolved |
| A9 | Suppression preserved | Suppressed finding retains metadata |
| A10 | No execute | `tests/no-execute` green; importer uses no child_process |
| A11 | Prior retain | Failed persist leaves previous `current.json` intact (temp staging test) |
| A12 | Graph untouched | Import does not add nodes/edges to dependency graph |
| A13 | Typecheck/lint/tests | `pnpm typecheck` + targeted tests pass |
| A14 | AGENTS.md | Provider boundary documented if new package added |

## 7. Evaluation protocol hooks (lightweight)

Reuse `@fssync/eval` patterns only if low-cost; otherwise fixture assertions suffice for F14.2.

Record in `docs/iterations/f14-2-*-evaluation.json` (created in F14.2):

- Fixture precision of ruleId/location extraction (manual expected JSON)
- False exact-merge count (must be 0 on ambiguity fixture)
- Abstention: unresolved locations counted

## 8. Security checklist (blocking)

- [ ] No network
- [ ] No process spawn
- [ ] Symlink escape tests
- [ ] Redaction on messages/excerpts
- [ ] Secrets not logged

## 9. Implementation order

1. Types + readiness enums + path/size guards  
2. SARIF parse/normalize  
3. Identity + dedupe  
4. Correlation against optional symbol span index / file inventory  
5. Persist/load atomic  
6. Redacted projection  
7. Fixtures + no-execute  
8. Docs iteration report  

## 10. Exit verdict language (for F14.2 report)

- `SARIF_SLICE_COMPLETE` — all A1–A14 pass  
- `SARIF_SLICE_PARTIAL` — core import works; MCP/CLI deferred OK if listed  
- `SARIF_SLICE_BLOCKED` — security or graph-semantics regression  

F14.3 may start when contracts are stable even if MCP wiring waits for F14.4.
