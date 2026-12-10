# F15.2 — Release readiness update

## Status

**RELEASE_PREPARATION_BLOCKED** (unchanged overall)

F15.2 clears the intelligence usability CLI blocker from F14.8/F15.1. It does **not** authorize npm publication, release tags, or Cursor IDE validation claims.

## Cleared by F15.2

- Need for custom TypeScript scripts to import/refresh SARIF, CSN, and multi-artifact OData
- Missing CLI dry-run / status / correlate surfaces over existing library APIs

## Remaining blockers (non-exhaustive)

- Owner npm login / publication gates
- Independent pilot still deferred
- Cursor IDE client workflow not executed this iteration
- Controlled execution remains PARTIAL / disabled for public alpha
- Export / pack-preview eligibility remains `NOT_READY_FOR_PUBLICATION`

## Compatibility invariants preserved

- MCP inventory: 19
- Graph schema: 1.1.0
- BM25 index: 1.1.0
- `includeIntelligence` default: off
- No production `cds` / live `$metadata`
- F15.1 OData inventory schema 1.1.0 / snapshot 1.0.0
