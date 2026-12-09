# F14-R12 — Release Boundary Audit

- **Date:** 2026-12-09
- **Candidate:** `integration/f14-r12-verify` @ `a9fd32a` (+ hygiene commits recorded in integration report)
- **Develop baseline:** `ee5ca43`
- **License:** Apache-2.0

## Commands

```bash
pnpm release:export:plan
pnpm pack:preview
```

## Results

| Check | Result |
| --- | --- |
| `release:export:plan` | `status=REVIEW_REQUIRED`, `publicationEligibility=NOT_READY_FOR_PUBLICATION`, `packageClosureMissing=(none)`, `licenseApproved=true` |
| `pack:preview` | tarball under `.local/pack-preview/`; **452** files; **0** forbiddenMatches; `private: true`; Apache-2.0 |
| False-positive path scan | `assemble.js` matched substring `semble` only — not competitor code |

## Production runtime / distributable exclusions verified

| Risk class | Status |
| --- | --- |
| `.local` competitor installations | Excluded from pack; gitignored |
| Public benchmark repository clones | Not in pack / release allowlist |
| Private application source | Not packaged |
| Private evaluation material | Remains under `.local/` |
| Local model files / HF caches | Not packaged |
| API keys | Not searched; not present in pack inventory |
| Raw transcripts | `.local/` only |
| Generated databases | Not packaged as production deps |
| Personal filesystem paths | Not embedded in pack file list |
| Recovery/backup artifacts | Not packaged |
| AGPL competitor implementation | Not vendored into `packages/`; not in pack |

## Package manifests

No production `packages/*/package.json` adds competitor tools, OpenAI SDKs, Model2Vec, or SQLite drivers as runtime dependencies. `@fssync/eval` remains research/eval and is not a mandatory CLI/MCP production dependency for defaults.

## Schemas / MCP

- Graph **1.1.0**
- BM25 **1.1.0** (candidate)
- Production MCP **19** tools
- Controlled execution remains disabled for public alpha

## Publication

**No npm publish** and **no public repository changes** performed in R12. Apache-2.0 boundary preserved. Eligibility remains `NOT_READY_FOR_PUBLICATION`.
