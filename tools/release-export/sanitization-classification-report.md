# F11.5 Sanitization Classification Report

Safe diagnostics only — **no secret values**.

Updated: 2026-12-06. Baseline vs historical F11.2: absolute paths 261→10; private markers 83→64; heuristic tokens 54→54 (reclassified, not suppressed).

## Absolute-path findings

| Classification | Evidence group | Remediation |
| --- | --- | --- |
| Generated artifact | `tools/csharp-analyzer/**/{bin,obj}/**` (historical 247+ hits) | Excluded via `**/bin/**`, `**/obj/**` policy patterns |
| Private developer workstation path | personal `/home/<user>/...` in eval tests/docs | Replaced with repo-relative `import.meta.url` or synthetic `/home/alice/...` |
| Legitimate synthetic test input | `/home/alice/...`, `/home/developer/...`, `C:/Users/secret/...` in redaction/path-safety tests | Preserved |
| Portable documentation example | F11.1/F11.4 identity tables | Rewritten to `<repo-root>` / descriptive text |
| False positive | none asserted | — |

Remaining ABSOLUTE_DEVELOPER_PATH count after remediation: **10**, all synthetic test inputs (publication still blocked until F12 messaging review confirms).

## Private-project markers

| Classification | Examples | Remediation |
| --- | --- | --- |
| Marker definition / detector | `policy.v1.json`, `sensitive.ts`, `classify.ts`, release-export tests | Keep (required for fail-closed export) |
| Internal evaluation narrative | F11.1/F11.4 docs describing private evaluation | Partially reworded; residual mentions remain REVIEW_REQUIRED (F12) |
| Public README / MCP docs | Synprivx named in README/mcp-integration | Reworded to generic “private evaluation” / “OpenAPI contract” |
| Private skill / eval package | `docs/skills/synprivx-*`, `packages/eval/**` | Excluded from public export |
| Harmless generic terminology | none claimed without review | — |

Private application source/contracts/schemas: **not included** in candidate (path markers + allowlist). Remaining content mentions are documentation/test detector strings — F12 rewrite still required for publication.

## Heuristic token findings (54)

All current hits are in `*.test.ts` files exercising redaction / bearer / PEM / credential-assignment detectors.

| Classification | Status |
| --- | --- |
| Synthetic test value | Explicitly classified for all 54 current hits |
| Confirmed sensitive value | **Zero** in public candidate |
| Unknown / review required | **Zero** unresolved for publication eligibility beyond “heuristics ≠ proof” caveat |
| Broad scanner exceptions | **None** added |

A passing heuristic scan is **not** proof that no secrets exist.

## Policy changes (justified)

- Exclude `packages/eval` from public source allowlist (optional harness; private markers)
- Exclude `**/bin/**`, `**/obj/**`, NuGet absolute-list artifacts
- Allowlist F11.3–F11.5 public docs + `scripts/pack-preview.mjs` + distribution ADR
- Fix csharp-analyzer `.csproj` allowlist path
