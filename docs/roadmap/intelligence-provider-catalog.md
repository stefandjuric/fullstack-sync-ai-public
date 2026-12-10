# Intelligence Provider Catalog

- **Catalog version:** `1.5.0`
- **Date:** 2026-12-10 (updated F14.5.1)
- **Status:** Proposed candidates only unless Implementation status says otherwise
- **Rule:** Do **not** treat entries as implemented or license-cleared.

Legend — Integration mode: `native` | `artifact-import` | `managed-tool` | `connector`  
License review: `not-started` | `needed` | `in-progress` | `blocked` | `cleared` (none cleared here)  
Implementation: `not-started` | `specified` | `partial` | `implemented`

## Already shipping (baseline — not “proposed”)

| Provider | Knowledge | Mode | Format | Status |
| --- | --- | --- | --- | --- |
| OpenAPI JSON | HTTP ops, schemas | native | OpenAPI 3.x JSON | implemented |
| React/ts-morph | modules, hooks, components, calls, chunks | native | `.ts`/`.tsx` | implemented |
| ASP.NET Roslyn (`tools/csharp-analyzer`) | routes, DTOs, rules, tests | native | C# | implemented |
| NestJS / TanStack Query adapters | routes / query keys (partial) | native | TS AST | partial |
| Living Documentation | features, rules, requirements | native pipeline | `.fssync/documentation` | implemented |
| Test Intelligence | suites, assertions, associations | native pipeline | `.fssync/test-intelligence` | implemented |
| Cross-provider correlation | evidence links across providers | native (passive) | `.fssync/intelligence/providers/correlation` | implemented (F14.4 library slice) |
| Provider discovery / lifecycle | readiness, candidates, freshness plan | native (passive) | `.fssync/intelligence/lifecycle` | implemented (F14.5 library slice; discovery ≠ import) |
| TRX ingest (passive/exec path) | xUnit results | artifact-import | TRX | partial (execution package) |

---

## A. SAP / enterprise application model

| Id | Knowledge contribution | Mode | Input candidate | User value | Dependencies | Security | License review | Impl | Eval needs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sap-csn` | CDS entities, elements, assocs, services, actions | artifact-import | Compiler CSN JSON | Model-aware CAP intelligence | `@fssync/intelligence` | Path containment; no module load / no cds | needed (format vs compiler) | implemented (F14.3 passive subset; synthetic fixtures only) | Authentic compiler corpus still required; no cds exec |
| `sap-cds-source` | Source locations for CDS | native/managed later | `.cds` files | Better spans | Parser choice | No eval | needed | not-started | Parser license |
| `sap-odata` | Entity sets, operations | artifact-import | local OData V4 EDMX (multi-artifact inventory F15.1) | API/model correlation | `fast-xml-parser` (MIT) | No remote $metadata fetch; XXE/DTD rejected | needed | implemented (F14.5.1 + F15.1 multi-service inventory; authentic CAP EDMX evaluated) | V2 rejected; no live `$metadata`; CLI wiring deferred to F15.2 |
| `sap-fiori` | UI annotations, app descriptors | artifact-import | `manifest.json`, annotations | UI↔service links | JSON | Path allowlist | needed | not-started | Ambiguous apps |
| `sap-ui5` | Controls/modules | artifact-import / native | UI5 manifests, JS | Frontend graph enrichment | — | No eval | needed | not-started | — |
| `sap-cap-java` | Java handlers | native later | Java sources | Parity with Node CAP | Parser | No build exec | needed | not-started | — |
| `sap-abap-rap` | RAP businesses objects | artifact/connector later | ADT exports? | ERP domain model | — | High | needed | not-started | Feasibility first |

## B. Quality / static analysis

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sarif` | Generic findings | artifact-import | SARIF 2.1.0 JSON | Common ingress for many tools | `@fssync/intelligence` | URI base local-only; size limits | needed (OASIS SARIF use; not legal clearance) | implemented (F14.2 passive subset; synthetic eval only) | Fingerprint dedupe; malformed; authentic corpus still missing |
| `semgrep` | SAST patterns | via SARIF import first; managed later | SARIF / JSON | Security/quality | — | No auto-run | needed | not-started | Rule id stability |
| `codeql` | SAST | SARIF import | SARIF | Deep findings | — | No auto-run | needed | not-started | Stale DB rejection |
| `sonarqube` | Issues, hotspots | artifact-import / connector | Issues JSON export | Portfolio quality | — | No live API default | needed | not-started | Severity mapping |
| `eslint` | Lint issues | artifact-import | ESLint JSON / SARIF | JS/TS hygiene | — | — | needed | not-started | — |
| `roslyn-analyzers` | C# diagnostics | native extend / SARIF | Analyzer SARIF | Align with Roslyn | — | — | needed | partial (native exists) | — |
| `cds-lint` | CDS quality | artifact-import | Lint JSON/SARIF? | CAP hygiene | — | No cds exec | needed | not-started | Format discovery |
| `gitleaks` | Secrets | artifact-import | SARIF/JSON | Secret exposure | — | Redaction critical | needed | not-started | Never echo secrets |
| `trivy` | Vuln/misconfig | artifact-import | SARIF/JSON | Supply chain | — | — | needed | not-started | — |
| `osv` | Vuln DB matches | artifact-import | OSV JSON | Dependency risk | — | No network default | needed | not-started | — |

