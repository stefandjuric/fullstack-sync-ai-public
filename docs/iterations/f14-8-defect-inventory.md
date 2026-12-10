# F14.8 — Defect inventory

## Repaired

### P1 — Character budget overrun with `includeIntelligence` under tight budgets

- **Symptom:** At `characterBudget: 4000`, full envelopes with intelligence serialized above budget (~4370).
- **Cause:** After evidence lists were emptied, intelligence metadata + base envelope still exceeded the hard budget; attach path returned oversized JSON.
- **Fix:** `packages/context/src/assemble.ts` omits the intelligence section when it cannot fit; regression in `intelligence.test.ts`.
- **Commit:** `897c1762ee85eb5d9f575f30fd5fbb4e9b825202`

## Accepted limitations (not defects)

| ID | Severity | Item |
| --- | --- | --- |
| L1 | P2 | ~~Singular `sap-odata` snapshot persistence~~ — **repaired in F15.1** (`inventory.json` + per-artifact snapshots) |
| L2 | P2 | Inferred compiler CSN lacks `$location` — `source-location-missing` diagnostics expected |
| L3 | P2 | CDS aspects (`cuid`, `managed`, …) intentionally unsupported |
| L4 | P3 | No authentic OData V4.01 artifact observed for pinned compilers (V4.0 only) |
| L5 | P3 | ~~CLI turnkey intelligence import still unavailable~~ — **repaired in F15.2** (`fssync intelligence …`) |
| L6 | P3 | Cursor IDE client workflow not executed (scripted MCP only) |

## Not claimed

- Prompt-injection immunity
- L2/L3 agent productivity gains
- Universal CAP compiler compatibility
- Pair-level correlation incrementality
- File-scoped React/Roslyn incrementality
