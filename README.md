# FullStack Sync AI

Local, static Application Intelligence for **React/TypeScript** frontends and local **OpenAPI 3.x JSON** contracts, with optional **ASP.NET Core** observations.

**Status:** Public alpha candidate `0.1.0-alpha.1` (public alpha candidate; Decision J authorized for verified artifacts).  
**License:** Apache-2.0  
**Verified platform:** Linux x86_64  
**MCP:** 19 production tools over stdio (`fssync-mcp`)  
**Controlled execution:** DISABLED_FOR_PUBLIC_ALPHA

> This README belongs to the **sanitized public-release candidate**. It is not authorization to publish.

## Install (after publication)

```bash
npm install fullstack-sync-ai@alpha
npx fssync --version
# expect 0.1.0-alpha.1
```

Until publication, use only an authorized local tarball and verify SHA-256.

## Quick start

```bash
fssync init --project /absolute/path/to/app
fssync doctor --project /absolute/path/to/app
fssync scan --project /absolute/path/to/app
fssync refresh --project /absolute/path/to/app
fssync status --project /absolute/path/to/app --format json
```

Cursor MCP (project-local `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp",
      "args": []
    }
  }
}
```

## Documentation

- [docs/quickstart.md](docs/quickstart.md)
- [docs/cli-reference.md](docs/cli-reference.md)
- [docs/mcp-integration.md](docs/mcp-integration.md)
- [SECURITY.md](SECURITY.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [CHANGELOG.md](CHANGELOG.md)

## Known limitations

- Linux x86_64 is the verified platform; other OS behavior is unverified.
- Planning/generation tools are experimental.
- Roslyn ASP.NET support requires a local source-build of `tools/csharp-analyzer` (.NET SDK ≥ 8) or `FSSYNC_CSHARP_ANALYZER`.
- Do not treat static impact as a runtime breakage prediction.
- MCP clients may send tool results to external model providers.

## License

Apache-2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---


## Repository notes

Public releases are published from a sanitized export without the private development Git history.
Synthetic fixtures under `fixtures/` are for regression and demos.

## Copyright

Copyright 2026 Stefan Đurić. Licensed under Apache-2.0.
