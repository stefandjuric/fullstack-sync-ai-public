# F15-R2 — External MCP Foundation & Official SAP Documentation Intelligence

- **Date:** 2026-12-11
- **Feature branch:** `feature/f15-r2-external-mcp-foundation`
- **Starting public develop HEAD:** `0bba1e1f996ad330d439e7109afba6a78d67dc72`
- **Feature tip (pre-final-docs):** `0b7ef4348b5077938cf71a22649dede6e5644a2e`
- **Non-squash develop merge:** `d3a5b9ee0c8c154b1049b4351c324019a9c63477`
- **Verified public develop tip:** recorded after final docs push (see commit list below)
- **Canonical remote:** `stefandjuric/fullstack-sync-ai-public` (`public`)
- **Release tag integrity:** `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged)

## Verdict

`F15_R2_EXTERNAL_MCP_FOUNDATION_PARTIAL`

Offline execution under Docker `--network=none` **succeeded with containment**, but **zero outbound connection attempts were not packet-captured**. Upstream `CDS_MCP_OFFLINE` is not a strict zero-network guarantee. Therefore the overall iteration remains **PARTIAL** despite foundation/authentic/security/E2E PASS.

Publication eligibility: **`NOT_READY_FOR_PUBLICATION`**

## Independent status

| Area | Status |
| --- | --- |
| CORE_REGRESSION | PASS (1018 passed / 0 failed / 10 skipped) |
| EXTERNAL_MCP_FOUNDATION | PASS |
| AUTHENTIC_SAP_MCP_RETRIEVAL | PASS (10/10; CLI 30 projections) |
| OFFLINE_EXECUTION | PARTIAL (Docker containment VERIFIED; zero-attempt NOT observed) |
| SECURITY_CONTAINMENT | PASS (24 verified scenarios; prompt-injection immunity NOT_CLAIMED) |
| SNAPSHOT_ACQUISITION | PASS |
| EVIDENCE_NORMALIZATION | PASS (EvidenceReference bridge + dedupe) |
| UNIFIED_CONTEXT_INTEGRATION | PASS (E2E sapDocs in get_task_context) |
| REAL_MCP_PROTOCOL | PASS (inventory 19; stdio workflow) |
| INSTALLED_PREVIEW | PASS (sha256 `0b184cb…`; no SAP/ONNX in tarball) |
| PUBLIC_SOURCE_PUBLICATION | PASS (feature + develop pushed; no npm/main/tag) |

## Reproduction

```bash
# Provision (network allowed)
node tools/providers/sap-cap-mcp/provision.mjs

# Docker contained offline docs search
node tools/providers/sap-cap-mcp/verify-offline-docker.mjs

# SNAPSHOT acquisition
pnpm fssync -- intelligence acquire-sap-docs \
  --authorize-snapshot \
  --sap-mcp-dir .local/providers/sap-cap-mcp \
  --project <app> --format json

# E2E / eval / perf
node tools/research/external-mcp/scripts/f15-r2-e2e-mcp-workflow.mjs
node tools/research/external-mcp/scripts/f15-r2-context-eval.mjs
node tools/research/external-mcp/scripts/f15-r2-performance.mjs
```

## Evidence files

- `docs/iterations/f15-r2-acceptance-reconciliation.json`
- `docs/iterations/f15-r2-onnx-blocker-diagnosis.json`
- `docs/iterations/f15-r2-authentic-sap-mcp-gate.json`
- `docs/iterations/f15-r2-offline-docker-results.json`
- `docs/iterations/f15-r2-security-results.json`
- `docs/iterations/f15-r2-context-evaluation-results.json`
- `docs/iterations/f15-r2-performance-results.json`
- `docs/iterations/f15-r2-real-mcp-protocol-results.json`
- `docs/iterations/f15-r2-regression-results.json`
- `docs/integrations/external-mcp-foundation.md`

## Performance (host, ms)

| Metric | p50 | p95 | n |
| --- | --- | --- | --- |
| Cold startup+search | ~1602 | ~1756 | 3 |
| Warm search | ~1831 | ~1994 | 10 |
| Multi-query MCP session | ~2221 | ~2221 | 1 |
| Passive snapshot parse | ~0.48 | ~0.60 | 20 |

## Licensing

- `@cap-js/mcp-server` Apache-2.0 (package).
- Capire documentation corpus and embedding/model artifacts have separate redistribution constraints — **not** shipped in fssync preview tarball; provision locally; do not commit acquired private snapshots or model weights.

## Commit SHAs

| Commit | Message |
| --- | --- |
| `663fa57c7e88828819383166f48c610baa9a1136` | feat(intelligence): add bounded external MCP provider foundation |
| `6587843d188a78611e85567bce2252a078f6985e` | feat(integration): support isolated SAP MCP provisioning |
| `6be588806767b90301adc5de76552aa8969d7752` | feat(context): integrate external documentation within context budgets |
| `d216d67db65706c6c42fc25f7b91816c69e6196e` | feat(cli): expose authorized SAP documentation acquisition |
| `8f7ec6fa6d730a5c1f2f27a0862a4f11e6c6a76a` | test(security): verify external provider boundaries |
| `17e6bc9e05caa35f74855cd5eb9be168007ee5fb` | test(mcp): verify authentic passive SAP documentation workflow |
| `aaa40bc204043cd8253457fb8dbe93a88157c3ee` | docs(intelligence): record F15-R2 results and limitations |
| `0b7ef4348b5077938cf71a22649dede6e5644a2e` | docs(intelligence): record verified F15-R2 public develop HEAD |
| `d3a5b9ee0c8c154b1049b4351c324019a9c63477` | merge: integrate F15-R2 external MCP foundation |

## Remaining limitations / recommended F15.3 prep

1. Packet-level offline observation (or accepted containment-only policy).
2. LIVE_OPT_IN remains unimplemented by design.
3. Deep CAP semantic tracks (handlers, CQL, drafts, auth correlation) — SAP enterprise roadmap.
4. No npm release until deep SAP CAP Enterprise Intelligence evaluation completes.
