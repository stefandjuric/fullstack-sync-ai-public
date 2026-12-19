# F15.4 verification closure

- **Recorded:** 2026-12-19
- **Starting HEAD:** `9f240cf647b9d3d4d613ccfd179b5ae769cf9131` (develop)
- **Branch:** `feature/f15-5-cap-handler-semantic-analysis`
- **Machine-readable evidence:** [`f15-4-verification-closure.json`](f15-4-verification-closure.json)
- **Result:** F15.4 stays `F15_4_CAP_SEMANTIC_LINEAGE_COMPLETE`. The verification debt is closed with two bounded fixes, each committed separately.

## Follow-up note on the F15.4 implementation report

The historical report [`f15-4-implementation-report.md`](f15-4-implementation-report.md) is left unchanged. Read it with these corrections:

1. Its header line still says **"Verdict candidate … (pending final regression/push verification)"**. That verification is now complete, and this closure records the final verdict, `F15_4_CAP_SEMANTIC_LINEAGE_COMPLETE`.
2. Its "Verified publication" section names feature HEAD `546ea4e1e99f9e94d62ee313f5cb5b978ff1e429` and develop HEAD `22fcceffc7a8e151f39eaefa21d283ab1486eed7`. Those were correct when written and are historical evidence. Two later metadata-only commits made the final F15.4 heads:
   - Feature `feature/f15-4-cap-semantic-lineage`: `baaca375c596301d052befc2092420a2d660ce3a`
   - Develop: `9f240cf647b9d3d4d613ccfd179b5ae769cf9131`

   Both were verified on the public remote on 2026-12-19, together with tag `v0.1.0-alpha.1` at `e24308c09aa8a8bc2fe45269f33b09094f59bcef`, which is unchanged.

## Defects found and fixed

| ID | Area | Fix commit |
| --- | --- | --- |
| CL-1 | `packages/eval` | `fix(eval): require an explicit F15.4 corpus and report skipped authentic lineage` |
| CL-2 | `packages/context` | `fix(context): compact CSN lineage detail before dropping OData evidence` |

**CL-1.** When `.local/f14-8-eval` was absent, the F15.4 lineage eval fell back to a corpus in a developer's home directory. A run labeled "unprovisioned" could therefore still read a provisioned checkout. Authentic tests also returned early instead of reporting as skipped. Now the corpus comes only from `F15_4_EVAL_CORPUS` or `<repo-root>/.local/f14-8-eval`, and authentic tests use `it.skipIf`. A new test scores the authentic assertions on location-enriched CSN and requires zero divergence from ordinary CSN.

**CL-2.** The installed-preview MCP check at `characterBudget` 80,000 returned no OData items. Each CSN item carried about 4 KB of lineage detail, and the shrink loop dropped OData before CSN. The packer now compacts CSN lineage detail before any provider list is shortened:

- It drops lineage reasons and direct/exact element origins.
- It caps each definition at 6 entries, ordered by lineage-kind priority.
- It records `lineageDetailOmitted`.

The new regression test fails without the fix. After the fix, the installed check returns CSN plus 5 of 7 OData items at 80,000.

A genuine stdio test, `apps/mcp-server/src/cap-lineage-stdio.test.ts`, now checks full and compact lineage against the built server. The installed-verification harness accepts `FSSYNC_INSTALL_VERIFY_OUT`, so closure runs no longer overwrite the historical F15.2.1 results.

## Regressions

| Profile | Files | Tests |
| --- | --- | --- |
| Full, unprovisioned (`.local/f14-8-eval` absent, no corpus env) | 125 passed, 1 skipped | 1,054 passed, 20 skipped, 0 failed |
| Full, provisioned | 127 passed, 1 failed suite | 1,074 passed, 1 skipped, 0 failed |

All 20 unprovisioned skips are provisioned-only. They are listed in the JSON evidence: 6 F14.8 authentic, 3 F15.1 multi-service, 2 F15.3.1, 5 F15.3, 3 F15.4 authentic, and 1 Model2Vec. The single provisioned skip is the Model2Vec research runtime.

The failed provisioned suite was `packages/eval/fixtures/f15-5/samples/catalog-ts/srv/test/catalog.test.ts`. That file is an F15.5 decoy fixture authored while the run was in progress. The root Vitest include glob collected it, but it is analyzed source, not a test, so this is not an F15.4 regression. F15.5 excludes `packages/**/fixtures/**` from Vitest and re-runs both profiles in its own regression evidence.

These checks also passed:

- `pnpm build`, `pnpm typecheck`, and the Roslyn source build (0 warnings, 0 errors).
- Provisioned evals: 17 passed.
- MCP and no-execute: 41 passed.
- The F15.4 lineage eval, provisioned: 4 passed.
- Context intelligence: 15 passed.

## Assertion reconciliation

There are 56 unique assertion IDs:

- **49 synthetic** (48 lineage plus 1 stale), all executed in every profile.
- **7 provisioned-only** (L42–L47 bookshop, L48 procurement). Bookshop ran 6 per toolchain and procurement 1 per toolchain, on both v9 and v10.

Expected resolutions are exact 38, inferred 5, ambiguous 1, and none 12. Five assertions are adversarial.

Location-enriched CSN scores identically to ordinary CSN: bookshop 6/6 on v9 and v10, procurement 1/1 on v9 and v10. Enrichment adds only `declared-in` edges (bookshop 136 → 153, procurement 242 → 247), with zero resolution differences on shared edges. Multi-service coverage comes from synthetic L25 plus the authentic multi-service F15.1 evals.

## Packaging, install, and export

- **pack-preview:** sha256 `9fa8ee50d27da10020654d6d2e434d3e7a70a0d1d9e528b7fc84b8b38a799cc4`, 901,547 bytes, 622 files, Apache-2.0, `private: true`.
- **Fresh isolated install:** installed package, CLI workflow, exit codes, and MCP workflow all `ok` (19 tools). Before the CL-2 fix, the MCP workflow failed.
- **Export plan:** `REVIEW_REQUIRED`, and publication stays `NOT_READY_FOR_PUBLICATION`. The plan has 110 findings:
  - The only blocking finding is `AGENTS.md` line 94. It is pre-existing policy text that quotes the forbidden path pattern as an example, and it is left for owner review.
  - Nine `.cds` fixtures need human review only because `.cds` is an unsupported file type. None of them carries a secret finding.
  - All 58 heuristic secret indicators are non-blocking test, fixture, or detector-definition hits.

## Historical verdicts (unchanged)

F15.3 PARTIAL · F15-R2 PARTIAL · F15.3.1 COMPLETE · F15.4 COMPLETE.
