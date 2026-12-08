# F13.1 — Owner decision package

**Purpose:** Evidence-backed package for F13.2 owner approval. Not legal clearance. Not publication authorization.

**Product:** FullStack Sync AI  
**Target label:** `v0.1.0-alpha`  
**Current candidate:** `0.1.0-preview.1` — `private: true`, `UNLICENSED`  
**Preview tarball (F13.1-era; superseded in F13.2):** `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`  
**F13.1 SHA-256 (pre-V26 pack; do not use as final RC):** `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4`  
**F13.2 SHA-256 (superseded):** `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e`  
**F13.2b SHA-256 (current internal RC):** `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`  
**License:** Apache-2.0 applied (Decision A); `private: true`  
**Public readiness:** `NOT_READY_FOR_PUBLICATION`

## What F13.1 completed (technical)

1. Reconciled remaining publication blockers into technical / safety / owner / accepted classes.
2. Investigated and **hardened V26** scan report output path containment.
3. Verified npm package name `fullstack-sync-ai` is currently **unpublished** (registry 404).
4. Updated public docs for hardened path policy.
5. Prepared this owner package + frozen verification evidence.

## What remains owner-only

Use [docs/owner-release-decision-checklist.md](../owner-release-decision-checklist.md) and [tools/release-export/license-decision-checklist.md](../../tools/release-export/license-decision-checklist.md).

Critical open gates:

| Gate | Why it still blocks publication |
| --- | --- |
| License selection + LICENSE file | Preview remains `UNLICENSED` |
| Heuristic acknowledgement | Export heuristics do not prove absence of secrets |
| Residual private-reference acceptance | Detector/tests intentionally retain markers; historical evidence stays private-repo |
| Publication authorization | Visibility, npm publish, outreach |
| Roslyn redistribution policy | Source-build prerequisite unless owner authorizes binaries |

## Technical evidence summary

| Area | Result |
| --- | --- |
| CLI surface | 8 commands unchanged |
| MCP surface | 19 production tools unchanged |
| Controlled execution | DISABLED_FOR_PUBLIC_ALPHA |
| Planning/generation | EXPERIMENTAL messaging preserved |
| Clean-env install (F11.6) | Verified Linux; PARTIAL Docker vs host Roslyn split |
| Public docs (F12) | D01–D36 PASS |
| V26 (F13.1) | Hardened + tested |
| npm name | `fullstack-sync-ai` → 404 (available / unpublished) |

## Recommended owner decisions for F13.2

1. Approve or reject Apache-2.0 (or alternate) license.
2. Sign heuristic acknowledgement.
3. Accept mitigated private-reference residual risk **or** request more redaction.
4. Confirm hardened `--output` policy is acceptable.
5. Confirm Linux-only verified claims for alpha messaging.
6. Authorize or defer F13.3 independent pilot contact.
7. Do **not** authorize F13.4 public launch until 1–5 clear.

## Explicit non-actions in F13.1

- No LICENSE added
- No `private: true` removal
- No npm publish
- No remote visibility change
- No external outreach / pilot contact
- No new product intelligence capabilities
