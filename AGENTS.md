# Working on FullStack Sync AI

This file is for humans and coding agents changing the scanner.

## Commands

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
pnpm typecheck
pnpm fssync -- scan --project fixtures/valid-project --format json --output ./fssync-report.json
pnpm fssync -- refresh --project fixtures/valid-project
pnpm fssync -- status --project fixtures/valid-project --format json
pnpm fssync -- intelligence status --project fixtures/valid-project --format json
pnpm fssync-mcp
pnpm release:export:plan
pnpm release:export
pnpm release:export:verify
```

Maintainer sanitized release export (`tools/release-export/`) stages an allowlist-based candidate under ignored `.local/release-export/` only. It does not publish, create remotes, add LICENSE, or modify the source tree outside staging. Export status `NOT_READY_FOR_PUBLICATION` is expected until license and public-content blockers clear.

`pnpm test` builds first. Unit tests import TypeScript source through Vitest aliases. CLI tests spawn `apps/cli/dist/main.js`, and MCP tests spawn `apps/mcp-server/dist/main.js`, so a stale bundle is not what they run.

## Package boundaries

- `@fssync/openapi` parses JSON and resolves local `#/` refs. It must not open the network.
- `@fssync/react-analyzer` reads `.ts` and `.tsx` with ts-morph. It must not emit, save source files, or evaluate expressions. `analyzeStructure` records modules, functions, hooks, and components from that AST. A named binding of Zustand's imported `create` is a hook, and a direct `state => state.action` selector records `REFERENCES` to that action. A named React `useCallback` argument is the callback function. `ENCLOSED_BY` links an inner declaration to its nearest enclosing function, hook, or component. Structural diagnostics keep their original reason and detail and add a classification. Classification does not add an edge, remove a diagnostic, or change `analyzeFrontend`.
- `@fssync/core` validates `fssync.config.json` with Zod, compares calls to the contract, and builds the report object. `buildDependencyGraph` turns unique matches from `evaluateCalls` into an `@fssync/graph`. `addStructureToGraph` and `linkApiCalls` add those structural nodes to a graph. They do not scan. `buildProjectDependencyGraph` calls the existing frontend and structure analyzers and then those graph functions. It does not reimplement matching. `analyzeChangeImpact` walks an existing graph toward dependents and does not scan. `relation` selects semantic edges, import edges, or every edge type. The default is every edge type. The project snapshot may include symbol spans beside the graph. Those spans are not part of graph schema `1.1.0`.
- `@fssync/context` assembles a task envelope from an existing snapshot. It resolves explicit seeds, walks semantic dependencies or dependents, ranks nodes and diagnostics, and applies a character budget. Opt-in F14.7 passive intelligence packing (`includeIntelligence` / `loadPassiveIntelligenceContribution`) reads persisted `@fssync/intelligence` projections only — it does not refresh providers, recompute correlation, or promote imported claims. A description is stored and is not used for retrieval. It does not scan target application source for intelligence, execute tools, or call an AI provider.
- `@fssync/eval` is a deterministic retrieval evaluation harness separate from production retrieval. It defines versioned datasets, a common `RetrievalStrategy` interface, IR/coverage/budget/latency metrics, and JSON/Markdown reporting. It does not modify production ranking or call an AI provider.
- `@fssync/reporter` turns that object into console text, JSON, or Markdown. It does not scan.
- `@fssync/graph` stores a directed dependency graph and traverses it in memory. It does not read source files, scan a project, or call an AI provider.
- `@fssync/docs` stores Living Documentation contracts, validation, file persistence, deterministic Markdown rendering, F9.2 observation normalization (`extractBusinessRulesToDocumentation`), F9.3 feature discovery (`discoverFeaturesToDocumentation`), F9.4 precise ownership association plus human-defined features / requirement lifecycle / traceability reports, F9.5 deterministic drift detection (`detectDocumentationDrift`), and F9.6 incremental documentation updates (`planDocumentationUpdate` / `executeDocumentationUpdate`). Incremental updates reuse content hashes and semantic graph impact; React/ASP.NET analyzer execution remains full-project when source inputs change. It references existing graph node ids and SourceChunk ids; it does not build a second graph, auto-approve requirements or feature candidates, claim requirement satisfaction from associations, call an AI provider, or silently rewrite approved requirements when observations change (including when drift findings are emitted). Frontend structured rule observations are produced by `@fssync/react-analyzer` (`extractFrontendRuleObservations`); backend observations adapt existing Roslyn/static ASP.NET outputs. Thin `TestReference` records stay `coverageClaim: 'discovered-only'`.
- `@fssync/intelligence` owns passive intelligence provider contracts, the F14.2 SARIF 2.1.0 artifact importer (normalize/correlate/persist/project), the F14.3 SAP CAP CSN passive importer (`importCsnArtifact`), the F14.4 cross-provider correlation engine (`correlateProviders`), the F14.5 provider discovery/lifecycle readiness projection (`assessProviderLifecycle`), the F14.5.1 OData V4 metadata importer (`importODataArtifact` / F15.1 `importODataArtifacts` multi-artifact inventory), and the F14.6 fingerprint-driven incremental orchestration entrypoint (`refreshIncrementalIntelligence`). Findings, CSN/OData model evidence, and correlations are `imported-tool-claim` / explicit inferred proposals only. CSN associations/compositions, OData navigation, and correlation records stay outside ordinary dependency-graph edges. Documentation proposals never auto-approve; Test Intelligence proposals keep `satisfactionClaim: 'unverified'`. Discovery never implies completed analysis or automatic import. F14.6 reuses the F14.5 lifecycle plan as a non-executing required-work projection, supports NO_CHANGE reuse and selective provider/artifact refresh, recomputes monolithic correlation when required, and never claims React/Roslyn file-scoped analyzer incrementality. F15.1 persists OData under `providers/sap-odata/inventory.json` plus per-artifact snapshots; legacy `current.json` remains readable. It reuses `@fssync/docs` `EvidenceReference` and `@fssync/core` redaction. It does not execute scanners or `cds`, fetch remote URIs / `$metadata`, mutate the dependency graph, call an AI provider, or register MCP tools.
- `@fssync/test-intelligence` owns Test Intelligence contracts (schema `1.0.0`): suites, cases, assertions, subjects, associations, scenarios, execution references, faceted coverage terminology, validation, atomic JSON persistence, F10.2 static discovery normalization (`discoverTestsToIntelligence`), F10.3 evidence-backed traceability (`associateTestsToIntelligence` + bounded projections), F10.4 evidence-backed test impact analysis (`analyzeTestImpact` + impact projections), F10.5 evidence-backed test gap detection (`analyzeTestGaps` + gap projections), F10.6 evidence-backed risk-based test planning (`planTests` + planning projections), and F10.7 evidence-backed hybrid test generation (`generateTests` + generation projections). Impact reuses `@fssync/core` `analyzeChangeImpact` and docs ChangeSet/drift inputs; it does not invent a second graph or impact engine. Gap detection reuses F10.2 assertions, F10.3 associations, optional F10.4 impact reports, docs business rules / approved requirements, and docs bounded condition comparison patterns; it derives non-normative scenarios and classifies static assertion evidence without COVERED/UNCOVERED booleans, execution results, or requirement satisfaction claims. Planning reuses F10.4 impact and F10.5 gap artifacts with a versioned conservative policy; it recommends run/extend/parameter/create/review/investigate/broader/defer actions with explainable risk, priority, lowest adequate test level, reuse, redundancy elimination, dependencies, budgets, and generation-ready handoffs. Generation consumes revalidated F10.6 handoffs and produces reviewable deterministic proposals (Vitest/Jest subset + xUnit) or agent-assisted packages without applying patches, executing tests, calling an LLM, or mutating approved requirements; framework adapters remain internal modules. It reuses `@fssync/docs` `EvidenceReference` and bridges to thin `TestReference` via `toDocsTestReference` / `projectTraceabilityToDocsTestReferences`. Frontend observations come from `@fssync/react-analyzer` (`listFrontendTestFiles` / `extractFrontendTestObservations`); backend observations reuse/extend Roslyn `tests[]`. It does not auto-apply generated changes, execute target application or target tests, claim safe-to-skip guarantees, build a second graph, mutate approved requirements, register MCP tools, or call an AI provider. F10.1–F10.7 are implemented. Static discovery/traceability/impact/gap/planning/generation must never emit execution `PASSED`/`FAILED`. Associations never claim requirement satisfaction (`satisfactionClaim: 'unverified'`). Preserved historical associations may rewrite containing `sourceSnapshotId` for referential integrity while retaining `originalSourceSnapshotId` and leaving evidence ids unchanged. Production `listFrontendFiles` still excludes `*.test|spec` files. This package must not depend on `@fssync/test-execution`.
- `@fssync/test-execution` owns F10.8 controlled execution contracts (schema `1.0.0`): explicit authorization, isolation capability assessment, disposable workspaces, allowlisted process execution, Vitest trusted-fixture execution, xUnit TRX ingest (live xUnit execution may be `BLOCKED_DEPENDENCY` without pre-restored packages), failure classification, bounded TypeScript mutation evaluation, stability observations, quality recommendations, projections, and atomic report persistence. Execution is opt-in and fail-closed. Importing the package does not start processes. General untrusted-code readiness is **PARTIAL** (verified Docker controls + trusted fixtures; not COMPLETE). It consumes Test Intelligence artifacts. Scan defaults and `@fssync/test-intelligence` must not import it. MCP may import only `@fssync/test-execution/passive` for persisted report loading/projections. It does not auto-repair tests or application code, auto-apply proposals to live projects, mutate approved requirements, claim requirement satisfaction, pull container images, network-install dependencies, or call an AI provider. F10.10+ requires separate architect approval.
- `@fssync/cli` parses arguments and writes reports / lifecycle status. It does not reimplement analyzer rules. User-facing Application Intelligence lifecycle: `init`, `doctor`, `scan` (contract only), `status` (zero analyzers), `refresh` (Living Documentation + Test Intelligence under `.fssync/`), `intelligence` (F15.2 passive SARIF/CSN/OData discover/import/status/refresh/correlate via `@fssync/intelligence`; F15-R2 optional `acquire-sap-docs --authorize-snapshot` for SNAPSHOT SAP CAP docs), `explain`, `impact`, `mcp`. Docs/TI `refresh` reuses `@fssync/docs` / `@fssync/test-intelligence` engines, preserves approved requirements and reviewed associations, and does not generate impact/gap/plan/proposal artifacts or execute target tests. `intelligence` never executes scanners, `cds`, or live `$metadata` by default; SAP CAP MCP is never auto-installed. Controlled execution remains **DISABLED_FOR_PUBLIC_ALPHA**.
- `@fssync/mcp-server` exposes the same scan over MCP stdio. `get_dependency_graph` returns a page of `buildProjectDependencyGraph`. `get_change_impact` walks that cached graph toward dependents. `get_task_context` defaults to production `@fssync/context` assembly; opt-in `mode="experimental-hybrid-combined"` uses F8.19 combined discovery + F8.20 adaptive-combined packing over cached graph/BM25 indices (embeddings disabled). Six read-only Living Documentation tools (`list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status`) read persisted `@fssync/docs` artifacts; they do not regenerate documentation, approve requirements, or run analyzers. `list_features` returns compact name-sorted inventory with `omittedCount` / `nextOffset` / `discoveryHints` when truncated; continue via pagination or `apiOperation` / `nameContains` filters. Six non-executing Test Intelligence tools (`get_test_context`, `get_affected_tests`, `detect_test_gaps`, `plan_tests`, `generate_tests`, `get_test_quality`) reuse `@fssync/test-intelligence` APIs and the `@fssync/test-execution/passive` report reader; they do not run analyzers by default, execute target tests, apply proposals, or call an AI provider. Default production discovery is **19** tools. Missing artifacts point recovery to `fssync refresh`. F9.9 readiness is **READY_FOR_CONTROLLED_DEVELOPER_PILOT** (not general production readiness). F10.1–F10.7 are implemented; F10.8 is **PARTIAL**; F10.9 MCP integration is implemented (non-executing); F10.10 real-world evaluation concludes overall **READY_FOR_CONTROLLED_DEVELOPER_PILOT** for static + passive MCP only (planning/generation still partially remediated / experimental for alpha messaging; execution remains PARTIAL). F11.1–F11.5 accepted for their reported scopes; F11.6 clean-environment verification installs the local preview tarball independently (host disposable + Docker), exercises installed CLI/MCP/Roslyn/source-build paths, and keeps public `v0.1.0-alpha` **NOT READY** (owner gates remain). F12 public documentation/DX is complete; F13.1 technical release gate is complete (V26 output containment hardened). F13.2 regenerated the internal RC after V26. F13.2b applies owner-approved **Apache-2.0** (`LICENSE`/`NOTICE`; preview stamps Apache-2.0) while keeping `private: true`. F13.4b: Decision **J** authorized. Public GitHub repo `stefandjuric/fullstack-sync-ai-public` and prerelease `v0.1.0-alpha.1` published (commit `e24308c09aa8a8bc2fe45269f33b09094f59bcef`). npm `fullstack-sync-ai@0.1.0-alpha.1` with tag `alpha` is **pending interactive npm login**. Private repo `stefandjuric/fullstack-sync-ai` must remain private. Independent pilot deferred (not completed). See `docs/iterations/f13-4b-publication-report.md`.  It does not reimplement rules, write reports by default, or call an AI provider.
- Maintainer release export (`tools/release-export/`) is allowlist-based and fail-closed. It classifies provenance, validates path/symlink/size safety, runs bounded sensitive-content heuristics without printing secret values, assesses package closure (including `@fssync/docs`, `@fssync/test-intelligence`, and `@fssync/test-execution/passive`), and writes staging manifests only under `.local/release-export/`. Preview packaging (`scripts/pack-preview.mjs`) stages a `private: true` Apache-2.0 tarball under `.local/pack-preview/` only (publication still NOT_READY_FOR_PUBLICATION). Clean-environment install verification uses that tarball with registry dependency acquisition and `--ignore-scripts`; it does not publish packages, create public remotes, change repository visibility, or rewrite git history.

