# Open Source Release Roadmap

- **Updated:** 2026-12-06 (F13.2b)
- **Branch / HEAD baseline:** `feature/context-budget-optimization` @ `7f4bc1e` (+ preserved uncommitted F1–F13.2b tree)
- **Remote visibility:** PRIVATE (must remain private until F13 authorization)
- **Public alpha label (proposed):** `v0.1.0-alpha`
- **Public readiness:** **NOT READY**

## Product positioning (accepted)

Open-source, local-first application intelligence platform for AI coding agents.

Primary stack: React, TypeScript, ASP.NET Core, C#, OpenAPI.

Initial release scope:

- Static application intelligence
- API intelligence
- Unified Dependency Graph
- Context Intelligence
- Living Documentation
- Test Intelligence
- Reviewable test proposals
- Passive MCP integration

Controlled target execution: **disabled** for public alpha.  
Planning/generation: experimental after F11.4 trustworthiness remediations — do not advertise as fully reliable.

## Release sequence

| Iteration | Title | Status |
| --- | --- | --- |
| F11.1 | Open Source Release Readiness Audit | **COMPLETE** (accepted) |
| F11.2 | Sanitized Release Export | **COMPLETE** (staging export; not publication-ready) |
| F11.3 | Unified CLI and Artifact Lifecycle | **COMPLETE** (CLI status/refresh; public release still NOT READY) |
| F11.4 | Critical Intelligence Remediation | **COMPLETE** (intelligence trustworthiness; public release still NOT READY) |
| F11.5 | Packaging and MCP Distribution | **COMPLETE** (local installable candidate; license + clean-env still block publication) |
| F11.6 | Clean Environment Verification | **COMPLETE** (independent npm install + CLI/MCP/Roslyn/source-build verified; public release still NOT READY) |
| F12 | Documentation and Developer Experience | **COMPLETE** (public docs/DX; publication still NOT READY) |
| F13.1 | Final Technical Release Gate | **COMPLETE** (V26 hardened; owner package prepared; publication still NOT READY) |
| F13.2 | Owner Approval and Release Candidate | **COMPLETE** (internal RC regenerated; then superseded by F13.2b) |
| F13.2b | Final License Application and Owner Gate | **COMPLETE** (Apache-2.0 applied; Decision A APPROVED; B–J PENDING; publication still NOT READY) |
| F13.3 | Independent Developer Pilot | Not started (runbook updated to F13.2b checksum; no contact) |
| F13.4 | Public Alpha Launch | Not started |

## Future: v0.2.0-alpha — Runtime Application Intelligence

Approved roadmap direction only (not authorized for implementation now):

- Local OTLP trace import
- Runtime evidence normalization
- Privacy-preserving redaction
- Static/runtime identity correlation
- Exception intelligence
- Performance intelligence
- Runtime-aware MCP context

No OpenTelemetry work in F11.x.

## F11.3 outcomes (summary)

- User-facing `fssync status` / `fssync refresh` over existing `@fssync/docs` + `@fssync/test-intelligence` engines
- Default artifacts under `.fssync/documentation/` and `.fssync/test-intelligence/`
- MCP recovery guidance points to `fssync refresh`
- Controlled execution remains DISABLED_FOR_PUBLIC_ALPHA
- Vision doc: `docs/roadmap/application-intelligence-vision.md`
- Lifecycle ADR: `docs/architecture/application-intelligence-artifact-lifecycle.md`

## F11.4 outcomes (summary)

- Publish-endpoint impact: HTTP assertion route evidence → operation/endpoint associations (synthetic recall 0/1 → 1/1; 0 fabricated paths)
- Source-backed rules without graph membership: explicit limitation; no invented nodes
- Generation: evidence-backed handoff outcomes; missing outcomes still block deterministic mode
- Gap noise: technical-relevance rules no longer expanded as product gaps
- Growth strategy doc: `docs/roadmap/open-source-growth-strategy.md`
- Evidence: `docs/iterations/f11-4-critical-intelligence-remediation.md`

## F11.5 outcomes (summary)

- Corrected `pack:preview` runtime closure: docs + test-intelligence + test-execution/passive
- Preview metadata `UNLICENSED` + `private: true` (MIT stamp removed)
- Refreshed sanitized export: 608 files; verify ok; still NOT_READY_FOR_PUBLICATION
- Isolated extract smoke: CLI 8 commands + MCP 19 tools; npm offline install BLOCKED_DEPENDENCY
- ADR: `docs/architecture/public-distribution-adr.md`
- Evidence: `docs/iterations/f11-5-distribution-packaging-and-sanitization.md`

## F11.6 outcomes (summary)

- Independent npm install of local tarball verified (host disposable + Docker `node:22-alpine`); F11.5 offline BLOCKED_DEPENDENCY superseded for installation verification only
- Installed CLI (8 commands) + MCP stdio (19 tools) verified without development monorepo
- Roslyn path verified via disposable analyzer build + `FSSYNC_CSHARP_ANALYZER`; missing prerequisite fails closed
- Sanitized source candidate `pnpm install --frozen-lockfile` + `pnpm build` verified in isolation
- Residual public ADR/pilot/MCP private-name rewords + export allowlist exclusions; license still unapproved
- Evidence: `docs/iterations/f11-6-clean-environment-verification.md`

## F12 outcomes (summary)

- Public README, quickstart, CLI/MCP references, use cases, onboarding, demonstration fixture, capability matrix, troubleshooting
- CONTRIBUTING.md, SECURITY.md, GitHub issue templates, unpublished launch drafts, F13 pilot runbook, owner release checklist
- Historical F11 iteration narratives removed from public export allowlist; V26 absolute `--output` documented as soft safety limitation
- Evidence: `docs/iterations/f12-public-documentation-evaluation.md`, `docs/iterations/f12-frozen-verification-manifest.json`

## F13.1 outcomes (summary)

- V26 scan `--output` containment hardened (absolute/traversal/symlink escapes rejected)
- npm name `fullstack-sync-ai` availability checked (registry 404 / unpublished)
- Owner decision package prepared for F13.2
- Evidence: `docs/iterations/f13-1-technical-release-gate-evaluation.md`

## F13.2 outcomes (summary)

- Reconciled F13.1 T01–T18 against reconstructed G01–G30 (literal G list truncated in F13.1 prompt)
- Regenerated sanitized source export + preview tarball after V26 (new SHA; prior `90eeea7b…` superseded)
- Targeted disposable install verified CLI (8) + MCP (19) + packaged V26 containment
- Owner decision form A–J prepared; all PENDING
- Evidence: `docs/iterations/f13-2-owner-approval-and-release-candidate.md`

## F13.3 prerequisites

1. Owner decisions required for pilot scope (see `f13-2-owner-decision-form.md`, especially F/G/H/I; A–E as owner requires)
2. Distribute only SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
3. Explicit authorization to contact independent developers
4. Keep controlled execution DISABLED_FOR_PUBLIC_ALPHA
5. No public launch until F13.4 authorization (decision J)
