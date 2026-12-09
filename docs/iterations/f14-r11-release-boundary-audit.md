# F14-R11 — Release Boundary Audit

- **Date:** 2026-12-09
- **Branch tip (pre-R11 commits):** `e05ccb7`
- **License:** Apache-2.0 for FullStack Sync AI distribution

## Production runtime must not depend on

| Risk class | Status |
| --- | --- |
| Competitor installations (Semble/CodeGraph/DevLens) | Contained under `.local/competitive-benchmark/` (gitignored) |
| Benchmark repository clones | Same `.local/` tree |
| Private fixtures / Synprivx / Synprivy | Not exported; authorized fixtures only in-repo |
| Local SQLite production path | Rejected; only disposable research in tests (`node:sqlite` warning in vitest) |
| Experimental Model2Vec downloads / venv | `.local/f14-r4-model2vec/` + `tools/research/model2vec_worker.py` — not a package dependency |
| API credentials | Not in repo; L2 blocked without key |
| Raw benchmark transcripts | Stay under `.local/` |
| AGPL competitor implementation | Isolated processes only; not imported into FSSync packages |
| Research-only npm deps | No sqlite/openai/semble/codegraph/devlens in `packages/*/package.json` |

## Package dependency scan

No production `packages/*/package.json` lists competitor tools, OpenAI SDKs, Model2Vec, or SQLite drivers as runtime dependencies.

## MCP / schemas

- Production discovery remains **19 tools**
- Graph schema **1.1.0**
- BM25 index version **1.1.0**
- Experimental hybrid modes remain opt-in arguments (not new tools)

## Publication risks for R12

- Do not pack `.local/`
- Do not include competitor checkouts or HF caches in release export allowlist
- Keep AGPL Dub/DevLens artifacts out of public release staging
- Eval/research TypeScript modules may ship as source in private monorepo but must not become mandatory runtime imports for CLI/MCP defaults

## Apache-2.0

No AGPL code incorporated. Competitor AGPL use remains isolated benchmark-only (publication still restricted).
