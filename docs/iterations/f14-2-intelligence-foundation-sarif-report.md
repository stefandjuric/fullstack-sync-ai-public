# F14.2 — Intelligence Foundation & SARIF Reference Provider

- **Date:** 2026-12-08
- **Branch:** `feature/context-budget-optimization`
- **HEAD:** `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` (preserved dirty F7–F14.1 tree)
- **Verdict:** `F14_2_COMPLETE`

Synthetic fixture evaluation alone is **not** real-world provider validation.

## 1. Repository and branch state

Unchanged HEAD on `feature/context-budget-optimization`. No commits, pushes, or npm publish. npm `fullstack-sync-ai@0.1.0-alpha.1` verified present via `npm view` (reconciles stale F14.1 “pending login” note).

## 2. Package ownership decision

**Chose Option A: new package `@fssync/intelligence`.**

| Option | Decision |
| --- | --- |
| Extend `@fssync/docs` | Rejected — external engineering observations are not Living Documentation domain |
| Extend `@fssync/core` | Rejected — would overload contract-scan ownership |
| `@fssync/intelligence` | **Accepted** — artifact-importer home for SARIF now and CSN next |

Dependency direction (acyclic):

```text
@fssync/intelligence → @fssync/docs → @fssync/core
@fssync/intelligence → @fssync/core   (redaction)
```

No parallel graph, no second retrieval engine, no public plugin SDK, no empty future packages.

## 3. Implemented contracts

Versioned types in `packages/intelligence/src/types.ts`: provider identity/capabilities, input artifacts, diagnostics, external analysis runs, normalized findings, source locations, correlation results, completeness, freshness, persisted `SarifImportSnapshot` (`schemaVersion` `1.0.0`).

Lifecycle readiness flags distinguish technology-detected / artifact-available / import-completed / partial / malformed / missing-evidence / analysis-source-unknown. Findings are always `claimClass: 'imported-tool-claim'` and `isConfirmedDefect: false`.

## 4. Supported SARIF constructs

Multi-run JSON 2.1.0 subset: tool.driver (+ version/org), rules metadata, results (message, level, kind, locations, artifact index, uriBaseId), fingerprints / partialFingerprints, suppressions, baselineState, invocations.executionSuccessful, originalUriBaseIds (local only).

## 5. Unsupported constructs (explicit diagnostics)

- `externalPropertyFileReferences` (not followed)
- graphs
- remote/help URL fetching
- non-2.1.0 versions (warning + best-effort)
- automatic fix application
- Full OASIS conformance claim

## 6. Evidence and correlation

Reuses `@fssync/docs` `EvidenceReference` (`kind: file-span`, `untrustedSourceData`). Correlation outcomes: exact (file or unique symbol), inferred (unique symbol without graph node), ambiguous (overlapping symbols), unresolved (missing inventory / rejected URI). No basename-only merges. Freshness: `unknown` without revision evidence; `stale` on hash mismatch; never implied solely by path existence.

## 7. Identity and deduplication

Scoped logical ids prefer `toolKey + fingerprints/partialFingerprints + artifact hash`. Without fingerprints: tool+rule+uri+region+messageHash. Fingerprint collisions across tools remain distinct. Reimport is idempotent (`cacheKey` + logical ids stable).

## 8. Security and redaction

Path containment + symlink realpath checks; remote URI reject; size/cardinality/depth caps; `@fssync/core` `redactText` on messages; no network/process/target execution. Verified in unit + `tests/no-execute.test.ts`.

## 9. Persistence and recovery

Atomic write to `.fssync/intelligence/providers/sarif/current.json`. Abort-after-temp leaves prior intact. Load surfaces MISSING / CORRUPT / INCOMPATIBLE / STALE / INCOMPLETE. Omitted findings in a later partial report are not marked resolved.

## 10. A1–A14

**14/14 PASS** — `docs/iterations/f14-2-acceptance-matrix.json` (original matrix from F14.1 spec §6).

## 11. Additional regression

Multi-run, rule metadata, severity/kind preservation, suppressions, multi-location, artifact index, URI bases, stale/unknown freshness, idempotency, fingerprint isolation, redaction, precision/recall=1 on synthetic expected set, performance suite, no-execute SARIF case, eslint clean on package sources after fixes.

## 12. Precision and recall

Against `expected-multi-run.json`: precision **1.0**, recall **1.0**, false exact-merges on ambiguity fixture **0**. Synthetic only.

## 13. Performance

See `docs/iterations/f14-2-performance-baseline.json` — 100 / 1k / 10k findings: ~15ms / ~80ms / ~553ms import on this host.

## 14. Authentic vs synthetic fixtures

**Synthetic only.** No redistribution-cleared authentic producer SARIF available this session. Limitation recorded; fixtures labeled hand-authored.

## 15. Existing functionality regression status

- MCP production tools still **19**
- Graph schema **1.1.0** unchanged
- `fixtures/valid-project` refresh `NO_CHANGE` (~33–45ms reported)
- Controlled execution remains disabled
- No new MCP tools / CLI behavior changes
- Intelligence tests 25/25 pass; package typecheck/build pass

## 16. Remaining limitations

- No CLI/MCP wiring (F14.4)
- No CSN implementation (F14.3)
- No authentic SARIF corpus
- Correlation optional inventory must be supplied by caller
- Not full SARIF 2.1.0 conformance

## 17. Exact recommended F14.3 scope

Implement SAP CAP **CSN JSON passive importer** on the same `@fssync/intelligence` contracts per `docs/specifications/f14-3-sap-csn-implementation-specification.md` (bounded from F14.1 CSN slice). No cds compiler/execution.

## 18. Changed files (high level)

- `packages/intelligence/**` (new package, fixtures, tests)
- `vitest.config.ts` (alias)
- `tests/no-execute.test.ts`
- `pnpm-lock.yaml` (workspace link)
- `AGENTS.md`
- `docs/iterations/f14-2-*`
- `docs/specifications/f14-3-sap-csn-implementation-specification.md`
- `docs/roadmap/f14-intelligence-foundation-roadmap.md`
- `docs/roadmap/intelligence-provider-catalog.md`
- `docs/integrations/sarif-importer.md`
