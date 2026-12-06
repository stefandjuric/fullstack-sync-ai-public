# F13.2b — Provenance and third-party redistribution report

**Not legal clearance.** Do not treat this as ownership confirmation or license-compatibility certification.

**Date:** 2026-12-06  
**Related:** Decision A APPROVED (Apache-2.0). Decisions B–J remain owner-owned.

## Executive summary

First-party FullStack Sync AI sources are intended to be released under Apache-2.0 after Decision A. Runtime npm dependencies are declared and acquired separately (not vendored in the preview tarball). Roslyn-related NuGet packages are build-time only; prebuilt analyzer DLLs are not redistributed in the npm preview package. No cleared inventory of copied/adapted third-party snippets was found. Copyright holder naming was intentionally not invented in NOTICE.

## Provenance classes

| Class | Evidence | Redistributed in npm preview? | Notes |
| --- | --- | --- | --- |
| First-party TypeScript/JS | `apps/*`, `packages/*` (excl. optional eval harness policy) | Compiled JS yes | `license: Apache-2.0`, `private: true` |
| First-party C# analyzer source | `tools/csharp-analyzer/src` | No (source export only) | Source-build prerequisite |
| Maintainer export tooling | `tools/release-export/**` | No (source export) | Detector markers retained |
| Synthetic fixtures/examples | allowlisted `fixtures/*`, `examples/*` | No | Intended synthetic; owner still confirms (B/C) |
| Third-party npm runtime deps | `typescript`, `@modelcontextprotocol/server`, `zod`, `ts-morph` | Installed separately | Local manifest licenses below |
| Third-party NuGet build deps | Microsoft.CodeAnalysis.CSharp, EF Core, FluentValidation, System.Text.Json | Not bundled | Appear only if consumer builds analyzer |
| Generated build outputs | `dist/`, local `bin/`/`obj/` | Preview ships compiled `dist/` only | `bin`/`obj` excluded from source export |
| Adapted/copied snippets | No cleared inventory | Unknown | Unresolved → Decision C |
| Unknown provenance | None asserted cleared | Prefer miss over guess | — |
| Private evaluation materials | Excluded by policy/path markers | No | Historical evidence stays private-repo |

## Runtime dependency license fields (local manifests)

| Package | Version observed | Manifest license field |
| --- | --- | --- |
| `typescript` | 5.9.3 | Apache-2.0 |
| `@modelcontextprotocol/server` | 2.4.0 | Apache-2.0 |
| `zod` | 4.6.7 | MIT |
| `ts-morph` | 28.0.0 | MIT |

Fields were read from this workspace’s installed manifests. Re-verify at any distribution approval. Preserve upstream notices when packages are installed.

## Roslyn binary distribution policy (actual)

1. **Source export:** includes `tools/csharp-analyzer` sources; excludes `**/bin/**` and `**/obj/**`.
2. **npm preview tarball:** does **not** include Roslyn DLLs or `tools/`.
3. **Local developer machine:** may contain built DLLs under `tools/csharp-analyzer/**/bin` — not part of the candidate package.
4. **Runtime expectation:** consumer builds the analyzer with .NET SDK ≥ 8, or sets `FSSYNC_CSHARP_ANALYZER` to a locally built DLL.
5. **Owner Decision C** must still accept source-build-only vs any future prebuilt binary redistribution and notices.

## Attribution applied in F13.2b

| File | Role |
| --- | --- |
| `LICENSE` | Official Apache License 2.0 text |
| `NOTICE` | Project notice + third-party attribution (no invented copyright holder name) |
| `THIRD_PARTY_NOTICES.md` | Owner-readable dependency table |

These files are included in the sanitized source export and the preview tarball.

## Unresolved licensing questions (owner)

1. **Decision B:** Who owns first-party copyright / assignment for open-source release?
2. **Decision C:** Accept NOTICE plan; confirm no confidential customer code; decide Roslyn binary policy; optional SBOM depth.
3. **Contributor inbound terms:** CLA / DCO / inbound=outbound still undecided.
4. **Copied/adapted code:** no separate cleared snippet inventory.
5. **Publication (J)** remains unauthorized even with Apache-2.0 applied.

## Explicit non-claims

- Not legal advice or clearance.
- Local manifest license fields ≠ compatibility opinion.
- Heuristic sanitization ≠ proof of absence of secrets.
- `private: true` and `NOT_READY_FOR_PUBLICATION` remain until further owner authorization.
