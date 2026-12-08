# Developer onboarding guide

Lightweight workflow for an unfamiliar developer using FullStack Sync AI with an AI coding agent. Documentation only — there is no dedicated onboarding engine.

## Prerequisites

1. Install the local preview package ([quickstart.md](quickstart.md)).
2. `fssync init` + `fssync doctor` on the target project.
3. `fssync refresh` so Living Documentation and Test Intelligence artifacts exist.
4. Configure project-local MCP ([integrations/cursor-and-codex.md](integrations/cursor-and-codex.md)).
5. Confirm 19 tools appear and `get_documentation_status` succeeds.

## Suggested sequence

### 1. Understand project structure

Ask: “Using FullStack Sync AI, summarize frontend root, OpenAPI contract, and doctor readiness.”

Tools: rely on prior `doctor` output; MCP `get_dependency_graph` (modules page).

### 2. Explore major architecture boundaries

Ask: “Page the dependency graph for MODULE and API_OPERATION nodes. What are the main boundaries?”

Request evidence: node ids, file paths, edge types.

### 3. Identify frontend and backend entry points

Ask: “Which React components/hooks call APIs? Which OpenAPI operations exist for those paths?”

Tools: `scan_project`, `get_contract_operation`, `get_task_context` with file/symbol seeds.

### 4. Understand API contracts

Ask: “For `GET /api/...`, show parameters, request schema, and response schemas from the contract tool.”

### 5. Explore features and business rules

Ask: “List features. For one feature, show business-rule observations and any approved requirements.”

Tools: `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`.

**Remember:** observations ≠ approved requirements.

### 6. Understand existing tests

Ask: “What tests are associated with this feature or API operation? Cite assertion evidence.”

Tool: `get_test_context`. Static discovery ≠ execution.

### 7. Investigate a specific development task

Provide explicit seeds (files, symbols, operations). Ask for `get_task_context` with `direction` set deliberately (`dependencies` vs `dependents`).

Ask the agent to keep `description` as metadata only and to cite node ids.

### 8. Identify affected components and verification needs

Ask: “What is the static change impact for this operation/node? What potential test gaps or experimental plan items appear?”

Tools: `get_change_impact`, `get_affected_tests`, `detect_test_gaps`, optional experimental `plan_tests`.

Treat empty impact as incomplete evidence, not safety.

## Requesting evidence

Good prompts:

- “Cite the MCP tool name and artifact freshness status.”
- “Include source file paths and line evidence from the tool result.”
- “Separate observations from approved requirements.”
- “Label experimental planning/generation clearly.”

## Identifying stale or incomplete knowledge

| Signal | Action |
| --- | --- |
| `STALE` / `requiredRefresh: true` | Run `fssync refresh` |
| `MISSING` / `*_UNAVAILABLE` | Run `fssync refresh`; confirm paths |
| `INCOMPLETE` TI on sparse projects | Expected; do not invent coverage |
| Ambiguous feature/symbol | Resolve using returned candidates — do not guess |
| Mid-session source edits | Refresh; experimental hybrid modes fail closed on hash drift |

## Out of scope

- Auto-generated project tutorials
- Guaranteed completeness of rules/tests/dependencies
- Controlled execution during public alpha
