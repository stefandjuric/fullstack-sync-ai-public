# F15.2 — Intelligence CLI Integration

## Verdict

**F15_2_INTELLIGENCE_CLI_INTEGRATION_COMPLETE**

Final regression: **991 passed / 0 failed / 1 skipped** (113 files). Pack-preview OK with intelligence CLI bundled. MCP inventory remains **19**.

## Isolation

| Item | Value |
| --- | --- |
| Worktree | `/home/stefan/Desktop/fssync-worktrees/f15-intelligence-cli` |
| Branch | `feature/f15-intelligence-cli` |
| Starting HEAD | `3d489bec6d3d9d6a6f172c63fffc20fd6c8ab494` |
| Sibling dirty tree | `f14-sap-csn-public` left untouched |

## Implemented commands

```text
fssync intelligence discover
fssync intelligence status
fssync intelligence import --provider … --artifact …
fssync intelligence refresh [--dry-run] [--force] …
fssync intelligence correlate
```

Flags: `--format`/`--json`, `--enable-discovery`, `--intelligence-config`, `--sarif`/`--csn`/`--odata`, `--correlate`/`--skip-correlation`.

Optional file: `fssync.intelligence.json`.

## End-to-end developer workflow

1. `fssync init` / `doctor`
2. `fssync intelligence discover` (read-only)
3. `fssync intelligence import` for SARIF/CSN/OData (multi-path OData)
4. `fssync intelligence refresh --dry-run` then execute
5. `fssync intelligence correlate` / `status`
6. `fssync mcp` with existing opt-in `includeIntelligence`

## Constraints preserved

- MCP inventory 19
- No new MCP tools
- F15.1 OData inventory 1.1.0 / snapshot 1.0.0
- No scanner / cds / `$metadata` execution
- Docs/TI `status`/`refresh` semantics unchanged

## Release readiness

**RELEASE_PREPARATION_BLOCKED** (owner gates unchanged; F15.2 clears the intelligence usability CLI blocker only).