## C. SBOM / supply chain

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `cyclonedx` | Components, licenses | artifact-import | CycloneDX JSON | Inventory | — | Size limits | needed | not-started | Already emit basic SBOM in release |
| `spdx` | SBOM alt | artifact-import | SPDX JSON | Interop | — | — | needed | not-started | — |
| `syft` | SBOM producer | via CycloneDX | JSON | Inventory | — | No auto-run | needed | not-started | — |
| `grype` | Vuln vs SBOM | artifact-import | JSON/SARIF | Vuln correlation | — | — | needed | not-started | — |

## D. UI / accessibility / docs components

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `storybook-csf` | Stories, args | artifact-import / native | CSF / `index.json` | UI catalog | — | No storybook start | needed | not-started | — |
| `react-docgen` | Prop types | artifact-import | docgen JSON | Component contracts | — | — | needed | not-started | — |
| `axe` / a11y | A11y violations | artifact-import | JSON/SARIF | Accessibility | — | — | needed | not-started | — |
| `lighthouse` | Audits | artifact-import | LHR JSON | Perf/a11y | — | — | needed | not-started | — |

## E. Runtime / telemetry / errors

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `otel` | Spans, resources | artifact-import | OTLP JSON/protobuf files | Runtime topology | Attribute allowlist | No live collector | needed | not-started | Allowlist completeness |
| `prometheus` | Metrics | artifact-import | text/JSON export | SLO signals | — | — | needed | not-started | — |
| `sentry` | Issues, stack frames | artifact-import / connector | Export JSON | Error correlation | — | Credentials ADR | needed | not-started | PII redaction |

## F. Coverage / testing / mutation

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `lcov` | Line coverage | artifact-import | LCOV | Coverage evidence | — | Path containment | needed | not-started | Not COVERED claims |
| `cobertura` | Coverage XML | artifact-import | Cobertura | Same | XXE-safe XML | needed | not-started | — |
| `junit-xml` | Test results | artifact-import | JUnit XML | Execution refs | XXE-safe | needed | not-started | No static PASSED |
| `trx` | .NET results | artifact-import | TRX | Same | Existing partial | needed | partial | — |
| `playwright-report` | E2E | artifact-import | JSON/HTML careful | E2E evidence | — | needed | not-started | — |
| `stryker` | Mutation scores | artifact-import | JSON | Test strength | — | needed | not-started | Non-normative |

## G. Structure / duplication / deps

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `knip` | Unused exports | artifact-import | JSON | Dead code | — | No auto-run | needed | not-started | — |
| `jscpd` | Duplication | artifact-import | JSON | Clone clusters | — | — | needed | not-started | — |
| `dependency-cruiser` | Module deps | artifact-import | JSON | Compare to graph | — | — | needed | not-started | Edge family separation |

## H. Git / ownership / governance

| Id | Knowledge | Mode | Input | Value | Deps | Security | License | Impl | Eval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `git-history` | churn, co-change | native read-only | `.git` | Hotspots | git CLI or pure | No network remotes required | needed | not-started | Co-change ≠ depends |
| `codeowners` | ownership | artifact-import | CODEOWNERS | Review routing | — | — | needed | not-started | — |
| `architecture-adrs` | decisions | artifact-import | `docs/architecture` | Governance links | — | — | needed | not-started | — |

## I. Data / API / i18n / resilience / infra (future)

| Id | Knowledge | Mode | Input | Value | License | Impl |
| --- | --- | --- | --- | --- | --- | --- |
| `ef-core-model` | DbSets, entities | native/artifact | compiled model / migrations | Data graph | needed | not-started |
| `sql-migrations` | schema versions | artifact | SQL | Drift | needed | not-started |
| `asyncapi` / `graphql` / `protobuf` | contracts | artifact | IDL | Multi-protocol | needed | not-started |
| `i18n-resources` | locales | artifact | JSON/PO | Localization gaps | needed | not-started |
| `openfeature` | flags | artifact | JSON | Flag topology | needed | not-started |
| `terraform` / `k8s` / `docker` | infra | artifact | HCL/YAML | Runtime hosts | needed | not-started |
| `resilience-policies` | retries/circuits | native | source patterns | Reliability | needed | not-started |

## Priority recommendation (post F14.7)

1. SARIF (done in F14.2) → Semgrep/ESLint/CodeQL via SARIF  
2. CSN + correlation + lifecycle + OData + incremental orchestration + **unified agent context (F14.7)** → **F14.8 real-world evaluation** → **F15.1 multi-service OData** → F15.2 CLI → Fiori manifests  
3. LCOV + JUnit/TRX alignment with TI execution refs  
4. CycloneDX ingest (complement release SBOM emit)  
5. Git ownership / CODEOWNERS  
6. OTel file export (allowlisted attributes)

Each requires a dedicated iteration with fixtures, security tests, and license notes before “implemented”.
