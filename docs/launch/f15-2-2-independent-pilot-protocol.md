# Independent pilot protocol (F15.2.2)

**Status:** Protocol prepared. Pilot **NOT COMPLETED** — no independent participant evidence in this iteration.

## Goals

Validate that a developer outside the core authoring loop can install the release candidate, onboard, run CLI intelligence workflows, configure MCP, and complete a few representative tasks without private monorepo knowledge.

## Participant requirements

- Separate machine or disposable environment
- Node.js ≥ 22
- Optional .NET 8 only if exercising Roslyn source-build paths
- No write access to private evaluation corpora required (public fixtures + provided sample artifacts suffice)

## Steps

1. Receive the RC tarball + SHA-256 (from maintainer `.local` staging; not from npm until published).
2. Verify checksum; `npm install ./fullstack-sync-ai-0.1.0-preview.1.tgz --ignore-scripts` (or owner-approved versioned artifact).
3. Confirm `fssync --help`, `fssync --version`, `fssync-mcp --help`.
4. `fssync init` + `fssync doctor` on a sample project.
5. Follow [intelligence CLI quickstart](../integrations/intelligence-cli-quickstart.md) for discover → import SARIF/CSN/OData → correlate → status.
6. Configure Cursor MCP per [cursor-intelligence-validation.md](../integrations/cursor-intelligence-validation.md).
7. Complete three tasks: React/.NET contract context; SAP entity lookup with `includeIntelligence`; multi-service OData lookup.
8. Record blockers, confusing docs, and time-to-first-success.

## Success criteria (for a future completed pilot)

- Install succeeds from tarball alone
- Nineteen MCP tools visible
- Intelligence evidence only appears when `includeIntelligence` is true
- No expectation of live `cds` / `$metadata` / target test execution

## Non-claims

This document does not claim a pilot was run. Final publication should keep the pilot as an explicit gate until participant evidence exists.
