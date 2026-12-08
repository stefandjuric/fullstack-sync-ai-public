# Practical use cases

Examples use public-compatible synthetic fixtures. Commands are reproducible. Where MCP projections depend on project-specific IDs, examples show **representative shapes** and mark illustrative fields clearly — they do not invent private application findings.

Primary fixture: `fixtures/valid-project` (React + OpenAPI, zero contract findings).  
ASP.NET/Roslyn companion: `fixtures/react-aspnet-preview` (optional .NET SDK).  
NestJS/TanStack companion: `examples/react-nestjs-tanstack`.

Prerequisites for docs/TI MCP tools: `fssync refresh --project <dir>`.

---

## Use case 1 — Understand an unfamiliar application

**Goal:** Discover modules, components, hooks, and dependency structure.

```bash
fssync doctor --project fixtures/valid-project
fssync refresh --project fixtures/valid-project
```

MCP:

1. `get_dependency_graph` with `projectPath` absolute to the fixture; page with `nodeLimit` / `edgeLimit`.
2. `get_task_context` with explicit seeds (files/symbols) and `direction: "dependencies"`.
3. `list_features` after refresh for Living Documentation candidates.

Ask the agent: “Summarize the dependency graph page and list feature candidates with evidence.”

**Limitation:** Graph membership is static and may omit dynamic edges.

---

## Use case 2 — Trace frontend to backend

**Goal:** Connect React API calls to OpenAPI operations (and NestJS/ASP.NET endpoints when configured).

```bash
fssync scan --project fixtures/valid-project
fssync impact --project fixtures/valid-project --operation "GET /api/users"
```

MCP: `scan_project` → `get_contract_operation` with method/path → `get_change_impact` on an `API_OPERATION` node id from the graph.

On NestJS/ASP.NET fixtures, configure `backend.root` / `backend.framework` and optionally Roslyn.

**Limitation:** Dynamic clients/URLs become `UNRESOLVED_CALL` rather than guessed links.

---

## Use case 3 — Understand business rules

**Goal:** Inspect source-backed rule observations and distinguish them from approved requirements.

MCP after refresh:

- `get_business_rules` — observations (`relevance` defaults toward business).
- `get_requirements` — human-authored requirements only (often empty on synthetic fixtures).

**Distinguish:**

| Kind | Meaning |
| --- | --- |
| Observation | Extracted/normalized from source; not authoritative |
| Approved requirement | Human normative text; never auto-approved from observations |

---

## Use case 4 — Analyze change impact

```bash
fssync impact --project fixtures/valid-project --operation "GET /api/users" --relation all --depth 5
```

MCP: `get_change_impact` with `nodeId`, optional `relation` (`semantic` | `module` | `all`), `maxDepth`, pagination.

Impact may include direct/indirect dependents and unresolved/omission signals depending on graph evidence.

**Do not** treat empty impact / `NO_IMPACT_IDENTIFIED` as proof that a change is safe.

---

## Use case 5 — Explore existing tests

After `fssync refresh`:

- MCP `get_test_context` with optional selectors (`file`, `apiOperation`, `testCaseId`, …).

Shows discovered suites/cases/assertions and structural associations where present.

**Do not** imply static discovery proves tests were executed. Execution `PASSED`/`FAILED` are never emitted by discovery.

---

## Use case 6 — Identify potential test gaps

MCP `detect_test_gaps` with a bounded scope **or** a persisted gap report path.

Results are evidence-backed scenarios with explicit unknown/incomplete classifications where evidence is missing.

**Do not** describe missing evidence as confirmed missing coverage. No aggregate “% covered” product claim.

---

## Use case 7 — Plan verification (EXPERIMENTAL)

MCP `plan_tests` with a persisted plan **or** gap (+ optional impact) inputs.

Recommendations may include run/extend/parameter/create/review/investigate/defer style actions with explainable risk — still experimental after F11.4 remediation messaging.

Does not execute tests.

---

## Use case 8 — Prepare test proposals (EXPERIMENTAL)

MCP `generate_tests` with plan items or a persisted generation artifact; modes `DETERMINISTIC` | `AGENT_ASSISTED` | `AUTO`.

Output is reviewable proposal text/packages. Deterministic mode requires complete GenerationSemantics or it fails closed/limits items.

**Never** auto-applies patches or runs generated tests.

---

## Use case 9 — Developer onboarding

Progressive sequence (also in [developer-onboarding.md](developer-onboarding.md)):

1. `doctor` + graph page  
2. Features / business rules  
3. Contract operations for key APIs  
4. Tests for a feature  
5. Impact for a planned change  
6. Refresh after edits  

Example questions:

- “What features exist and which API operations do they touch?”
- “Show business-rule observations for this feature and whether any approved requirements exist.”
- “Which tests are associated with `GET /api/users`, and what evidence supports that?”

Always ask for tool evidence and source references.

---

## Use case 10 — Refresh application knowledge

1. Note `fssync status` → current.  
2. Edit a source file under the project.  
3. `fssync status` → stale/missing freshness.  
4. `fssync refresh` → regenerate observations; preserve approved requirements / reviewed associations.  
5. Unchanged second refresh → `NO_CHANGE`, zero analyzer invocations when hashes match.

MCP docs/TI tools report staleness and point recovery to `fssync refresh`.
