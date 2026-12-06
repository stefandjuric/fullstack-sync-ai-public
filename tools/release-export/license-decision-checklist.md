# License Decision Checklist (F11.2 / F13.2b)

**Status:** Decision A APPROVED — Apache License 2.0 selected (2026-12-06).  
Publication and ownership confirmation remain separate owner decisions.

This checklist does **not** claim legal clearance.

## 1. Project ownership

- [ ] Confirm sole or joint ownership of FullStack Sync AI original source.
- [ ] Confirm employer/client assignment (if any) permits open-source release.
- [ ] Confirm no confidential-contract restrictions on redistribution.

## 2. Third-party source

- [ ] Inventory copied or adapted third-party source (beyond normal dependencies).
- [ ] Confirm each third-party snippet’s license compatibility with Apache-2.0.
- [ ] Confirm no proprietary customer code remains in the public export set.

## 3. Dependency licenses (local manifests only; no network downloads)

Known from package manifests / lockfile sampling (not legal clearance):

| Dependency | Role | Manifest license field (local) |
| --- | --- | --- |
| `zod` | runtime | MIT |
| `typescript` | runtime | Apache-2.0 |
| `ts-morph` | runtime | MIT |
| `@modelcontextprotocol/server` | runtime | Apache-2.0 |
| Roslyn / EF / FluentValidation | optional analyzer build | source-build; binary redistribution not authorized |

- [ ] Review direct runtime npm dependency licenses against Apache-2.0.
- [x] Bounded NOTICE / THIRD_PARTY_NOTICES.md drafted from local manifests (F13.2b).
- [ ] Review Microsoft.CodeAnalysis / EF Core / FluentValidation NuGet license obligations if Roslyn binaries are redistributed.

## 4. Redistributed binaries

- [x] F11.5 decision (technical): npm preview tarball is **source/compiled JS only**; Roslyn ships as **source-build prerequisite**, not a bundled unreviewed DLL.
- [ ] Owner confirm source-only vs prebuilt Roslyn distribution for public alpha.
- [ ] If prebuilt: confirm redistribution rights and required notices.
- [ ] Confirm no accidental inclusion of private evaluation binaries.

## 5. Required notices

- [x] LICENSE — official Apache License 2.0 text applied (Decision A).
- [x] NOTICE + THIRD_PARTY_NOTICES.md drafted without inventing a copyright holder name.
- [x] Root and workspace `package.json` `license` fields set to `Apache-2.0` (private:true retained).
- [x] Preview packaging stamps `Apache-2.0` and ships LICENSE/NOTICE (F13.2b).

## 6. Fixture provenance

- [ ] Confirm `fixtures/valid-project` and other allowlisted fixtures are synthetic.
- [ ] Confirm examples under `examples/` contain no private API contracts or customer identifiers.
- [x] Exclude private-evaluation-derived path-named examples and `packages/eval` from the public export set (policy).

## 7. Contributor licensing

- [ ] Decide CLA vs DCO vs inbound=outbound under Apache-2.0.
- [ ] Document contribution license terms before accepting external PRs on a public repo.

## Decision record

| Field | Value |
| --- | --- |
| Decision A | APPROVED — Apache-2.0 |
| License file | Present (`LICENSE`) |
| NOTICE | Present (`NOTICE`, `THIRD_PARTY_NOTICES.md`) |
| Preview package metadata | `Apache-2.0` + `private: true` |
| Publication eligibility | `NOT_READY_FOR_PUBLICATION` |
| Decided by | Owner (Decision A) |
| Date | 2026-12-06 |
| Blockers remaining | Decisions B–J; heuristic acknowledgement; residual private-reference acceptance; publication authorization |
