# Supported capabilities matrix (F15.2.2 RC draft)

| Capability | Status | Notes |
| --- | --- | --- |
| OpenAPI contract scan (React ↔ local OpenAPI) | Supported | Read-only |
| Dependency graph schema `1.1.0` | Supported | No quality/telemetry edges |
| Living Documentation refresh + MCP read tools | Supported | No auto-approve |
| Test Intelligence F10.1–F10.7 + passive MCP | Supported | Non-executing |
| Controlled target execution | Disabled | Public alpha default |
| SARIF passive import | Supported | CLI `intelligence import` |
| SAP CAP CSN passive import | Supported | Artifact-based; no `cds` |
| OData V4 metadata multi-artifact import | Supported | V4.0 authentic eval; V4.01 synthetic |
| Cross-provider correlation | Supported | Proposals unverified |
| Incremental intelligence refresh | Supported | Selective reuse + A21 freshness fix |
| MCP tool inventory | **19** | Unchanged |
| `includeIntelligence` | Opt-in | Default off |
| Compact context representation | Opt-in | Unchanged defaults |
| Deep CAP handler analysis | Not implemented | Deferred |
| Live `$metadata` / remote connectors | Not supported | Fail-closed |
| L2/L3 agent productivity experiments | Deferred | Not part of RC claims |
