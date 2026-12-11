# F15.3 — SAP CAP Source Location & Definition Intelligence

- **Status:** Implementation specification
- **Date:** 2026-12-11
- **Depends on:** F14.3 CSN importer, F14.7 context, F14.8 authentic eval, F15-R2 (PARTIAL; LIVE_OPT_IN rejected)
- **ADR:** `docs/architecture/cap-source-location-intelligence-adr.md`

## Objective

Connect imported CSN definitions to original CDS source declarations so agents can navigate entities, elements, services, projections, and operations. Focus: CAP Node.js / TypeScript. Out of scope: complete CDS semantics, handlers, CQL/CQN, F15.4 tracks.

## Approach

Hybrid D (see ADR): passive `$location` extraction + bounded source verification + evaluation-only location-enriched compiler artifacts. No production `cds` execution. No `search_model`.

## Evidence contract

Reuse `EvidenceReference` / qualified identities. Per supported definition record:

- project identity, qualified name, kind, owner
- project-relative file
- start line/column (1-based); end line/column only when known
- source + artifact fingerprints
- origin, freshness, confidence, diagnostics

Never fabricate positions. Start-only ≠ verified complete declaration span.

## Supported categories (navigation only)

Namespaces, entities, types, aspects, services, projections, elements, associations, compositions, actions, functions, operation parameters, relevant annotations — **where authentic evidence justifies**. Unsupported constructs emit explicit diagnostics.

## Freshness

Distinguish artifact currency from source currency. Valid CSN does not prove locations match modified `.cds`. Fingerprint mismatch → not `current`. Previous-valid retention preserved. No automatic recompile. Preserve A21 correlation freshness.

## Security

Read-only; reject path escape/symlink/cross-project/malformed/oversized; redact credentials; treat source as untrusted; no external AI; no production compiler; no automatic providers.

## Context

Surface compact location fields for selected CSN items via existing `includeIntelligence` budgets. No second retrieval engine. No new MCP tools (inventory 19).

## Acceptance gates

A1–A26 as listed in the F15.3 owner brief. Formal coverage expectations for the supported subset are frozen before final evaluation in the iteration report.

## F15.4 boundary

Defer aspects/inheritance depth, handler analysis, CQL/CQN, authorization correlation, and deeper projection semantics to F15.4.
