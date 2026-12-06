# Owner release decision checklist

**Product:** FullStack Sync AI `v0.1.0-alpha` (target label)  
**Current package:** `0.1.0-preview.1` — `private: true`, `Apache-2.0`  
**Current package SHA-256:** `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`  
**Public readiness:** `NOT_READY_FOR_PUBLICATION` until remaining gates clear  
**This checklist is not legal clearance.**  
**Executable owner form:** [iterations/f13-2b-owner-decision-form.md](iterations/f13-2b-owner-decision-form.md) (A APPROVED; B–J PENDING).

Related: [../tools/release-export/license-decision-checklist.md](../tools/release-export/license-decision-checklist.md), [roadmap/open-source-release-blockers.json](roadmap/open-source-release-blockers.json).

## License

- [x] Select public license — **Apache-2.0** (Decision A APPROVED)
- [x] Authorize adding a `LICENSE` / `NOTICE` file
- [x] Align package.json `license` fields (`Apache-2.0`; `private: true` retained)
- [ ] Decide contributor inbound license terms (CLA / DCO / inbound=outbound) — no CLA invented here

## Ownership and provenance

- [ ] Confirm source ownership / assignment permits open-source release
- [ ] Confirm allowlisted fixtures and examples contain no private customer code
- [ ] Confirm third-party snippet license compatibility

## Heuristic finding acknowledgement

- [ ] Acknowledge export secret heuristics do **not** prove absence of secrets
- [ ] Review synthetic token-like patterns classified in release-export reports
- [ ] Accept residual risk or request additional manual review

## Residual private-reference review

- [ ] Confirm public export set excludes configured `privateProjectMarkers` from `tools/release-export/policy.v1.json` and unnecessary absolute developer paths
- [ ] Confirm historical evaluation reports remain private-repo evidence unless intentionally sanitized/exported

## Package-name availability

- [x] F13.1/F13.2: `npm view fullstack-sync-ai` → HTTP 404 (unpublished as of 2026-12-06T01:03:04Z)
- [ ] Do not treat availability as reservation or publication rights
- [ ] Re-check immediately before any authorized publish

## Export and package approval

- [ ] Approve sanitized source export candidate (`contentManifestSha256` `cd6fa029cc8eabe64c780fc267a86cc5cd4061e4b818081cb8c4246c34bbf54e`)
- [ ] Approve npm package contents / checksum (`029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`)
- [ ] Confirm Roslyn distribution policy (source-build vs prebuilt DLL + notices)

## Supported environment claims

- [ ] Accept Linux x86_64 verification evidence for clean install
- [ ] Accept PARTIAL clean-environment classification (Docker install vs host Roslyn)
- [ ] Refuse Windows/macOS “verified” claims without evidence

## Experimental capability messaging

- [ ] Confirm planning/generation advertised as EXPERIMENTAL
- [ ] Confirm controlled execution remains DISABLED_FOR_PUBLIC_ALPHA
- [ ] Confirm no proven universal token-savings marketing

## V26 path policy

- [x] F13.1 hardened scan report output containment under `--project` (absolute/traversal/symlink escapes rejected)
- [ ] Owner acknowledges hardened behavior (external absolute report paths are no longer accepted)

## Publication authorization

- [ ] Authorize repository visibility change (currently PRIVATE)
- [ ] Authorize npm publish / GitHub release / external outreach
- [ ] Confirm launch drafts may be posted (today: unpublished under `docs/launch/`)

## Decision record

| Field | Value |
| --- | --- |
| Decision A | APPROVED — Apache-2.0 |
| License | Apache-2.0 applied; publication not authorized |
| Publication | _not authorized_ |
| Date | 2026-12-06 |
| Decided by | Owner (A only); B–J pending |
