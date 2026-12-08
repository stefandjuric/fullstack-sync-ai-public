# F14 — SARIF 2.1.0 Passive Importer Reference Slice

- **Status:** Implementation-ready specification
- **Target iteration:** F14.2
- **Mode:** Artifact importer only (no scanner execution)
- **Format:** OASIS SARIF 2.1.0 JSON

## 1. Objective

Provide a bounded passive importer that normalizes SARIF reports into fssync observations + evidence + correlations, suitable as the common ingress for Semgrep, CodeQL, ESLint-SARIF, and similar producers.

## 2. In scope

- Local JSON file(s) declared in config or CLI path
- `runs[]`, `tool.driver` identity, `results[]`, locations, fingerprints, suppressions
- URI base resolution against **local** bases only
- Finding normalization + dedupe
- Exact / ambiguous / unresolved entity correlation
- Redacted evidence projections
- Partial and malformed report handling
- Snapshot compatibility checks

## 3. Out of scope

- Executing Semgrep/CodeQL/Sonar
- Remote artifact download
- Interpreting missing results as “clean”
- Adding dependency-graph edges for findings
- Public plugin SDK
- Binary SARIF / non-JSON encodings in F14.2

## 4. Input contract

```text
IntelligenceSarifImportRequest
  projectRoot: path
  artifactPaths: path[]          # must resolve inside allowlist
  sourceSnapshotId: string
  sourceSnapshotContentHash?: string
  uriBaseOverrides?: Record<string, path>  # local directories only
  maxBytesPerFile: number        # hard cap
  maxResults: number             # cardinality cap
```

Reject: symlinks escaping roots, `file://` outside roots, `http(s):`, unbounded size.

## 5. Normalization model (logical)

```text
SarifImportSnapshot
  schemaVersion: "1.0.0"
  providerId: "sarif"
  providerVersion: string
  projectId: string
  sourceSnapshotId: string
  artifactHashes: { path, sha256 }[]
  tools: SarifTool[]
  rules: SarifRule[]
  findings: SarifFinding[]
  suppressions: SarifSuppression[]
  diagnostics: ProviderDiagnostic[]   # parse/partial issues
  completeness: "complete" | "partial" | "failed"
  claimClass: "imported-tool-claim"
```

### Tool / rule identity

- Tool key: `driver.name` + `driver.version` (+ `organization` when present)
- Rule key: tool key + `ruleId` (+ `ruleIndex` fallback only when id missing — mark low confidence)

### Finding fields

| Field | Source |
| --- | --- |
| severity | `level` (error/warning/note/none) retained; map to internal severity without upgrading |
| message | `message.text` / markdown — untrusted |
| locations | `locations[].physicalLocation` |
| logical locations | retained separately; not exact file correlation alone |
| fingerprints | `fingerprints` + `partialFingerprints` |
| suppressions | `suppressions[]` status/kind |
| related locations | stored; each correlated independently |

### Locations / URI bases

1. Resolve `uri` against `uriBaseIds` using only configured local bases.
2. Normalize to project-relative POSIX path when inside root.
3. Regions → 1-based line/column spans (`startLine`/`startColumn`/`endLine`/`endColumn`); if only startLine, end = start; columns default per SARIF rules.
4. If URI cannot be safely resolved → location `unresolved` (keep original URI string redacted if sensitive).

## 6. Finding identity / dedupe

Priority:

1. `partialFingerprints` / `fingerprints` (stable keys sorted)
2. Else `toolKey + ruleId + primaryUri + region + messageHash`
3. Never message text alone

Across runs in one artifact: dedupe within import. Across refreshes: same logical id when artifact+fingerprint match.

## 7. Correlation

For each primary physical location:

| Outcome | When |
| --- | --- |
| `exact` | Unique graph node or symbol span owning the region; or unique file entity when only file-level |
| `inferred` | Single high-confidence owner by enclosing symbol heuristic with recorded reason |
| `ambiguous` | Multiple overlapping symbols/components |
| `unresolved` | Path outside inventory or no symbol metadata |

Do not merge findings into a single entity because rule names match entity names.

## 8. Snapshot compatibility

- Require `projectId` match.
- If `sourceSnapshotContentHash` supplied and mismatches inventory → mark findings `stale` / completeness partial; do not present as current without warning.
- Incompatible schema versions → `INCOMPATIBLE` availability; retain previous valid import.

## 9. Partial / malformed

| Case | Behavior |
| --- | --- |
| Invalid JSON | `failed`; prior snapshot retained |
| Missing `runs` | `failed` or empty with diagnostic |
| One run OK, one run broken | `partial`; import good run; diagnostic for bad |
| Truncated by maxResults | `partial`; omission count |
| Unknown properties | Ignore (forward compatible) |
| Missing results array | Empty findings; **not** a clean bill of health — set `missing-evidence` / note `results-absent` |

## 10. Projections (MCP/CLI later)

Redacted finding view:

- ids, tool, ruleId, severity, file, span, correlation outcome, suppression flag
- message truncated + redacted
- `untrustedSourceData: true`
- no full source embeds

## 11. Persistence

`.fssync/intelligence/providers/sarif/current.json` (+ optional correlations file). Atomic publish. Cache key: provider version + config hash + artifact sha256s + schema version + snapshot hash.

## 12. Acceptance tests (must fail if removed)

1. Valid SARIF → findings with tool/rule/location
2. Fingerprint dedupe collapses duplicates
3. Path traversal URI rejected
4. Remote URI base rejected
5. Oversized file rejected
6. Malformed run → partial or failed with prior retained (unit-level)
7. Ambiguous overlapping symbols → `ambiguous`
8. Absent results ≠ “no problems” diagnostic
9. Suppression metadata preserved
10. `tests/no-execute` still passes (no child_process on import)

## 13. Ownership

- Implementation: F14.2 intelligence module
- Evidence types: reuse `@fssync/docs` `EvidenceReference`
- Graph: read-only correlation; no edge writes for findings
