# F14.8 — Release readiness assessment

- **Date:** 2026-12-10
- **Classification:** `RELEASE_PREPARATION_BLOCKED`
- **Assessment only** — no npm publish, no `main` merge, no release tag.

## Inputs reviewed

Authentic corpus correctness, MCP usability, preview package completeness (post-F14.7 intelligence mapping), runtime dependency availability (`fast-xml-parser`), security/provenance markers, licensing (Apache-2.0), documentation, known limitations, outstanding defects, missing CLI intelligence integration.

## Why blocked

1. Public alpha messaging still treats intelligence import/refresh as **library-first**; no turnkey CLI for provider import.
2. Publication eligibility remains `NOT_READY_FOR_PUBLICATION` for preview packaging process gates beyond this iteration.
3. Singular OData snapshot limitation is a meaningful multi-service UX gap for CAP apps.
4. Final F14.8 package version decision is explicitly out of scope.

## What is ready

- Authentic L0/L1 correctness on pinned public CAP artifacts.
- MCP `includeIntelligence` opt-in with 19-tool inventory.
- Measured F14.7 post-fix regression closure.
- Budget compliance repair for tight `characterBudget` values.

## Next

Owner-authorized release preparation iteration after F15 scoping decisions — not started here.