Do not add a database, dashboard, RAG index, or AI provider. Do not implement suggested patches or AI fix suggestions unless a later iteration asks for them. Living Documentation approved requirements are normative and must never be auto-approved from observations.

## Application Intelligence v3 (F14+)

Authoritative specs live under `docs/architecture/application-intelligence-v3.md`, the F14 ADRs beside it, `docs/roadmap/f14-intelligence-foundation-roadmap.md`, and `docs/specifications/f14-*-*.md`.

- `@fssync/intelligence` owns passive intelligence provider contracts, artifact importers (F14.2 SARIF; F14.3 SAP CSN; F14.5.1 / F15.1 OData multi-artifact), F14.4 cross-provider correlation, F14.5 provider discovery/lifecycle, F14.6 incremental orchestration (`refreshIncrementalIntelligence`), and F15-R2 external MCP foundation (SNAPSHOT SAP CAP docs acquisition; LIVE_OPT_IN rejected). It depends on `@fssync/docs` (EvidenceReference), `@fssync/core` (redaction), and `@modelcontextprotocol/client` for optional stdio acquisition. It must not depend on `@fssync/test-execution`, `@cap-js/mcp-server`, ONNX, or embedding models; must not mutate `@fssync/graph` documents; and must not register MCP tools by default. Persist under `.fssync/intelligence/` (`providers/sarif`, `providers/sap-csn`, `providers/sap-odata` including `inventory.json` + `artifacts/<id>/`, `providers/correlation`, `providers/sap-cap-docs`, `lifecycle`). F14.7 agent access is opt-in via `@fssync/context` / MCP `includeIntelligence` (see `docs/integrations/unified-application-context.md`) and may pack persisted `sapDocs` only. F14.8 authentic CAP evaluation is evaluation-only (`packages/eval/scripts/f14-8-provision-corpus.mjs`, `docs/integrations/f14-8-authentic-evaluation.md`); production paths must not execute `cds`. F15.1 multi-service OData: `docs/specifications/f15-1-multi-service-odata-specification.md`. F15-R2: `docs/integrations/external-mcp-foundation.md`. See also `docs/integrations/sarif-importer.md`, `docs/integrations/csn-importer.md`, `docs/integrations/cross-provider-correlation.md`, `docs/integrations/provider-discovery-lifecycle.md`, `docs/integrations/odata-importer.md`, and `docs/integrations/incremental-intelligence.md`.
- Preserve `@fssync/graph` schema `1.1.0` dependency direction and edge semantics. Do not insert quality findings, telemetry, or Git co-change into ordinary dependency traversal.
- Reuse `@fssync/docs` `EvidenceReference`. Imported scanner/model artifacts are `imported-tool-claim` evidence, not independently verified conclusions. Detection must never imply completed analysis.
- Providers follow Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project. No public plugin SDK; no automatic third-party tool install/execution; no live connectors; no SQLite in F14.x without a new ADR.
- Passive MCP and disabled controlled execution remain the public-alpha defaults.
- **Private checkpoint (F14-GIT.3):** product tree `checkpoint/private-alpha-f14-2` @ `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae`; live tip via `git rev-parse checkpoint/private-alpha-f14-2` (also `develop` / feature branches). Feature worktrees under `~/Desktop/fssync-worktrees/`. See `docs/iterations/f14-git-3-stabilization-report.md`.
- Do not mutate the public alpha (`v0.1.0-alpha.1` / npm `0.1.0-alpha.1`) or private `main` during stabilization. Private remote push requires separate owner approval (`docs/iterations/f14-git-3-remote-backup-plan.md`).

