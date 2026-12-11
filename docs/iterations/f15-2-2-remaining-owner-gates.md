# F15.2.2 — Remaining owner gates

Publication eligibility remains **`NOT_READY_FOR_PUBLICATION`**. Engineering preparation can complete without clearing these gates.

## Required owner decisions

| Gate | Decision needed | Status |
| --- | --- | --- |
| H — Version selection | Approve proposed public version **`0.2.0-alpha.1`** vs keep `0.1.0-alpha.*` / preview stamp | DEFERRED — owner deferred next public npm release until comprehensive SAP CAP Enterprise Intelligence is implemented/evaluated (`0.2.0-alpha.1` remains a future target only) |
| Publication authorization | Authorize final public release after RC review | DEFERRED with version selection (eligibility remains `NOT_READY_FOR_PUBLICATION`) |
| npm login / publish | Interactive `npm publish` for `fullstack-sync-ai@0.2.0-alpha.1` (or chosen version) | PENDING — not performed |
| Release tag | Create annotated GitHub prerelease tag | PENDING — not performed |
| `main` merge | Release-oriented main update | PENDING — not performed |
| Cursor IDE validation | Execute `docs/integrations/cursor-intelligence-validation.md` and record evidence | PENDING |
| Independent pilot | Run `docs/launch/f15-2-2-independent-pilot-protocol.md` with a non-author participant | PENDING |
| Export review sign-off | Acknowledge reconciled heuristic findings (0 blocking; audit noise retained) | PENDING |
| Public history rewrite | Only if a genuine secret is later found in public history — **do not rewrite without explicit authorization** | NOT INDICATED |

## Explicitly out of this iteration

- Deeper SAP/CAP features
- L2/L3 agent productivity experiments
- Enabling controlled target execution
- Claiming Cursor or pilot completion without independent evidence

## Engineering stop line

Stop before final release publication. Feature branch may merge to public `develop` after engineering gates; that does **not** authorize npm/`main`/tag publication.
