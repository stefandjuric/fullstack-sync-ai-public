# F13.4a — Public alpha release preparation

**Date:** 2026-12-06  
**Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`  
**Verdict:** `PUBLIC_CANDIDATE_PREPARED_PENDING_OWNER_J`  
**Publication authorized?** **No**  
**Not legal clearance.**

Private limited-pilot package SHA `029d596a…7866` remains pilot-only. This iteration prepares a **separate** public candidate `0.1.0-alpha.1`.

Related: [f13-4a-public-release-evaluation.json](f13-4a-public-release-evaluation.json), [../launch/public-launch-tracker.json](../launch/public-launch-tracker.json), [../launch/public-alpha-release-notes.md](../launch/public-alpha-release-notes.md).

---

## Phase A — Public distribution blockers

| Topic | Finding | Classification |
| --- | --- | --- |
| Adapted/copied source provenance | No cleared snippet inventory beyond declared deps; owner B confirmed first-party product | **Unresolved material rights** (not waived); publication needs owner acceptance that first-party tree is clear enough for public alpha |
| Transitive dependency licensing | Direct deps Apache-2.0/MIT; sampled transitive (`@modelcontextprotocol/core`, `@ts-morph/common`, `code-block-writer`) Apache-2.0/MIT | **Documented residual / incomplete SBOM** — optional improvement, not auto-block if owner accepts sample depth |
| Attribution / NOTICE | Public candidate NOTICE proposes `Copyright 2026 Stefan Djuric` + runtime attribution | **Owner must confirm** exact copyright string |
| Contributor inbound terms | Recommend **DCO 1.1** (`git commit -s`) for public alpha; applied in isolated `CONTRIBUTING.md` | **Owner must confirm** DCO vs CLA vs inbound=outbound |
| Residual private references in source export | Intentional detector/policy marker strings remain in release-export tooling/tests/docs inside sanitized source; **absent from npm tarball** | **Owner accept for public git** or require further redaction before push |
| Independent pilot exit | Contacted **0**; completed evaluations **0**; F13.3 exit not met | Propose **defer until after public alpha** — requires **explicit owner decision** |
| Decision J | Still **NOT AUTHORIZED** | **Confirmed blocking** for any publish/visibility/announcement |

### Recommended DCO policy (lightweight)

Use Developer Certificate of Origin 1.1 with Signed-off-by trailers. No CLA for alpha. Owner confirms at J.

### Pilot deferral (proposal only)

> Independent evaluation is deferred until after public alpha launch. The F13.3 exit criterion (≥1 completed independent evaluation) has **not** been met and is explicitly waived or postponed only by owner Decision J addendum.

Do not fabricate pilot results.

---

## Phase B — Account / namespace readiness (read-only)

| Check | Result |
| --- | --- |
| `gh` CLI | Available |
| GitHub auth | Logged in as **`stefandjuric`** |
| Existing repo | **`stefandjuric/fullstack-sync-ai`** exists and is **private** — must **not** be made public; must **not** export its history |
| Org `fullstack-sync-ai` | Not found / inaccessible (`admin:org` scope missing for org APIs) |
| Proposed public repo | **`https://github.com/stefandjuric/fullstack-sync-ai-public`** (new empty public repo) |
| npm CLI | Available |
| npm auth | **Not logged in** (`npm whoami` → ENEEDAUTH) |
| npm name `fullstack-sync-ai` | Registry **404** (unpublished; not a reservation) |

### Owner commands (auth / setup only — do not publish yet)

```bash
# GitHub (already authenticated as stefandjuric). Optional org scope if creating an org:
gh auth refresh -h github.com -s admin:org

# npm login (required before any publish):
npm login
npm whoami

# Create NEW public repo WITHOUT pushing private history (example):
gh repo create stefandjuric/fullstack-sync-ai-public --public --description "FullStack Sync AI — local React/OpenAPI Application Intelligence" --confirm
```

---

## Phase C — Isolated public source candidate

| Field | Value |
| --- | --- |
| Path | `.local/public-release/source` |
| Files | 650 |
| contentManifestSha256 | `90af363a6ff71cb8ca84e1492a5d934e423ce72701d58a915ddc7e167111677d` |
| Git history | **None** (copy of sanitized export + public overlays) |
| Prepared | README, LICENSE, NOTICE, THIRD_PARTY_NOTICES, CONTRIBUTING (DCO), SECURITY, CHANGELOG, issue templates, minimal CI |

Private workspace visibility unchanged. Original `.git` not copied.

---

## Phase D — Public npm candidate

| Field | Value |
| --- | --- |
| Path | `.local/public-release/npm/fullstack-sync-ai-0.1.0-alpha.1.tgz` |
| SHA-256 | `77566e3b1358b589e51f4a49e117e7e4c24e2c070664fd2eb5fc3d3def017ba4` |
| Bytes / entries | 693427 / 434 |
| Version | `0.1.0-alpha.1` |
| `private` | `false` (isolated candidate only) |
| Dist-tag | `alpha` (not `latest`) |
| Packer | `.local/public-release/pack-public-alpha.mjs` |

