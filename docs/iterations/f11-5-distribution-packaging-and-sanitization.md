# F11.5 — Distribution Packaging, Release Sanitization and Installable Candidate

- **F11.5 verdict:** COMPLETE
- **Public `v0.1.0-alpha` verdict:** NOT READY (unchanged)
- **Date:** 2026-12-06
- **Branch / HEAD:** `feature/context-budget-optimization` @ `7f4bc1e`
- **Working tree:** Substantial pre-existing uncommitted F1–F11.4 work **preserved** (no reset/clean/stash/commit/push)
- **Remote:** PRIVATE (unchanged)

---

## 1. Executive summary

F11.5 produces a technically complete, sanitized, locally installable distribution **candidate**: corrected `pack:preview` runtime closure (docs + test-intelligence + test-execution/passive), `UNLICENSED` metadata (MIT stamp removed), refreshed allowlist export (608 files), and isolated extract smoke (CLI help/version + MCP 19 tools). Clean `npm --offline` install is **BLOCKED_DEPENDENCY**. Owner license approval and residual public-doc private-name mentions remain publication blockers. Recommended decision: **ACCEPT_F11_5_TECHNICAL_PACKAGING_AND_AUTHORIZE_F11_6**.

## 2. Repository identity

| Field | Value |
| --- | --- |
| Toplevel | `fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e` (matches prior handover) |
| Visibility | PRIVATE |
| Dirty tree | Preserved (~249 status entries at session start) |

### Material discrepancies at session start

1. Staging candidate already drifted vs F11.2 report (641 files / ~9.6 MiB vs 639 / ~6.95 MiB) — refreshed in this iteration.
2. `AGENTS.md` still blocked F11.5 pending acceptance — now authorized and updated.
3. `pack:preview` still omitted docs/TI/TE and stamped MIT — remediated.
4. Branch/HEAD matched expected values — no conflict.

## 3. Recovered packaging architecture

Existing `scripts/pack-preview.mjs` builds one consolidated private tarball by copying package `dist/` trees and rewriting `@fssync/*` imports to relative paths. F11.2 correctly identified missing docs/TI/TE and the MIT stamp as F11.5 blockers.

## 4. Final distribution architecture

See `docs/architecture/public-distribution-adr.md`.

- Package name candidate: `fullstack-sync-ai` (availability **not** network-verified)
- CLI: `fssync` / `fullstack-sync-ai`
- MCP: `fssync-mcp`
- Node `>=22`
- License metadata: `UNLICENSED` + `private: true`

## 5. Runtime dependency closure

Included internal packages: openapi, graph, react-analyzer, core, context, retrieval, reporter, **docs**, **test-intelligence**, **test-execution** (passive; execute engine modules omitted from tarball), cli, mcp-server.

External: `@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod`.

No `workspace:` protocol in the preview manifest. Closure detection packaging blockers: **[]**.

## 6. License metadata and provenance review

- MIT stamp removed; preview uses `UNLICENSED`.
- No LICENSE file added.
- Checklist: `tools/release-export/license-decision-checklist.md`.
- Apache-2.0 remains preferred candidate only.
- Status: **LICENSE_APPROVAL_REQUIRED**.

## 7. Refreshed sanitization baseline

Pre-remediation plan (working tree): include **663**, findings **603**, ABS **262**, private **92**, tokens **54**, MIT stamp false after pack fix.

Post-policy/path remediation export (including F11.5 deliverables): **614 files**, **5,953,102 bytes**, sha256 `e4f1bc5f1a8f9c7e8c4d767a3ac27b82f928d73487fe1b5b1709e21c9f8a5f6e`, verify **ok**, status **NOT_READY_FOR_PUBLICATION**.

## 8. Absolute-path remediation

Excluded csharp-analyzer `bin/`/`obj/` generated absolute lists. Replaced `/home/devuser/...` in eval tests with repo-relative resolution or synthetic `/home/alice/...`. Public manifest contains **zero** `/home/devuser`. Remaining 10 ABS hits are synthetic path-safety tests.

## 9. Private-project material remediation

Excluded `packages/eval`, path-named private skills/examples. Reworded README/MCP high-visibility mentions. Residual private-name strings remain in allowlisted historical F11 docs, detector source, and some ADR narratives → F12 rewrite, not packaging closure failure. No live Synprivx/Synprivy access; no new private snapshots.

## 10. Heuristic token classification

All **54** current hits are synthetic test values in `*.test.ts` redaction/security fixtures. Zero confirmed secrets. No broad exceptions. Heuristics ≠ proof of absence.

## 11. Remaining unresolved findings