`.cursor/mcp.json` is local and gitignored. Commit `.cursor/mcp.example.json` instead. Do not commit `.env`, `.local/`, `dist/`, or `node_modules/`.

## Git history, commits, and public development (mandatory)

Owner policy: FullStack Sync AI must become a **complete public open-source project with meaningful Git history**, not a single squashed source dump. See `docs/development-workflow.md` and `CONTRIBUTING.md`.

### History preservation (publication)

1. Prefer publishing the **original Git history** when the complete history passes security, privacy, and licensing audit.
2. If sanitization is required, preserve **individual commits**, authentic author metadata, timestamps, commit messages, and development structure wherever safe (for example history-filtering that rewrites unsafe blobs while keeping commit topology).
3. Use a **single snapshot / orphan tip only as a last resort**, and only with **explicit owner approval**.
4. Do **not** squash the entire project history. Do **not** fabricate historical commits, timestamps, or contribution activity.
5. Preserve the original private repository and a verified backup. Do **not** delete either repository.
6. This policy does **not** bypass the initial publication security audit: do not expose previously private Git history before the publication candidate is reviewed and approved (`docs/iterations/f14-oss-1-publication-plan.md`).

### Iterative commit policy

Every implementation iteration must produce **meaningful Git commits** for completed logical units (features, fixes, refactors, tests, docs, ADRs, eval infrastructure, iteration reports). Do **not** accumulate multiple completed iterations into one commit. An iteration is not fully completed until its reviewed changes are **committed**.

