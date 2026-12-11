# External MCP Federation — Research Prototype (F15-R1)

Isolated research-only code. **Not** a production package. **Not** imported by CLI/MCP defaults.

Demonstrates:

1. Explicit provider configuration and execution modes (`DISABLED` / `SNAPSHOT` / `LIVE_OPT_IN`)
2. Tool allowlists independent of server annotations
3. Schema validation, bounded calls, timeouts, cancellation, cleanup
4. Evidence normalization into `imported-tool-claim`-compatible projections
5. Mock CAP-docs and Sonar-like providers for abstraction reuse
6. Context enrichment comparison under a fixed character budget

Production integration status: **NOT_IMPLEMENTED**.