### Installed-package verification (disposable `/tmp`, `--ignore-scripts`)

| Check | Result |
| --- | --- |
| `fssync --version` | `0.1.0-alpha.1` |
| CLI commands | 8 (`init`…`mcp`) |
| MCP `tools/list` | 19 |
| Passive `get_documentation_status` | Returned result |
| V26 absolute `--output` | Exit 2; no outside write |
| `test-execution/execute.js` | Absent |
| LICENSE/NOTICE/THIRD_PARTY | Present |
| Runtime deps | Resolved from registry |
| Private marker paths in tarball | None |

Roslyn: npm package still **source-build-only**; public source tree includes `tools/csharp-analyzer` sources for consumers who clone git. DLL not shipped in npm.

Private workspace `package.json` remains `private: true`.

---

## Phase E — Launch preparation

Prepared:

- [../launch/public-launch-tracker.json](../launch/public-launch-tracker.json) — all platforms **unpublished**
- [../launch/public-alpha-release-notes.md](../launch/public-alpha-release-notes.md)
- MCP Registry: requires published npm package + server entry; metadata draft below; **not submitted**

### Proposed MCP server metadata (draft)

```json
{
  "name": "io.github.stefandjuric/fullstack-sync-ai",
  "description": "Local static Application Intelligence for React/TypeScript + OpenAPI (19 tools). Controlled execution disabled.",
  "repository": { "url": "https://github.com/stefandjuric/fullstack-sync-ai-public", "source": "github" },
  "version": "0.1.0-alpha.1",
  "packages": [
    {
      "registry_name": "npm",
      "name": "fullstack-sync-ai",
      "version": "0.1.0-alpha.1",
      "package_arguments": [],
      "environment_variables": [],
      "runtime_hint": "npx",
      "runtime_arguments": ["-y", "fullstack-sync-ai@alpha", "mcp"]
    }
  ]
}
```

Exact registry schema may differ at submission time — re-validate against Official MCP Registry docs before publish.

### Exact publication commands (owner-only; do not run until J)

```bash
# 1) Confirm checksums
sha256sum .local/public-release/npm/fullstack-sync-ai-0.1.0-alpha.1.tgz
# expect 77566e3b1358b589e51f4a49e117e7e4c24e2c070664fd2eb5fc3d3def017ba4

# 2) Create empty public repo (no private history), then init from sanitized source
mkdir -p /tmp/fssync-public-git && cd /tmp/fssync-public-git
cp -a /path/to/fullstack-sync-ai/.local/public-release/source/. .
git init
git add .
git commit -s -m "Initial public alpha import of FullStack Sync AI 0.1.0-alpha.1"
gh repo create stefandjuric/fullstack-sync-ai-public --public --source=. --remote=origin --push

# 3) npm publish with alpha tag (NOT latest)
npm login
cd /tmp/fssync-npm-publish && tar -xzf /path/to/fullstack-sync-ai-0.1.0-alpha.1.tgz
cd package && npm publish --tag alpha --access public

# 4) GitHub prerelease
gh release create v0.1.0-alpha.1 --prerelease --title "v0.1.0-alpha.1" --notes-file docs/launch/public-alpha-release-notes.md \
  /path/to/fullstack-sync-ai-0.1.0-alpha.1.tgz

# 5) Only then: MCP registries / community announcements per launch tracker
```

---

## Final owner authorization checklist (Decision J+)

- [ ] Confirm NOTICE copyright string (`Copyright 2026 Stefan Djuric` or replacement)
- [ ] Confirm DCO inbound policy for public contributions
- [ ] Accept residual detector markers in public **source** export **or** require redaction before git push
- [ ] Explicitly **defer** F13.3 independent-evaluation exit criterion until after public alpha **or** require ≥1 evaluation first
- [ ] Accept sampled transitive license depth / optional SBOM deferral for alpha
- [ ] Approve proposed public repo name `stefandjuric/fullstack-sync-ai-public` (or alternate) — **without** making the private repo public
- [ ] Approve npm publish of `fullstack-sync-ai@0.1.0-alpha.1` with dist-tag **`alpha`** only
- [ ] Authorize GitHub prerelease + tracker announcements
- [ ] Sign Decision **J** (public publication AUTHORIZED) with the exact step list above

Until all boxes are checked, status remains **NOT_READY_FOR_PUBLICATION**.

---

## Constraints honored

No product features; no campaign reruns; no target app execution; no private repo visibility change; no private history export; no public repo creation; no remote push; no npm/MCP publish; no announcements; private workspace protected; stop for architect/owner review.
