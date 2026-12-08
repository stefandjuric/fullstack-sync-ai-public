# FullStack Sync AI `0.1.0-alpha.1` — public alpha release notes (draft)

**Status:** Draft only. Not published. Owner Decision **J** is still required before any public post, npm publish, or repository creation.

## Summary

FullStack Sync AI is a local, static Application Intelligence toolkit for React/TypeScript frontends paired with a local OpenAPI 3.x JSON contract. Optional ASP.NET Core observations use a source-built Roslyn analyzer. The product exposes eight CLI commands and nineteen MCP tools over stdio.

## Install (after authorization + publish)

```bash
npm install fullstack-sync-ai@alpha
npx fssync --version
# 0.1.0-alpha.1
```

Pinned local candidate (pre-publish verification):

```text
.local/public-release/npm/fullstack-sync-ai-0.1.0-alpha.1.tgz
SHA-256: 77566e3b1358b589e51f4a49e117e7e4c24e2c070664fd2eb5fc3d3def017ba4
```

## Highlights

- Contract scan, doctor/init lifecycle, refresh/status for Living Documentation + Test Intelligence
- Dependency graph and static change impact
- Cursor-friendly MCP server (`fssync-mcp`) with 19 production tools
- Apache-2.0 license with NOTICE / THIRD_PARTY_NOTICES
- Linux x86_64 verified installation path
- Controlled target execution disabled for public alpha

## Known limitations

- Platforms other than Linux x86_64 are not claimed verified
- Planning/generation MCP tools remain experimental
- Roslyn ASP.NET mode requires .NET SDK ≥ 8 and a local analyzer build (DLL not in the npm package)
- Static impact is reachability evidence, not a runtime breakage prediction
- MCP hosts may send tool output to external model providers
- Independent developer pilot exit criterion was **not** met before this preparation (0 completed evaluations); owner may defer pilot until after public alpha

## Feedback

Prefer GitHub issues on the public repository (once created). Do not paste secrets or `.env` contents. Security reports: see SECURITY.md.

## Repository / package URLs (proposed)

- Source: `https://github.com/stefandjuric/fullstack-sync-ai-public` (new public repo; do not flip the existing private repo to public)
- npm: `https://www.npmjs.com/package/fullstack-sync-ai` (tag `alpha`)
