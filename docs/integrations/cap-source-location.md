# CAP source-location intelligence (F15.3)

Passive CSN imports extract `$location` when present. Coordinates are verified read-only against project `.cds` files (exact start-line identity + fingerprint).

## Coordinate rules

- 1-based line/column
- `start-only` — start known; point span only; not a declaration body
- `name-token` — compiler start+end for the identifier name
- `source-verified` — exact line still contains the local name and file fingerprint is current

## Evaluation enrichment

```bash
node packages/eval/scripts/f14-8-provision-corpus.mjs
node packages/eval/scripts/f15-3-enrich-csn-locations.mjs
```

Writes location-enabled CSN under ignored `.local/f14-8-eval/generated-locations/`. Production importers never run `cds`.

## Context

`includeIntelligence` CSN items may include `file`, `startLine`, `startColumn`, `endLine`, `endColumn`, `spanCompleteness`, `locationOrigin`, `locationFreshness`, and `confidence` without raising budgets.
