# FullStack Sync AI

FullStack Sync AI (`fssync`) finds mismatches between a React/TypeScript frontend and an OpenAPI 3.x contract. The first version is a local, deterministic, read-only scanner. It does not modify the project it scans, execute that project's code, call an AI service, or require a database.

The first real-world target is Synprivx, a React + ASP.NET Core application. This repository is the scanner, not Synprivx itself.

## Requirements

- Node.js 22 or newer (Node.js 24 LTS is the development target)
- pnpm 12

TypeScript is pinned to 5.9, the current stable release that the ESLint tooling in this repo accepts.

## Install and build

```bash
pnpm install
pnpm build
pnpm test
```

Run the CLI from the built bundle:

```bash
node apps/cli/dist/main.js --help
# or, after pnpm install && pnpm build:
pnpm fssync --help
```

## Scan a project

Create `fssync.config.json` in the project you want to scan:

```bash
node apps/cli/dist/main.js init --project /path/to/your-app
```

A new config looks like this:

```json
{
  "frontend": {
    "root": "./apps/web",
    "tsconfig": "./apps/web/tsconfig.json"
  },
  "backend": {
    "openapi": "./openapi.json"
  },
  "output": {
    "format": "console",
    "path": "./fssync-report.json"
  }
}
```

Paths are resolved from `--project` (the current directory when the flag is omitted). The config file is JSON only. The scanner does not import TypeScript or JavaScript config modules.

```bash
node apps/cli/dist/main.js scan --project /path/to/your-app
node apps/cli/dist/main.js scan --project /path/to/your-app --format json
node apps/cli/dist/main.js scan --project /path/to/your-app --format markdown
```

`--format` overrides `output.format`. Stdout receives the selected format. When `output.path` or `--output` is set, a file is written as well. A console scan whose path ends in `.json` writes a JSON artifact, which matches the sample config.

Exit codes:

| Code | Meaning                                             |
| ---- | --------------------------------------------------- |
| 0    | Help, init, or a scan with no error findings        |
| 1    | Scan finished and reported at least one error       |
| 2    | Bad usage, config, OpenAPI document, or I/O failure |

Warnings, including `UNRESOLVED_CALL`, do not by themselves change the exit code to 1.

## MCP server

`fssync-mcp` exposes the same scanner to a local MCP client over stdin and stdout. It does not write a report, modify the project, or call an AI provider. The client that connects, including Cursor, can still send findings to its own model provider.

```bash
pnpm build
node apps/mcp-server/dist/main.js
```

Copy `.cursor/mcp.example.json` to `.cursor/mcp.json` and replace the placeholder with the absolute path of `apps/mcp-server/dist/main.js`. The real file is gitignored. Cursor must be reloaded before it sees a new MCP file. Tool list, trust limits, and that reload step are in [docs/mcp-integration.md](docs/mcp-integration.md).

The checked-in fixtures can be scanned directly:

```bash
node apps/cli/dist/main.js scan --project fixtures/valid-project --format console --output /tmp/fssync-valid.json
node apps/cli/dist/main.js scan --project fixtures/broken-project --format markdown --output /tmp/fssync-broken.md
```

The valid fixture prints:

```text
FullStack Sync AI

Files scanned: 4
Calls detected: 6
Calls matched: 6
Calls unresolved: 0
Errors: 0
Warnings: 0
Info: 0

No findings.
```

A broken call is reported with the evidence the rule used. This is the actual `HTTP_METHOD_MISMATCH` finding from `fixtures/broken-project`:

```text
ERROR HTTP_METHOD_MISMATCH
  apps/web/src/wrong-method.ts:4:9
  DELETE is not documented for /api/content/{slug}.
  Expected: GET | POST /api/content/{slug}
  Observed: DELETE /api/content/{slug}
  Confidence: medium
  Evidence: HTTP method taken from axios.delete(); URL pattern /api/content/{slug}
  Next: Use a documented HTTP method, or add this method to the OpenAPI operation.
```

## What the scanner checks

Detected calls:

- `fetch()` and `window.fetch` / `globalThis.fetch`
- `axios.get/post/put/patch/delete/head/options/request` and `axios({ ... })`
- `axios.create({ baseURL })` when `baseURL` is a static string
- A local function or object method whose body passes a parameter straight through to one of those calls

URL forms that can be checked:

- String literals
- Template literals. `${name}` and property access on a widened `string` are one path parameter. A finite string-literal union or `as const` object expands into separate routes, up to 32 alternatives
- `const` string constants, including imports from other scanned files
- String concatenation of those forms

