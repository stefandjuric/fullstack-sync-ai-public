# Capability matrix and limitations

Classifications used below:

| Class | Meaning |
| --- | --- |
| ENABLED_BY_DEFAULT | Available without special flags |
| AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Requires config/env/build steps |
| EXPERIMENTAL | Opt-in; limitations must be advertised |
| DISABLED_FOR_PUBLIC_ALPHA | Present in codebase but not public-alpha surface |
| NOT_SUPPORTED | Out of scope |
| BLOCKED | Cannot complete without missing dependency/authorization |

## Product surface

| Capability | Classification | Notes |
| --- | --- | --- |
| Contract scan (`fssync scan` / `scan_project`) | ENABLED_BY_DEFAULT | OpenAPI 3.x JSON local only |
| Dependency graph | ENABLED_BY_DEFAULT | Schema `1.1.0`; pagination required for large graphs |
| Change impact | ENABLED_BY_DEFAULT | Static dependents; not runtime prediction |
| Task context (production) | ENABLED_BY_DEFAULT | Explicit seeds; description is metadata |
| Living Documentation refresh | ENABLED_BY_DEFAULT | Via `fssync refresh` |
| Test Intelligence refresh | ENABLED_BY_DEFAULT | Discovery/associations; no execution |
| MCP 19 production tools | ENABLED_BY_DEFAULT | Passive-only; docs/TI need artifacts |
| NestJS static analysis | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | `backend.framework` / `auto` |
| ASP.NET static subset | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | No SDK required for subset |
| ASP.NET Roslyn analysis | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | .NET SDK ≥ 8 + built DLL / `FSSYNC_CSHARP_ANALYZER` |
| Experimental hybrid/adaptive context modes | EXPERIMENTAL | Opt-in `get_task_context` `mode` values |
| Experimental `analyze_api_change` | EXPERIMENTAL | `--experimental-tools` / env |
| Experimental `plan_tests` | EXPERIMENTAL | Needs plan and/or impact+gap inputs; messaging-limited |
| Experimental `generate_tests` | EXPERIMENTAL | Reviewable proposals only; never apply/execute |
| Passive execution reports (`get_test_quality`) | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Persisted report path; historical only |
| Controlled target execution | DISABLED_FOR_PUBLIC_ALPHA | No CLI/MCP execute |
| Vue/Angular/Svelte/React Native/`.js` | NOT_SUPPORTED | Discovery/doctor flags |
| OpenAPI YAML / Swagger 2 / remote `$ref` | NOT_SUPPORTED | Fail closed |
| Proven aggregate token savings | NOT_SUPPORTED | No universal claim; prior benchmarks were opt-in experimental |
| Cross-platform Win/macOS verification | NOT_SUPPORTED (unverified) | Linux x86_64 verified for clean install |

## Analytical limitations (accepted residuals)

| Topic | Limitation |
| --- | --- |
| Framework coverage | Only documented React/TS, TanStack Query, NestJS, ASP.NET subsets |
| Dynamic behavior | Dynamic URLs, factories, reflection → unresolved/skipped |
| Static source analysis | No runtime execution of application code |
| Missing graph membership | Source-backed rules without `graphNodeId` carry explicit analysis limitations; nodes are not fabricated (F11.4) |
| Business-rule inference | Observations ≠ approved requirements; never auto-approved |
| Requirement authority | Human-approved requirements remain normative |
| Test discovery | Structural discovery only; never emits execution `PASSED`/`FAILED` |
| Assertion comparison | Faceted evidence; no COVERED/UNCOVERED booleans as proof |
| Impact analysis | Missing membership and unresolved edges limit completeness; no safe-to-change claim |
| Potential test gaps | Evidence-backed scenarios + unknown classifications — not confirmed missing tests |
| GenerationSemantics | Deterministic generation requires complete semantics; otherwise blocked/limited |
| Artifact freshness | File existence ≠ current; status compares content hashes |
| Roslyn prerequisites | Not bundled; missing required DLL fails closed |
| Aggregate project-quality % | Not published as a product metric |

## Operating system evidence

| Environment | Status |
| --- | --- |
| Linux x86_64 host install + CLI/MCP/Roslyn | Verified (F11.6) |
| Linux Docker `node:22-alpine` npm install | Verified (install smoke) |
| Windows | Not verified |
| macOS | Not verified |

F11.6 overall clean-environment classification remains **PARTIAL** because Docker installation and full Roslyn verification used different environments.
