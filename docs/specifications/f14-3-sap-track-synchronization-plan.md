# F14.3 — SAP Track Synchronization Plan (Prepared in R12; updated R12.1)

- **Status:** Plan only — **do not synchronize or implement CSN in R12 / R12.1**
- **Date:** 2026-12-09
- **SAP branch:** `feature/f14-sap-csn` @ `ee5ca43` (unchanged; still behind post-R12 develop)
- **Post-R12 develop tip (historical PARTIAL):** `a4548ae` — retrieval integrated; docs accuracy red without built Roslyn DLL
- **Post-R12.1 verified develop baseline:** `f5a0e892739e47a89a10410e774e3788e7487a87` (docs accuracy green; build Roslyn via `pnpm build:csharp-analyzer`)
- **CSN spec:** `docs/specifications/f14-3-sap-csn-implementation-specification.md`
- **R12.1 note:** Rebase SAP onto the R12.1 develop tip (not `a4548ae`) so Documentation Intelligence accuracy gates and `build:csharp-analyzer` hygiene are present before CSN work.

## 1. Required baseline changes from integrated develop

After local develop receives the F14 retrieval stack, the SAP branch should rebase or merge **from the new develop tip** before CSN implementation continues:

| Area | Why it matters for SAP |
| --- | --- |
| `@fssync/intelligence` SARIF foundation (F14.2) | Already on develop; CSN importer reuses provider lifecycle |
| BM25 **1.1.0** freshness | Unrelated to CSN parse, but shared retrieval/persistence hygiene |
| Experimental retrieval/eval modules | Should remain unused by CSN; avoid accidental imports |
| Graph schema **1.1.0** | CSN must **not** insert model relations into dependency graph edges |
| MCP **19** tools | CSN must not register MCP tools until F14.4 |

## 2. Shared intelligence foundation prerequisites

From the CSN implementation spec:

1. Passive provider pipeline: Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project
2. Reuse `@fssync/docs` `EvidenceReference` and `@fssync/core` redaction
3. Persist under `.fssync/intelligence/providers/sap-csn/`
4. Fail-closed path safety / size / invalid JSON with previous-valid recovery
5. No `child_process`, network fetch, or `@sap/cds` bundling without license ADR

## 3. Potential SAP branch integration conflicts

| Conflict surface | Likelihood | Mitigation |
| --- | --- | --- |
| `packages/intelligence` export surface | Medium | Rebase early; keep CSN modules isolated |
| `AGENTS.md` / roadmap status tables | Medium | Merge docs carefully; do not claim CSN complete prematurely |
| Lockfile | Low if no new runtime deps | Prefer zero new deps; worker scripts stay under `tools/` if needed |
| Retrieval/eval experimental files | Low | SAP track should not touch `@fssync/retrieval` experimental APIs |
| MCP server tool registry | Low if F14.4 deferred | Do not add tools in F14.3 |

## 4. Required compatibility checks before SAP merge to develop

1. `pnpm build` / `pnpm typecheck`
2. `@fssync/intelligence` unit tests + SARIF regression still green
3. Graph node/edge counts unchanged on fixtures when CSN imports (C2)
4. MCP production tool count remains **19**
5. `tests/no-execute.test.ts` extended if new filesystem touch points appear
6. Release-export / pack preview: no SAP private corpora, no cds runtime, Apache-2.0 intact
7. Confirm SAP worktree does not silently include retrieval feature commits until intentionally rebased

## 5. Recommended synchronization sequence (future, owner-authorized)

1. Finish R12 local develop fast-forward (this iteration).
2. Create a disposable sync worktree from `feature/f14-sap-csn`.
3. `git rebase develop` (or merge) onto post-R12 develop; resolve conflicts.
4. Implement CSN per `f14-3-sap-csn-implementation-specification.md` on the rebased SAP branch.
5. Run compatibility checks above; produce a dedicated F14.3 iteration report.
6. Integrate to local develop only after CSN acceptance — **separate** from R12.

## 6. Explicit non-actions for R12

- Do **not** modify `/home/devuser/Desktop/fssync-worktrees/f14-sap-csn`
- Do **not** merge SAP into develop
- Do **not** implement `importCsnArtifact` in R12
- Do **not** push remotes
