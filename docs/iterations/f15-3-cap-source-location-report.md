# F15.3 — CAP Source Location & Definition Intelligence

- **Date:** 2026-12-11
- **Feature branch:** `feature/f15-3-cap-source-location-intelligence`
- **Starting public develop:** `4b98bf459767dd75bf3228b755b4f6e152a0891a`
- **Feature tip:** `977ca1eab9a35014f0371d4fd41002deae5adc82`
- **Non-squash develop merge:** `6b08788f17e8df253f4658e5ce36e630566e83b1`
- **Verified public develop tip:** `fc453a37e0a57e26ffe0a3a76588b8372eb2a3e0`
- **Protected tag:** `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged)

## Verdict

`F15_3_CAP_SOURCE_LOCATION_INTELLIGENCE_PARTIAL`

Reason: Hybrid D navigation works for supported declarations with authentic compiler enrichment + source verification, but **ambiguous-candidate production** and **declaration-body span verification** remain incomplete (A9 PARTIAL). F15-R2 stays `PARTIAL` (offline zero-outbound not claimed).

Publication eligibility: **`NOT_READY_FOR_PUBLICATION`**

## Architecture

Selected **Hybrid D** (ADR `docs/architecture/cap-source-location-intelligence-adr.md`):

- Passive `$location` extraction
- Exact start-line identity verification + fingerprints
- Evaluation-only `withLocations: 'withEndPosition'` enrichment under `.local/`
- No production `cds`, no `search_model`, no full CDS parser

## F15-R2 debt closure

Preserved parent verdict `F15_R2_EXTERNAL_MCP_FOUNDATION_PARTIAL`. False sapDocs associations → 0. Portable paths fixed. Authentic CAP profile remeasured (see closure JSON).

## Results summary

| Profile | Result |
| --- | --- |
| Standard vitest | **1045** passed / **0** failed / **1** skipped |
| Authentic CAP + F15.3 location eval | **16** passed / **0** failed |
| MCP suite | **83** passed; inventory **19** |
| Pack preview | PASS (`docs/iterations/f15-3-pack-preview.sha256.txt`) |

## Supported / unsupported

**Supported (navigation):** entities, services, projections, elements/ops when `$location` present; start-only vs name-token completeness; source-verified when exact line matches.

**Unsupported / deferred to F15.4:** aspects/inheritance depth, handlers, CQL/CQN, auth correlation, declaration-body spans (`declaration-verified` unused), inferred/ambiguous producers.

## Reproduction

```bash
node packages/eval/scripts/f14-8-provision-corpus.mjs
node packages/eval/scripts/f15-3-enrich-csn-locations.mjs
pnpm exec vitest run packages/eval/src/f15-3-source-location-eval.test.ts
pnpm fssync -- intelligence import-csn ...   # existing CSN import; locations verify read-only
```

## Recommended F15.4 scope

See `docs/specifications/f15-4-cap-semantic-depth-specification.md`.
