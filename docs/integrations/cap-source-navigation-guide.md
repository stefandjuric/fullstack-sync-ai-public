# CAP source navigation — practical user guide (F15.3.1)

Publication eligibility remains **`NOT_READY_FOR_PUBLICATION`**. This guide describes the supported passive workflow.

## What you get

For supported CDS declarations, FullStack Sync AI can attach project-relative file paths, name-token starts, verified declaration spans, freshness labels, and (when needed) ambiguous candidates to imported CSN intelligence. Context / MCP surfaces these fields on selected CSN items when `includeIntelligence` is enabled.

## Supported workflow (recommended)

### A. Passive enriched CSN (best precision)

1. Produce a CSN JSON artifact **yourself** with location metadata, for example using CAP tooling in an isolated workspace:
   - `@sap/cds-compiler` `withLocations: 'withEndPosition'`, or
   - the evaluation-only helper `packages/eval/scripts/f15-3-enrich-csn-locations.mjs` (never wired into production analysis).
2. Place the artifact inside the project (for example `model/csn.json`).
3. Import: `pnpm fssync -- intelligence import --provider sap-csn --artifact model/csn.json --project .`
4. Request context with `includeIntelligence: true` (CLI explain / MCP `get_task_context`).

FullStack Sync AI **does not** run the CAP compiler during ordinary import or context assembly.

### B. Ordinary CSN without `$location` (bounded index fallback)

1. Import a standard `cds compile --to json` artifact (no locations).
2. Keep project `.cds` sources available under the authorized project root.
3. Import as above. The importer builds a **bounded read-only CDS declaration index** and resolves unique fully-qualified declarations conservatively.

If multiple plausible source hits remain, the result is **`ambiguous`** with bounded `candidates[]` — never a silent first match.

### Unsupported / conservative outcomes

- Arbitrary CDS grammar, aspect/inheritance propagation, handlers, CQL/CQN (see F15.4).
- External library definitions without project-local source.
- Fabricated coordinates when no reliable candidate exists → `unresolved`.

## Reading location fields

| Field | Meaning |
| --- | --- |
| `file` / `resolvedPath` | Project-relative `.cds` path |
| `startLine` / `startColumn` | Name-token start (1-based) |
| `endLine` / `endColumn` | Span end (name-token or declaration body) |
| `spanCompleteness` | `start-only` \| `name-token` \| `declaration-verified` |
| `nameTokenEndLine` / `nameTokenEndColumn` | Preserved compiler name-token end when span upgraded |
| `origin` | `compiler-declared` \| `source-verified` \| `inferred` \| `ambiguous` \| `unresolved` |
| `freshness` | Source-location freshness (`current` / `stale` / …), distinct from model freshness |
| `candidates` | Bounded alternates when `origin=ambiguous` |

A name-token range is **never** labeled `declaration-verified`.

## MCP

Inventory remains **19** tools. No new tools. Use existing `get_task_context` with `includeIntelligence: true`.
