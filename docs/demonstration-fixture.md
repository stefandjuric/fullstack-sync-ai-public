# Demonstration fixture

## Choice

**Primary public demonstration candidate:** `fixtures/valid-project`

Selected because it is the release-export policy `bestPublicDemoFixtureCandidate`, is synthetic, allowlisted, finishes with **zero** contract findings, and was used in F11.6 clean-environment onboarding.

| Alternative | When to use |
| --- | --- |
| `examples/minimal-react-openapi` | Smaller React + OpenAPI walkthrough |
| `examples/react-nestjs-tanstack` | NestJS + TanStack cross-layer demo |
| `fixtures/react-aspnet-preview` | ASP.NET / optional Roslyn demo (not required for primary demo) |

No large new demonstration application is introduced in F12. Target application execution is **not** required.

## Fixture overview

Synthetic React + TypeScript frontend with a local OpenAPI 3.x JSON contract.

Layout (simplified):

```text
fixtures/valid-project/
  fssync.config.json
  openapi.json
  apps/web/
    tsconfig.json
    src/
      api.ts
      routes.ts
      types.ts
      components/
      api.test.ts          # decoy — excluded from contract scan
```

Decoy calls under test/dist/generated/node_modules patterns must remain invisible to the contract scanner.

## Supported stack (this fixture)

- React + TypeScript (`.ts` / `.tsx`)
- Local OpenAPI 3.x JSON
- No NestJS / ASP.NET backend root required for the basic demo

## Reproducible setup

Using an installed preview package (recommended for external-style verification):

```bash
# copy fixture to a disposable directory if desired
cp -R /path/to/repo/fixtures/valid-project /tmp/fssync-demo
cd /tmp/fssync-preview-install   # where the tarball was installed

./node_modules/.bin/fssync doctor --project /tmp/fssync-demo
./node_modules/.bin/fssync scan --project /tmp/fssync-demo
./node_modules/.bin/fssync refresh --project /tmp/fssync-demo
./node_modules/.bin/fssync status --project /tmp/fssync-demo --format json
./node_modules/.bin/fssync impact --project /tmp/fssync-demo --operation "GET /api/users"
```

From a monorepo checkout after `pnpm build`:

```bash
pnpm fssync -- doctor --project fixtures/valid-project
pnpm fssync -- scan --project fixtures/valid-project
pnpm fssync -- refresh --project fixtures/valid-project
pnpm fssync -- status --project fixtures/valid-project --format json
```

## Representative actual scan output

```text
FullStack Sync AI

Files scanned: 4
Calls detected: 6
Calls matched: 6
Calls unresolved: 0
Calls fully resolved: 6
Calls partially resolved: 0
Operations matched: 3
Request bodies checked: 1
Request bodies partially checked: 0
Response schemas checked: 6
Response schemas partially checked: 0
Unsupported patterns: 0
Errors: 0
Warnings: 0
Info: 0

No findings.
```

## Example MCP questions

After refresh and MCP connect (`projectPath` = absolute fixture path):

1. “Run `scan_project` and summarize findings.”
2. “Call `get_dependency_graph` and describe major node types on the first page.”
3. “Call `list_features` and return the inventory (note omittedCount if truncated).”
4. “Call `get_documentation_status` and report freshness.”
5. “Call `get_test_context` and summarize discovered tests without claiming execution.”
6. “For operation `GET /api/users`, show contract details and static impact.”

## Expected limitations

- Living Documentation / TI content on this sparse fixture may be thin or `INCOMPLETE` while lifecycle still succeeds.
- No approved requirements unless you seed them manually.
- Not an ASP.NET/Roslyn demonstration.
- Experimental planning/generation need additional persisted inputs beyond standard refresh.

## Cleanup

```bash
rm -rf /tmp/fssync-demo/.fssync
# or remove the disposable demo directory entirely
rm -rf /tmp/fssync-demo
```

Do not commit generated `.fssync/` outputs from disposable demos into the repository unless intentionally fixture-seeding (not required for this guide).