Use Conventional Commits (`feat`, `fix`, `refactor`, `test`, `docs`, `perf`, `build`, `ci`, `chore`) with the affected package or area when helpful. Messages must describe actual changes.

### Public push policy (only after OSS transition is explicitly approved and completed)

- Push reviewed commits after every completed iteration to the appropriate public `feature/*`, `fix/*`, or `develop` branch.
- Verify the **remote** commit identity. A local commit is **not** equivalent to successful remote publication.
- Preserve individual meaningful commits. Integrate into `develop` after mandatory regression gates. Keep `main` release-oriented.
- Do **not** force-push. Do **not** publish credentials, private datasets, unrelated application source, or unauthorized third-party code.

### Iteration completion reports (required)

Every iteration completion report must include: (1) starting HEAD, (2) changed files and implementation summary, (3) test results, (4) commit messages and SHAs, (5) final local HEAD, (6) remote branch, (7) verified push status, (8) remaining uncommitted changes. Do not claim an iteration was published unless the remote commit has been verified.

### Publication hygiene (mandatory for public-bound docs/evals)

Do **not** reintroduce publication blockers into committed docs, iteration reports, embedded evaluation Markdown, or public fixtures:

1. Use **portable paths** only (`<repo-root>`, `<repo-worktree>/…`, `import.meta.url` / `path.resolve` from the script file). Never commit personal absolute paths (`/home/<user>/…`, `/Users/<user>/…`, `C:\Users\…`).
2. Keep **generated** evaluation outputs, tarballs, SBOMs, and checksum sidecars under ignored `.local/` (or equivalent). Do not commit machine-local report dumps that embed workstation paths.
3. Preserve **authentic benchmark measurements**, but redact host diagnostics (absolute cache dirs, local usernames) before any public-bound summary is committed.
4. Synthetic secret/path sentinels in tests and fixtures are allowed and must remain detectable by `tools/release-export` heuristics; do **not** weaken production detection or invent owner approvals to clear export findings.
5. Before claiming export readiness, run `pnpm release:export:plan` and reconcile any new `blocksPublication=true` findings. Heuristic hits in `*.test.*` / `fixtures/` / detector-definition files are expected audit noise when non-blocking.
6. Distinguish **public source-tree eligibility** from **npm runtime-package contents**. Excluding private eval corpora from the source export must not strip required runtime packages (`@fssync/intelligence`, etc.) from pack-preview.


