# F13.3 — Developer evaluation workflow

**Goal:** Decide whether FullStack Sync AI is useful enough on a real authorized project to keep using it.  
**Do not** modify production code unless you choose a safe local branch or disposable copy.  
**Do not** expect the tool to execute your application or tests.

Companion: [f13-3-participant-quickstart.md](f13-3-participant-quickstart.md), [f13-3-example-prompts.md](f13-3-example-prompts.md), [f13-3-feedback-questionnaire.md](f13-3-feedback-questionnaire.md).

## Before you start

- You have the pinned tarball and verified SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`.
- You may analyze an authorized React + TypeScript app with a local OpenAPI 3.x JSON file (ASP.NET Core optional).
- Linux is the verified platform.

## Workflow

### 1. Install independently

Install from the supplied tarball with `--ignore-scripts`. Confirm `fssync --version` prints `0.1.0-preview.1`.

### 2. Initialize on your project

```bash
fssync init --project /absolute/path/to/your-app
fssync doctor --project /absolute/path/to/your-app
```

Resolve ambiguous discovery manually. Keep secrets out of config.

### 3. First analysis and artifacts

```bash
fssync scan --project /absolute/path/to/your-app
fssync refresh --project /absolute/path/to/your-app
fssync status --project /absolute/path/to/your-app --format json
```

Inspect `.fssync/documentation/` and `.fssync/test-intelligence/` (JSON). Note anything useful or confusing.

### 4. Connect MCP to Cursor

Add project-local `.cursor/mcp.json` (see quickstart). Reload MCP. Confirm **19** tools.

### 5. Ask a genuine technical question

Use your agent with FullStack Sync AI tools (or CLI) on a real question about **your** app — for example an endpoint mismatch, feature inventory, or change impact. Sample prompts: [f13-3-example-prompts.md](f13-3-example-prompts.md).

### 6. Verify against source evidence

For each non-trivial answer, open the cited file/line or OpenAPI operation and mark:

- **Observed evidence** — present in tool/CLI output and matches source
- **Potential finding** — plausible but needs human judgment
- **Unsupported conclusion** — invented path, runtime claim, or requirement “satisfaction”

### 7. Inspect business rules and test intelligence

After `refresh`:

- CLI/MCP: documentation status, features, business rules
- Test context / discovered tests (static only — not PASSED/FAILED execution)

Treat `plan_tests` / `generate_tests` as **EXPERIMENTAL** if you try them.

### 8. Investigate a proposed change (static impact)

Pick a known operation or graph node:

```bash
fssync impact --project /absolute/path/to/your-app --operation "GET /api/<known-operation>"
```

Or MCP `get_change_impact`. Record whether the dependent list helps you reason — without treating it as a breakage prediction.

### 9. Refresh after a participant-controlled change

On a disposable edit (or a change you already planned):

1. Note `fssync status` before the edit.
2. Change a client call, DTO usage, or OpenAPI path you control.
3. Run `fssync refresh` (and `scan` if contract-focused).
4. Confirm what updated vs stayed stale.

You are not required to modify production; a local copy is enough.

### 10. Decide continued use

Answer honestly: would you use this again next week on a real task? Capture details in the feedback questionnaire (~10 minutes).

## Evidence language (required)

| Label | Meaning |
| --- | --- |
| Observed evidence | Tool/CLI output grounded in files, operations, or persisted artifacts |
| Potential finding | Heuristic or incomplete static match; needs review |
| Unsupported | Runtime behavior, secret values, requirement satisfaction, or execution pass/fail |

## Success for this workflow (participant-facing)

You completed steps 1–6 at minimum, verified at least one answer against source, and submitted feedback. Full steps 1–10 are preferred for a complete evaluation.
