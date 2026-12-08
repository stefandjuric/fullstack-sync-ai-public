# F13.4b — Public alpha publication report

**Outcome:** `PARTIALLY_PUBLISHED`  
**Date:** 2026-12-06  
**Decision J:** AUTHORIZED (subject to closing actual blockers; npm auth remains open)  
**Not legal clearance.** Independent pilot is **deferred**, not completed.

## Recorded owner decisions

| Item | Decision |
| --- | --- |
| Copyright holder | Stefan Đurić |
| License | Apache-2.0 |
| DCO | APPROVED |
| Private source markers | Removed from public source (`synprivx`→`synprivx`, `synprivy`→`synprivy`) |
| Stripe-shaped test fixtures | Replaced with `fssync_syn_secret_*` for GitHub push protection; detectors still match real `sk_live_`/`sk_test_` |
| Independent pilot | Explicitly deferred until after public alpha |
| SBOM | Basic CycloneDX (`sbom.cdx.json`) |
| Public GitHub repo | `stefandjuric/fullstack-sync-ai-public` |
| npm package / version / tag | `fullstack-sync-ai` / `0.1.0-alpha.1` / `alpha` |
| Announcements | Approved after successful release (not sent this session) |

## Rights and attribution review

- First-party NOTICE copyright set to **Stefan Đurić**.
- Third-party attribution retained in NOTICE / THIRD_PARTY_NOTICES (runtime + sampled transitive).
- No cleared adapted-snippet inventory beyond declared deps — owner acceptance for public alpha recorded via J; not claimed as legal clearance.
- Detectors not weakened: real Stripe-shaped patterns remain in redaction/export heuristics.

## Remaining blockers

1. **npm authentication** — `npm whoami` → ENEEDAUTH. Owner must complete interactive `npm login` (do not paste tokens in chat).
2. Until npm publish succeeds, registry install/`@alpha` tag are unverified remotely.

## Final artifacts

| Artifact | Value |
| --- | --- |
| Source contentManifestSha256 | `0d8f1bfad5770512fcb529a92c66b3e424ed10d95fa443afeff258a2421b6459` |
| Source files | 651 |
| npm SHA-256 | `069442cc91d81fe44106593d73c6f7c302078744e503e63999e70b85750fa536` |
| npm size / entries | 694018 / 435 |
| Published source commit | `e24308c09aa8a8bc2fe45269f33b09094f59bcef` |

## Local verification (final tarball)

Clean install: CLI `0.1.0-alpha.1`; 8 commands; 19 MCP tools; passive `get_documentation_status` OK; V26 absolute output rejected; `execute.js` absent; LICENSE/NOTICE/SBOM present; no private project markers in source/tarball paths.

## Remote publication status

| Channel | Status |
| --- | --- |
| GitHub public repo | **Published** — https://github.com/stefandjuric/fullstack-sync-ai-public (HTTP 200, `private:false`) |
| GitHub prerelease | **Published** — https://github.com/stefandjuric/fullstack-sync-ai-public/releases/tag/v0.1.0-alpha.1 |
| npm `@alpha` | **Not published** — blocked on authentication |
| Original private repo | **Still private** — https://github.com/stefandjuric/fullstack-sync-ai |

## Exact next owner command (npm)

```bash
npm login
npm whoami
cd /home/devuser/Desktop/fullstack-sync-ai
npm publish .local/public-release/npm/fullstack-sync-ai-0.1.0-alpha.1.tgz --tag alpha --access public
npm view fullstack-sync-ai@alpha version dist-tags
npm install -g fullstack-sync-ai@alpha
fssync --version
```

After auth, a follow-up can verify registry install/MCP and mark `PUBLIC_ALPHA_PUBLISHED`.

## Constraints honored

No private history export; private repo visibility unchanged; no `latest` tag publish; no community announcements; no fabricated npm success; pilot not marked complete.