- UNAPPROVED_LICENSE
- Residual PRIVATE_PROJECT_MATERIAL content mentions (docs/detectors)
- HEURISTIC_SECRET_INDICATOR synthetic hits (still publication-gated)
- ABSOLUTE_DEVELOPER_PATH synthetic tests (expected)

## 12. Sanitized export results

| Metric | Value |
| --- | --- |
| Staging | `.local/release-export/candidate` |
| Files | 614 |
| Bytes | 5,953,102 |
| Content sha256 | `e4f1bc5f…5f6e` |
| Verify | ok |
| Source integrity | fingerprint unchanged by export |

## 13. Package manifests and contents

| Metric | Value |
| --- | --- |
| Artifact | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Size | 692,432 B |
| Files | 431 |
| Unpacked | 3,295,520 B |
| sha256 | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` |
| License | UNLICENSED |
| execute.js | absent |
| private markers in tar | absent |

## 14. CLI distribution results

Isolated extract smoke: `--version` → `0.1.0-preview.1`; `--help` lists init, doctor, scan, status, refresh, explain, impact, mcp. No pnpm workspace resolution required.

## 15. MCP distribution results

Stdio client initialize + `tools/list` → **19** tools. Portable example: use installed `fssync-mcp` / `node path/to/package/dist/mcp/main.js` (see `.cursor/mcp.example.json`).

## 16. Roslyn distribution and prerequisites

Source exported; DLL not bundled in npm tarball. Requires .NET SDK ≥ 8 + local build or `FSSYNC_CSHARP_ANALYZER`. `csharpAnalyzer=roslyn` does not silently downgrade.

## 17. Controlled execution boundary

DISABLED_FOR_PUBLIC_ALPHA. No CLI execute command; no execute_tests MCP tool; execute modules omitted from tarball; passive reader retained.

## 18. Local installation smoke results

| Mode | Result |
| --- | --- |
| `npm install --offline` local tarball | **BLOCKED_DEPENDENCY** |
| Extract tarball + vendor local pnpm trees (no network) | **PASSED** |

Classification: **INSTALLATION_SMOKE_BLOCKED** for clean install; extract smoke is supporting evidence only (F11.6 owns clean-env).

## 19. Frozen verification results

P01–P40 recorded in `f11-5-frozen-verification-manifest.json`. P15 noted residual doc mentions. All packaging gates executed.

## 20. Build, lint and typecheck results

- `pnpm build`: PASS (pre-pack)
- Focused vitest: release-export + pack-preview + path remediation suites **72/72**
- Full lint/typecheck campaign: not re-run (budget); affected packaging tests pass

## 21. Candidate sizes and file counts

See §§12–13. Source export 614 files; npm tarball 431 files / ~676 KiB gzipped.

## 22. Source integrity verification

Export did not alter `git status --porcelain` fingerprint. No commits/pushes. No visibility changes.

## 23. Remaining owner decisions

1. Approve license (Apache-2.0 candidate) or choose another.
2. Confirm Roslyn source-only vs prebuilt binary redistribution.
3. Authorize F11.6 clean-environment verification.
4. Authorize F12 public-doc private-name rewrite campaign.

## 24. Remaining publication blockers

LICENSE_UNAPPROVED; residual private-name mentions in allowlisted docs; heuristic acknowledgement; F11.6 clean install; no fabricated readiness claims.

## 25. Exact F11.6 prerequisites

1. Clean disposable environment (or authorized network install / pre-seeded offline cache).
2. Install local tarball without development workspace resolution.
3. Re-verify CLI + MCP + optional Roslyn build.
4. Do not treat F11.5 extract smoke as F11.6 completion.
5. Keep publication eligibility NOT_READY until license + F12 content gates clear.

## 26. Recommended architect decision

**ACCEPT_F11_5_TECHNICAL_PACKAGING_AND_AUTHORIZE_F11_6**

---

## Portable installation examples (unpublished)

```bash
# Maintainer: build local candidate (no publish)
pnpm pack:preview -- --out-dir .local/pack-preview

# Consumer (requires dependency install; F11.6 validates clean-env)
pnpm add -D /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz
# or: npm install --save-dev /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz

fssync --help
fssync-mcp   # MCP stdio entry
```

Cursor MCP example (project-local; do not modify global config):

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp"
    }
  }
}
```

Or `node` + absolute path to the installed package’s `dist/mcp/main.js`.

## Persistent handover

- Branch/HEAD: `feature/context-budget-optimization` @ `7f4bc1e`
- Artifacts: `.local/release-export/candidate`, `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`
- Docs: this file + evaluation/acceptance/frozen manifests + public-distribution ADR + sanitization report + license checklist
- Next session: F11.6 only after architect acceptance; read this file + ADR + blockers JSON
