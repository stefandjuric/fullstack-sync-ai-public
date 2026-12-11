# External MCP Foundation (F15-R2)

**Reuse specialized intelligence. Own application understanding.**

## Status

| Area | Status |
| --- | --- |
| Production foundation (`@fssync/intelligence` external-mcp) | Implemented |
| Official SAP CAP docs SNAPSHOT acquisition | Verified (provisioned env) |
| LIVE_OPT_IN | Not implemented (rejected) |
| Production fssync MCP inventory | Remains **19** |
| Publication | `NOT_READY_FOR_PUBLICATION` |

## Modes

| Mode | Behavior |
| --- | --- |
| `DISABLED` | Default. No process, network, or sap-cap-docs snapshot reads attributable to an enabled provider path beyond missing diagnostics. |
| `SNAPSHOT` | Explicit CLI authorization (`intelligence acquire-sap-docs --authorize-snapshot`). Persist under `.fssync/intelligence/providers/sap-cap-docs/`. |
| `LIVE_OPT_IN` | Rejected with a clear error. |

Ordinary `get_task_context` / `includeIntelligence` only reads persisted snapshots. It never starts SAP MCP, never runs `npx`, and never provisions.

## Provisioning vs acquisition vs context

1. **Provisioning** — `tools/providers/sap-cap-mcp/provision.mjs` installs pinned `@cap-js/mcp-server@0.1.0` into an isolated directory with `onnxruntime-node` npm override `1.31.1`.
2. **Acquisition** — `fssync intelligence acquire-sap-docs --authorize-snapshot --sap-mcp-dir <dir>`.
3. **Context** — opt-in `includeIntelligence` packs `sapDocs` from the persisted snapshot inside existing budgets.

## SAP MCP blocker remediation

F15-R1 truncated the failure as a GLIBC mismatch. The full sanitized error is:

```text
.../transformers/node_modules/onnxruntime-node/.../libonnxruntime.so.1: version `VERS_1.31.1' not found
(required by .../node_modules/onnxruntime-node/.../onnxruntime_binding.node)
```

Root cause: nested `onnxruntime-node@1.30.0` (`@huggingface/transformers`) vs top-level `1.31.1` (`@cap-js/mcp-server`). Remediation: npm `overrides` to a single version in the **isolated provision directory** (not a monorepo dependency).

## Security boundaries

- Stdio argv arrays only; isolated env maps; no ambient credential inheritance.
- Allowlist: `search_docs` only. `search_model` denied and never invoked.
- Reject unexpected URI schemes/hosts (Capire HTTPS only for doc sources).
- Reject LIVE_OPT_IN and unsupported server-initiated capabilities.
- Secret sentinels scrubbed before persistence/projection.
- External docs remain `imported-tool-claim`, `technicalReferenceOnly`, `notARequirement`.

## Offline claims

`CDS_MCP_OFFLINE=true` selects local documentation embeddings. Upstream does **not** claim strict zero-network for model loading.

F15-R2 verified:

- Warm host offline docs search against a pre-provisioned cache.
- Docker `run --network=none` with pre-provisioned packages/models: startup + `search_docs` succeeded; missing model cache failed closed; outbound access blocked by containment.

Do **not** claim zero outbound connection attempts without packet capture. See `docs/iterations/f15-r2-offline-docker-results.json`.
