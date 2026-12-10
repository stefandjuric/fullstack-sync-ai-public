# Installation guide — F15.2.2 release candidate (draft)

## Prerequisites

- Node.js **≥ 22**
- Optional: .NET **8** SDK for Roslyn analyzer source-build paths
- Local OpenAPI JSON for contract scan; local SARIF/CSN/EDMX for intelligence

## Install from local RC tarball (current technical candidate)

```bash
sha256sum -c fullstack-sync-ai-0.1.0-preview.1.tgz.sha256
npm install ./fullstack-sync-ai-0.1.0-preview.1.tgz --ignore-scripts
```

Binaries: `fssync`, `fullstack-sync-ai`, `fssync-mcp`.

Proposed public npm version **`0.2.0-alpha.1`** is **not published** until owner approval.

## First commands

```bash
fssync --help
fssync init --project .
fssync doctor --project .
fssync intelligence discover --project . --format json
```

Intelligence workflows: [intelligence-cli-quickstart.md](../integrations/intelligence-cli-quickstart.md).

MCP: [cursor-intelligence-validation.md](../integrations/cursor-intelligence-validation.md).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `includeIntelligence` empty | Confirm CLI import/correlate completed; pass `includeIntelligence: true` |
| Correlation stale after selective refresh | Run `fssync intelligence correlate` or refresh without skipping correlation (A21 fixed in F15.2.2) |
| Expecting live SAP metadata | Not supported — provide local EDMX/CSN artifacts |
| Target tests executing | Controlled execution is disabled for public alpha |

## Security policy

Imported intelligence is untrusted claim data. Do not supply credential files as config paths. Export/publication still require owner gates (`NOT_READY_FOR_PUBLICATION`).
