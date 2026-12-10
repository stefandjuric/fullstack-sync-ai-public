# F14.5.x — Passive OData metadata importer (follow-up specification)

- **Status:** **Implemented** as F14.5.1 library slice — see `docs/iterations/f14-5-1-odata-metadata-importer-report.md`
- **Depends on:** F14.5 provider discovery/lifecycle, F14.3 CSN, F14.4 correlation hooks
- **Owner package (planned):** `@fssync/intelligence`
- **Placement decision:** Implement as **F14.5.1** (dedicated slice) **before** F14.6 incremental intelligence orchestration

## Why before F14.6

F14.6 focuses on broader incremental analysis orchestration. OData import is a bounded artifact importer that feeds existing CSN correlation hooks (`odataEntitySetKeys`) and should land as a discrete provider slice with its own fixtures, XXE-safe XML parsing requirements, and acceptance matrix — not as part of incremental engine work.

## Goal

Passively import **local** compiler-produced or exported OData `$metadata` / EDMX artifacts discovered by F14.5.

## In scope

1. Read local metadata XML under project-root containment
2. Normalize entity types, entity sets, and operations with qualified identities
3. Preserve provenance as `imported-tool-claim` evidence
4. Reuse CSN `odataEntitySetKeys` and `openApiOperationHints` during correlation
5. Distinguish declared metadata from runtime behavior
6. Persist under `.fssync/intelligence/providers/sap-odata/`

## Out of scope

- Live `$metadata` HTTP fetch
- Invoking `cds`, `cds build`, `cds serve`
- Claiming deployed endpoint existence
- Fiori importer
- MCP tools / CLI refresh wiring (unless separately authorized)
- Dependency graph edge insertion

## XML parser and security requirements (future)

- Prefer a dependency with explicit XXE / DTD / external-entity denial
- Enforce max bytes, max element depth, max entity/operation counts
- Reject remote SYSTEM identifiers and external subsets
- Do not evaluate embedded expressions or XInclude by default
- Redact absolute paths and sensitive annotations in projections
- Do not introduce an XML parser solely for F14.5 discovery (discovery remains string-hint based)

## Acceptance sketch

- Discovery candidates from F14.5 can be selected explicitly for import
- Unvalidated discovery never auto-imports
- Corrupt/oversized/unsafe XML fails closed
- Correlation with CSN remains exact/inferred/ambiguous/unresolved — no false exact on adversarial fixtures
- No network in default import path

## Non-claims

Imported metadata does **not** prove runtime OData availability, authorization enforcement, or CAP service deployment.
