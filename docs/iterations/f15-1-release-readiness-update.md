# F15.1 — Release readiness update

## Status

**RELEASE_PREPARATION_BLOCKED** (unchanged overall)

F15.1 clears the F14.8 multi-service OData persistence blocker (defect L1). It does **not** authorize an npm release, release tag, or Cursor IDE validation claim.

## Cleared by F15.1

- Singular `sap-odata/current.json` overwrite preventing simultaneous multi-service intelligence
- Lifecycle treating multiple **configured** OData paths as an unresolvable `multiple-candidates` block

## Remaining blockers (non-exhaustive)

- Owner npm login / publication gates
- Independent pilot still deferred
- CLI turnkey intelligence import (F15.2 — spec only)
- Cursor IDE client workflow not executed this iteration
- Controlled execution remains PARTIAL / disabled for public alpha
- Export staging remains `NOT_READY_FOR_PUBLICATION`

## Compatibility invariants preserved

- MCP inventory: 19
- Graph schema: 1.1.0
- BM25 index: 1.1.0
- `includeIntelligence` default: off
- No production `cds` / live `$metadata`