Path matching treats `/api/content/${slug}` as `/api/content/{slug}`. A concrete segment such as `/api/content/hello` also matches `{slug}`.

Rules:

| Rule                             | Severity         | When it is reported                                                                         |
| -------------------------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| `ENDPOINT_NOT_FOUND`             | error            | A fully static path matches no OpenAPI path                                                 |
| `HTTP_METHOD_MISMATCH`           | error            | The path matches, the method does not                                                       |
| `MISSING_REQUIRED_REQUEST_FIELD` | error            | A closed object literal, or a missing body, omits a required field                          |
| `UNKNOWN_REQUEST_FIELD`          | error            | The payload has a field that is not in the schema and `additionalProperties` is `false`     |
| `INVALID_ENUM_VALUE`             | error or warning | A literal is outside the enum. A wider union that still contains a valid value is a warning |
| `REQUEST_FIELD_TYPE_MISMATCH`    | error or warning | A request field's type is incompatible with the schema. Nullability is a warning            |
| `NESTED_REQUEST_FIELD_MISMATCH`  | error or warning | A nested request property is incompatible                                                   |
| `REQUEST_ARRAY_ITEM_MISMATCH`    | error or warning | An array item type is incompatible                                                          |
| `RESPONSE_TYPE_MISMATCH`         | error or warning | A statically visible response type disagrees with the 2xx schema                            |
| `UNRESOLVED_CALL`                | warning          | The URL or method is too dynamic to check without guessing                                  |

Every finding includes the rule id, severity, description, file, line, column, expected contract, observed usage, confidence, evidence, and a next step.

## Known limitations

These are unsupported. The scanner reports `UNRESOLVED_CALL` or skips the call. It does not guess.

- Computed URLs built by function calls, `new`, or tagged templates. A conditional is expanded only when every branch is a finite static string or HTTP method. A widened `string`, including a non-string `const` or `let`, stays one `{name}` slot
- Dynamic `baseURL` values
- HTTP clients other than `fetch` and `axios` (no `ky`, `got`, Angular `HttpClient`, or hand-rolled clients unless they are a simple pass-through to `fetch` or `axios`)
- Class methods and wrappers defined outside the frontend root
- OpenAPI YAML, OpenAPI 2.0, and any `$ref` that is not a local `#/` JSON pointer
- Remote documents and `server` base paths. Frontend paths are matched against `paths` keys after stripping an absolute origin
- A request or response node whose TypeScript type is `any` or `unknown` is incomplete coverage, not a mismatch
- `additionalProperties` left unspecified. The OpenAPI default allows extra properties, so unknown fields are reported only when the schema sets `additionalProperties: false`
- Partial response types. If the TypeScript type cannot be read, no type-mismatch finding is emitted, and the call is not described as type-compatible
- TypeScript `enum` declarations. String-literal unions are compared; `enum` types are not fully expanded
- Query and header parameters are not checked for presence. Header values are never copied into the report
- `.js` and `.jsx` files are not scanned

Ignored by default, even if an include pattern is broad: `node_modules`, `dist`, `build`, `coverage`, `.next`, `out`, `generated`, `fixtures`, `__fixtures__`, dot directories, `*.test.ts(x)`, `*.spec.ts(x)`, and `*.d.ts`.

## Layout

```text
apps/cli                  fssync command
apps/mcp-server           fssync-mcp stdio adapter
packages/openapi          OpenAPI 3.x JSON parser
packages/react-analyzer   ts-morph API-call extraction
packages/core             config, comparison, scan orchestration
packages/reporter         console, JSON, and Markdown
fixtures/valid-project    calls that match the contract
fixtures/broken-project   one deliberate failure per rule
```

See [docs/architecture.md](docs/architecture.md), [docs/roadmap.md](docs/roadmap.md), [docs/mcp-integration.md](docs/mcp-integration.md), and [docs/report-schema.json](docs/report-schema.json).

## Safety

Scanned repositories are untrusted input.

- Source files are parsed and type-checked. They are not emitted, imported, or evaluated.
- npm scripts in the scanned project are not run.
- Shell commands found in source are not run.
- `.env` files and remote URLs are not read.
- Authorization headers and sensitive query values (`token`, `secret`, `password`, `api_key`, and similar names) are omitted from reports.
- The report is not written inside the frontend root, and it will not overwrite the config or the OpenAPI file.

A license has not been selected yet. Do not publish this repository as open source until one is added.