## Rules for findings

Prefer a missed issue over a guessed one.

- Add a rule only with a fixture or unit test that fails when the rule is removed.
- Unsupported syntax becomes `UNRESOLVED_CALL` or is ignored. Do not invent a path or a type.
- Do not report `UNKNOWN_REQUEST_FIELD` unless `additionalProperties` is `false`.
- Do not report `RESPONSE_TYPE_MISMATCH` when the TypeScript shape or the schema kind is `unknown`.
- Keep file, line, and column 1-based and relative to the project root.

## Safety checks before changing the analyzer

- Do not call `project.emit()`, `sourceFile.save()`, `transpileModule`, `eval`, `Function`, `child_process`, or dynamic `import()` on scanned files.
- Do not follow symlinks out of the frontend root.
- Do not load `plugins` from the scanned `tsconfig`.
- Keep `noEmit` and `incremental: false` on the in-memory TypeScript project so it cannot write `.tsbuildinfo`.
- Extend `tests/no-execute.test.ts` if a new subsystem touches scanned files.

## Fixtures

`fixtures/valid-project` must finish with zero findings. `fixtures/broken-project` must keep producing the rule ids listed in `tests/fixtures.test.ts`, at the source location of each call. Decoy calls live in `*.test.ts`, `dist/`, `generated/`, and `node_modules/` and must stay invisible.

`fixtures/broken-project/apps/web/src/do-not-execute.ts` exits the process and writes sentinel files if it is ever executed. Do not import it from the scanner.
