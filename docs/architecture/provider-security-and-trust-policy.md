# Provider Security and Trust Policy

- **Status:** Accepted for F14.1; binding for F14.2+ provider work
- **Date:** 2026-12-08
- **Related:** `SECURITY.md`, test-execution authorization policy, open-source release export policy, `tests/no-execute.test.ts`

## Trust posture

Treat as **untrusted data**:

- Imported artifacts (SARIF, CSN, coverage, SBOM, OTel JSON, etc.)
- Source text and scanner messages
- Telemetry attributes
- Rule help URIs and embedded markdown

Untrusted data may be summarized in projections but must never be interpreted as instructions to the agent, shell, or analyzer.

## Mandatory controls

### Input validation

- Parse with explicit schema allowlists (JSON preferred).
- Reject unknown top-level protocol versions unless a compatibility map exists.
- Enforce max bytes, max depth, max array cardinality, max string length per field class.
- Fail closed on validation errors; do not “best effort” into persistence when structural integrity is broken.

### Path containment

- Resolve paths relative to project root or explicit artifact root.
- Reject absolute paths outside roots (align with V26 output containment hardening).
- Do not follow symlinks out of allowed roots (existing frontend analyzer rule).
- Normalize `..` / URL-encoded traversal sequences before use.

### Network and URI

- **No remote URI resolution by default** (OpenAPI `$ref` precedent).
- SARIF `uriBaseIds` resolve only against local bases supplied by the user/config.
- Do not fetch tool help URLs, schema URLs, or CDS registries.

### XML

- If XML inputs appear later (JUnit, Cobertura, TRX already partially handled): disable DTD/XXE/external entities; prefer existing bounded parsers.
- F14.2 SARIF/CSN slices are JSON-only.

### Secret redaction

- Reuse `@fssync/core` / `@fssync/context` redaction before attaching excerpts.
- Never print raw secret values in diagnostics, export heuristics, or eval reports.
- Stripe-shaped and similar detectors must not be weakened for convenience.

### Telemetry attribute allowlists

- Persist only allowlisted OpenTelemetry resource/attribute keys when OTel import lands.
- Default-deny unknown attributes; record omission counts.

### Prompt-injection-resistant projections

- Mark source/tool text `untrustedSourceData`.
- Prefer ids, hashes, and structured fields over free-form narrative in MCP envelopes.
- Do not execute or evaluate expressions found in messages/annotations.

### Credentials

- Never read `.env`, credential files, or cloud tokens as provider inputs.
- Do not pass secrets as `configPath`.
- Future connectors require explicit credential handles and separate ADRs.

### Process execution

- Default deny child processes.
- Do not execute target applications, package lifecycle scripts (`postinstall`), project config modules, tests, `cds serve`, `cds build`, Semgrep, Sonar scanners, or CodeQL.
- Controlled test execution remains disabled for public alpha and isolated in `@fssync/test-execution`.

### Active scanners

- F14.x: **passive import only**.
- Active scanner execution requires a later ADR + explicit user authorization model (not this iteration).

## Provider distribution (future)

Third-party or bundled provider distribution requires separate:

1. License compatibility review
2. Attribution / NOTICE updates
3. Redistribution rights check
4. Security review of unpack/install path

Do not label catalog entries as license-cleared without that review.

## Verification expectations

- Extend `tests/no-execute.test.ts` when a subsystem touches scanned or imported files.
- Fixtures must include malicious path, oversized, and malformed artifact cases for each importer.
- Release export sensitive-content heuristics remain fail-closed and must not print secret values.
