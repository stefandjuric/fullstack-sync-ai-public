# F14-R1 — Competitive Architecture Research & Optimization Campaign

- **Status:** Research iteration authorized; stop at research review gate
- **Date:** 2026-12-08
- **Branch / worktree:** `feature/f14-retrieval-optimization` @ `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Starting HEAD:** `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` (matches `develop` / `checkpoint/private-alpha-f14-2`)
- **Authorization supersedes:** obsolete repository-stabilization gate (F14-GIT complete with `REPOSITORY_STABILIZED_DEVELOPMENT_READY`)

## 1. Objective

Prepare a concrete, evidence-backed optimization plan for FullStack Sync AI retrieval, context packing, indexing freshness, and MCP context delivery by:

1. Comparing public competitor techniques (Semble, CodeGraph, DevLens) to the **private checkpoint** implementation (not only public alpha).
2. Capturing a reproducible baseline that distinguishes **historical** vs **newly measured** results.
3. Reconciling architecture against F8–F14 capabilities already in tree.
4. Emitting an F14-R2 implementation + acceptance matrix with independently measurable hypotheses.

No production implementation in F14-R1.

## 2. Authorized environment

| Check | Required | Verified |
| --- | --- | --- |
| Repository | private `stefandjuric/fullstack-sync-ai` | yes |
| Worktree | `…/fssync-worktrees/f14-retrieval-optimization` | yes |
| Branch | `feature/f14-retrieval-optimization` | yes |
| HEAD | `ee5ca43…` | yes |
| Clean tree before research writes | yes | yes |
| Matches `develop` | yes | yes |
| Not original checkpoint worktree | yes | yes |
| SAP worktree untouched | `…/f14-sap-csn` | yes |

Stop on unexpected divergence.

## 3. Research priorities

1. **Semble** — adaptive retrieval and lightweight semantic search (static embeddings + BM25 + adaptive weighting / rerank signals).
2. **CodeGraph** — incremental indexing and index-drift prevention.
3. **CodeGraph** — cross-call context deduplication.
4. **CodeGraph** — context reservation and sufficiency.
5. **DevLens** — compact MCP surface and context packets.
6. **Methodology** — reproducible competitive benchmark design without competitor installation/execution.

## 4. Constraints

- Research changes only inside this feature worktree.
- No production implementation during F14-R1.
- No competitor application installation or execution.
- No mandatory new dependencies.
- No external AI calls.
- No private project data export; exclude `synprivx-*` from public research artifacts.
- No public repository or npm modifications.
- No changes to private `main` or `develop`.
- No commits or pushes until research deliverables are reviewed.
- F14-GIT.4 administrative files remain local-only; do not copy them indiscriminately into product docs.
- Preserve all previously recorded negative results.

## 5. Recover and reuse

Reuse existing F6/F8–F14 capabilities without rewriting them:

- `@fssync/graph` schema `1.1.0`
- `@fssync/context` production assembly + budget retention
- `@fssync/retrieval` BM25, RRF, hybrid, seed discovery, adaptive packing, optional embeddings (research-only)
- MCP `get_task_context` modes: `production`, `experimental-hybrid`, `experimental-hybrid-combined`, `experimental-adaptive-graph-first`
- `@fssync/eval` harness + historical F8 scripts/artifacts
- Living Documentation / Test Intelligence / Intelligence packages as adjacent context only (not rewrite targets)

## 6. Baseline requirements

Before proposing implementation changes:

1. Capture current reproducible baseline with existing evaluation fixtures and authorized local infrastructure.
2. Label every metric `HISTORICAL` or `NEWLY_MEASURED`.
3. Identify benchmark limitations.
4. Preserve negative results (especially F8.17b decision, F8.21/F8.21b PARTIAL embedding regressions, F8.23b INCONCLUSIVE quota block).
5. Prefer public/synthetic fixtures (`fixtures/valid-project`, unit/eval tests). Do not re-export private evaluation corpora.

## 7. Deliverables

| Artifact | Path |
| --- | --- |
| This campaign spec | `docs/specifications/f14-r1-competitive-architecture-research.md` |
| Competitive research report | `docs/iterations/f14-r1-competitive-research-report.md` |
| Baseline evaluation | `docs/iterations/f14-r1-baseline-evaluation.json` |
| Architecture reconciliation | `docs/iterations/f14-r1-architecture-reconciliation-report.md` |
| F14-R2 acceptance matrix | `docs/iterations/f14-r2-acceptance-matrix.json` |
| Local raw measurement cache (gitignored) | `.local/f14-r1-baseline/` |

## 8. Review gate

Stop after research deliverables. Report whether architecture is ready for the first optimization experiment.

Allowed verdicts:

- `ARCHITECTURE_READY_FOR_FIRST_OPTIMIZATION_EXPERIMENT`
- `RESEARCH_INCOMPLETE_BLOCKED`
- `BASELINE_INSUFFICIENT`

## 9. Out of scope for F14-R1

- Shipping production MCP default changes
- Embedding production rollout / ANN / vector DB
- Competitor installs or live competitor benchmarks
- Live agent paid pilots (F8.23b remains historically INCONCLUSIVE)
- F14.3 SAP CSN implementation (other worktree)
- Commits/pushes
