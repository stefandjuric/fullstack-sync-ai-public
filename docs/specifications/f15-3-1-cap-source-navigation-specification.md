# F15.3.1 — CAP Source Navigation Completion

- **Status:** Implementation specification (bounded)
- **Date:** 2026-12-11
- **Depends on:** F15.3 CAP source-location intelligence (PARTIAL)
- **Does not implement:** F15.4 semantic depth

## Objective

Close F15.3 verification and productization gaps so agents can navigate supported CDS declarations with independent ground truth, verified declaration spans, real ambiguity production, and a practical workflow for ordinary (non-enriched) CSN.

## Architecture (compatible Hybrid D amendment)

Reuse Hybrid D from `docs/architecture/cap-source-location-intelligence-adr.md` with amendment:

| Path | Role |
| --- | --- |
| A — Passive enriched CSN | Preferred when user supplies `$location` / name-token ends |
| B — Explicit user-controlled enrichment | Evaluation/docs only; never production auto-compile |
| C — Bounded CDS declaration indexing | **Supported fallback** for ordinary CSN without locations |
| D — Hybrid | Compiler coords + index candidates + source verification |

No full CDS parser/compiler. No production `cds` execution. No `search_model`.

### Coordinate conventions

- Line and column are **1-based**.
- Columns count UTF-16 code units (JavaScript string indices).
- `startLine` / `startColumn` name the declaration **name token** start when known.
- `nameTokenSpan` (optional) preserves compiler name-token ends when the primary `span` is upgraded.
- `span` with `spanCompleteness: 'declaration-verified'` covers the declaration keyword through the closing `}` or terminating `;` (inclusive end column of the final character).
- Name-token ranges must never be labeled `declaration-verified`.

### Origins

| Origin | Meaning |
| --- | --- |
| `compiler-declared` | Present in imported CSN `$location` |
| `source-verified` | Identity confirmed at coordinates; span may still be name-token/start-only |
| `declaration-verified` | Completeness label only (via `spanCompleteness`), not an origin |
| `inferred` | Single index candidate without compiler coords (must verify before `current`) |
| `ambiguous` | Multiple plausible candidates; `candidates[]` populated |
| `unresolved` | Zero usable candidates / rejected path |

### Freshness

Source-location freshness is distinct from CSN model freshness. Labels: `current`, `stale`, `missing-source`, `unknown`.

## Supported declaration subset

Entities, services, projections (`entity X as projection on`), elements/associations inside entity bodies, bound/unbound actions and functions (including parameters when lexically present), namespaces, simple type aliases ending in `;`.

## Explicitly unsupported (conservative diagnostics)

Aspect/inheritance propagation, annotate-only applications as navigation targets, arbitrary CDS grammar, generated external-library definitions without project source, deep CQL/CQN, handlers (F15.4).

## Acceptance gates

See `docs/iterations/f15-3-1-acceptance-matrix.json` (A1–A26). Historical F15.3 PARTIAL and F15-R2 PARTIAL verdicts are preserved.

## Evaluation

≥30 frozen independent navigation tasks; separate standard vs enriched CSN coverage; both cds-v9 and cds-v10; zero false exact on adversarial corpus; MCP stdio proof for location fields; inventory remains 19.
