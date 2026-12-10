# Draft release notes — FullStack Sync AI `0.2.0-alpha.1` (proposed)

**Status:** Draft only. Not published. Pack-preview technical candidate remains `0.1.0-preview.1` (`private: true`) until the owner approves the public version string.

## Highlights

- Passive Application Intelligence CLI (`fssync intelligence`) for SARIF, SAP CAP CSN, and multi-artifact OData V4 metadata
- Incremental refresh with selective artifact reuse and correlation freshness fixes
- Opt-in MCP `includeIntelligence` packing into unified task context (default off)
- Living Documentation + Test Intelligence refresh paths unchanged in spirit; controlled execution remains disabled for public alpha

## Important limitations

- SAP CSN and OData support is **passive artifact-based** intelligence (imported-tool-claim). Deep CAP handler analysis is **not** implemented.
- Authentic EDMX evaluation covered **OData V4.0**; V4.01 remains synthetically evaluated.
- Controlled target execution is **intentionally disabled**.
- L2/L3 agent productivity experiments remain deferred.
- Serialized context characters are **not** measured LLM tokens.
- Publication eligibility remains `NOT_READY_FOR_PUBLICATION` until owner gates clear.

## Upgrade from `0.1.0-alpha.1`

1. Install the new candidate (tarball or future npm tag after owner publish).
2. Re-run `fssync doctor` / `fssync refresh` for docs/TI artifacts as needed.
3. Use `fssync intelligence` for SARIF/CSN/OData — these commands did not exist on the published `0.1.0-alpha.1` surface.
4. MCP tool count remains **19**; enable intelligence in `get_task_context` only via explicit `includeIntelligence: true`.

## Security / execution policy

- No automatic scanner/`cds`/`$metadata` execution
- Imported findings are claims, not verified conclusions
- Do not pass `.env` or credential files as config paths
