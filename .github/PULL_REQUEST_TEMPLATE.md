## Summary

<!-- 1–3 bullets: why this change exists -->

## Type of change

- [ ] Feature (`feature/*`)
- [ ] Fix (`fix/*`)
- [ ] Docs / research transparency
- [ ] Experimental (defaults unchanged)
- [ ] CI / tooling

## Compatibility checklist

- [ ] Production MCP inventory remains **19** tools (unless this PR explicitly changes and documents the inventory)
- [ ] Graph schema remains **1.1.0** (or documents a schema bump ADR)
- [ ] BM25 index remains **1.1.0** (or documents a version bump)
- [ ] Compact / experimental modes remain **opt-in** unless intentionally promoted
- [ ] Controlled target execution remains disabled by default
- [ ] No secrets, private app source, or personal filesystem paths added

## Test plan

- [ ] `pnpm build`
- [ ] `pnpm build:csharp-analyzer` (when ASP.NET / docs accuracy / Roslyn paths touched)
- [ ] `pnpm typecheck`
- [ ] `pnpm test` (or focused Vitest filters + rationale)
- [ ] Fixture / no-execute checks if scanners touched

## Notes for reviewers

<!-- Risk, rollout, follow-ups -->
