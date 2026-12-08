# F10.8 — Controlled Test Execution and Evidence-backed Quality Evaluation

- **Status:** PARTIAL — stopped for architect review (no commit)
- **Date:** 2026-12-05
- **Branch:** `feature/context-budget-optimization`
- **HEAD:** `7f4bc1e` (+ large uncommitted F6–F10.8 tree — do not reset/clean/stash)
- **Package:** `@fssync/test-execution` schema `1.0.0` / engine `f10.8.0`
- **Evaluation:** `docs/iterations/f10-8-execution-evaluation.json`
- **ADR:** `docs/architecture/test-execution-adr.md`

## 1. F10.7 integrity checkpoint

Recovered from `docs/iterations/f10-7-generation-evaluation.json`:

| Metric | Result | Population |
| --- | --- | --- |
| Mode selection | 32/32 | scenarios with mode expectations |
| Deterministic precision | 18/18 | frozen `detIds` |
| Deterministic recall | 18/18 | same `detIds` |
| Assertion preservation | 19/19 | all `GENERATED_PROPOSAL` items |
| Static syntax validity | 19/19 | same proposal-item population |
| Evidence references | 19/19 | same |
| T01–T40 | 40/40 | |
| Critical negatives (reported) | 20/20 named keys | not 29/29 |
| Regression | 9 files / 175 tests | |

**Why 18/18 vs 19/19:** precision/recall use 18 scenario ids; the 19th `GENERATED_PROPOSAL` is T33 (path-rejected proposal) included in assertion/syntax/evidence denominators only.

**29 requested vs 20 reported critical controls:** nine requested categories lack dedicated aggregate keys (unsupported complementary scenario; incorrect assertion polarity; deleting existing assertions; duplicate existing test generation; dynamic params as static; UI replacing backend authz; target dependency install; target config execution; essential outcome omitted by budget). Preserved in remediation backlog. No F10.7 execution-safety defect requiring code fix for F10.8.

## 2. Execution architecture

Separate package `@fssync/test-execution` with `executeAuthorizedTests`, isolation assessment, disposable workspaces, allowlisted process adapter, Vitest/xUnit runners, structured ingest, failure classification, TS mutation, stability, quality, projections, persistence.

## 3. Static versus execution boundaries

Static TI (discover/associate/impact/gap/plan/generate) remains non-executing.
TI does not depend on test-execution.
Scan/MCP paths must not import test-execution (enforced in `tests/no-execute.test.ts`).

## 4. Authorization semantics

Validated authorization contract; never inferred from generation-ready, proposals, comments, or MCP.

## 5–6. Isolation capabilities

| Control | Status |
| --- | --- |
| Docker network-none / memory / pids / no-new-privileges | verified |
| Local node/dotnet/alpine images (no pull) | present |
| Host bwrap/unshare | unavailable |
| TRUSTED_FIXTURE label distinct from sandbox claim | verified |
| Tempdir-as-sandbox claim | rejected by policy |

**Verdict:** PARTIAL (`isolationVerdict: PARTIAL`).

## 7. Runner capability matrix

See `docs/architecture/test-execution-runner-capability-matrix.md`.
Vitest execution supported (trusted fixture). xUnit execution partial (BLOCKED_DEPENDENCY without restored packages; TRX ingest supported).

## 8. Compilation validation

TypeScript `noEmit` typecheck of application sources in disposable workspaces; distinct from syntax-only and runtime.

## 9. Actual execution results

- E01 Vitest trusted fixture: PASSED (actual runner)
- E02 xUnit: honest BLOCKED_DEPENDENCY + sample TRX ingest (not claimed as live execution success)
- Docker probes E24/E26: verified
- Paired mutation E30 SURVIVED / E31 KILLED on `quantity >= 1` → `>` 

## 10–11. Structured ingest and failure classification

Vitest JSON + TRX parsers; malformed/ambiguous/unresolved mappings preserved.
Failure classifications evidence-backed; assertion failures keep unresolved causality.

## 12–13. Mutation

TS AST operators including boundary/state/boolean.
Paired comparison denominator 1: existing-only SURVIVED; with generated KILLED; improved true.
C# mutation unsupported.

## 14. Stability

E35 consistent pass with `flakinessClaim: not-claimed`.
E36/E37 mixed vs infrastructure instability classified without non-flaky claims.

## 15. Execution evidence provenance

Evidence references include run id, snapshot, isolation classification, provenance string; `requirementSatisfactionClaim: unverified`; historical semantics preserved via `originalSourceSnapshotId`.

## 16. Raw evaluation metrics

From evaluation JSON:

- Scenarios: **48/48**
- Eligibility: 10/10
- Structured parse: 4/4
- Failure classification: 4/4
- Mutation outcome: 8/8
- Evidence provenance: 1/1
- Fabricated outcomes / unauthorized executions / requirement satisfaction claims / approved requirement mutations: **0**
- Critical negatives: all listed keys true (29 policy controls in F10.8 set)

## 17. Simulated versus actual populations

| Kind | Role |
| --- | --- |
| contract | authorization, classification, budgets |
| simulated-parse | JSON/TRX mapping |
| trusted-fixture | actual Vitest runs |
| docker-isolated | actual Docker probes |
| mutation / stability | actual where noted |

Simulated results are not presented as actual execution.

## 18. Critical negative controls

All F10.8 listed critical controls passed in evaluation JSON.
Unavailable host-namespace isolation remains explicitly unverified (not claimed via simulation).

## 19. Resource consumption

Example campaign run: 12 runner invocations, 2 mutation attempts (under caps).

## 20. Regression counts

Focused run (9 files): **177/177** passed

- `@fssync/test-execution` execution tests (incl. frozen E01–E48)
- F10.1–F10.7 TI: foundation, discovery, traceability, impact, gap, plan, generation
- `tests/no-execute.test.ts` extended (scan/MCP/TI must not import `@fssync/test-execution`)

## 21. Build / typecheck / eslint

- `@fssync/test-execution` build: pass
- `@fssync/test-execution` typecheck: pass
- eslint `packages/test-execution/src`: pass (0 warnings)

## 22. Known limitations

- General untrusted execution not COMPLETE
- xUnit live execution blocked without pre-restored NuGet
- C# mutation unsupported
- Host bwrap/unshare unavailable
- No live Synprivx/Synprivy
- F10.7 nine unnamed critical categories remain backlog items
- Analyzer incremental / F9 drift P/R / F8.23 unchanged

## 23. Recommended F10.9 scope

- Architect decision on read-only MCP projections of persisted execution reports only
- Do not expose process execution via MCP
- Offline xUnit fixture packaging if execution completeness desired
- Optional C# mutation via Roslyn if approved
- Real-world execution deferred to F10.10 with separate authorization
