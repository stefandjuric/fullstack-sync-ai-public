export const CLI_VERSION = '0.1.0-preview.1';

export const HELP = `FullStack Sync AI (fssync / fullstack-sync-ai) v${CLI_VERSION}

Local-first Application Intelligence for React/TypeScript, ASP.NET Core, and
OpenAPI. Analysis is static and read-only. Scanned projects are never executed,
installed, or modified. Controlled target execution remains DISABLED_FOR_PUBLIC_ALPHA.

Usage:
  fssync init [--project <dir>] [--config <file>] [--dry-run] [--json] [--force]
  fssync doctor [--project <dir>] [--config <file>] [--format console|json] [--debug]
  fssync scan [--project <dir>] [--config <file>] [--format console|json|markdown] [--output <file>]
  fssync status [--project <dir>] [--config <file>] [--format console|json]
  fssync refresh [--project <dir>] [--config <file>] [--force] [--format console|json]
  fssync intelligence discover [--project <dir>] [--config <file>] [--intelligence-config <file>] [--enable-discovery] [--format console|json]
  fssync intelligence status [--project <dir>] [--config <file>] [--format console|json]
  fssync intelligence import --provider sarif|sap-csn|sap-odata --artifact <path> [--artifact ...] [--correlate] [--project <dir>] [--format console|json]
  fssync intelligence refresh [--dry-run] [--force] [--provider <id>]... [--sarif <path>]... [--csn <path>] [--odata <path>]... [--skip-correlation|--correlate] [--enable-discovery] [--project <dir>] [--format console|json]
  fssync intelligence correlate [--project <dir>] [--config <file>] [--format console|json]
  fssync intelligence handlers [--dry-run] [--project <dir>] [--config <file>] [--format console|json]
  fssync intelligence acquire-sap-docs --authorize-snapshot --sap-mcp-dir <dir> [--queries <file>] [--offline] [--project <dir>] [--format console|json]
  fssync explain [<ruleId|topic>] [--format console|json]
  fssync impact (--node <id> | --operation "<METHOD /path>") [--project <dir>] [--config <file>] [--relation semantic|module|all] [--depth <n>] [--limit <n>] [--format console|json]
  fssync mcp [--experimental-tools]
  fssync --help | --version

Commands:
  init          Discover React/TypeScript + OpenAPI layout and write or preview fssync.config.json
  doctor        Verify Node.js, config, frontend root, OpenAPI parsing, and MCP readiness
  scan          Compare frontend API calls with the local OpenAPI 3.x JSON contract
  status        Inspect Living Documentation / Test Intelligence artifact availability (no analyzers)
  refresh       Generate or refresh documentation + Test Intelligence artifacts for MCP
  intelligence  Passive SARIF / CSN / OData discover/import/status/refresh/correlate; static CAP handlers; optional SAP docs SNAPSHOT acquire
  explain       Explain finding rule IDs, UNRESOLVED_CALL boundaries, supported stack, and exit codes
  impact        Inspect static dependents of a graph node or API operation (reachability != runtime breakage)
  mcp           Start the local MCP stdio server (nineteen production tools; passive over persisted artifacts)

Options:
  --project <dir>           Project root used to resolve relative paths (default: cwd)
  --config <file>           Config path relative to --project (default: fssync.config.json)
  --format <fmt>            Output format: console, json, or markdown (scan only for markdown)
  --output <file>           Write scan report under --project (absolute/traversal escapes rejected)
  --dry-run                 Preview init discovery and generated config without writing files
  --json                    Shorthand for --format json
  --force                   Allow init overwrite, force docs/TI refresh, or force intelligence reimport
  --debug                   Include extended diagnostic details in doctor output
  --provider <id>           Intelligence provider: sarif, sap-csn, or sap-odata (repeatable on refresh)
  --artifact <path>         Explicit intelligence import path relative to --project (repeatable)
  --sarif <path>            Explicit SARIF path for intelligence refresh (repeatable)
  --csn <path>              Explicit CSN path for intelligence refresh
  --odata <path>            Explicit OData metadata path for intelligence refresh (repeatable)
  --correlate               Persist correlation after import, or force correlation on refresh
  --skip-correlation        Skip correlation during intelligence refresh
  --enable-discovery        Allow bounded automatic provider candidate discovery (never auto-imports)
  --intelligence-config <f> Optional provider path file (default: fssync.intelligence.json)
  --authorize-snapshot      Explicit authorization for SAP CAP docs SNAPSHOT acquisition
  --sap-mcp-dir <dir>       Provisioned @cap-js/mcp-server directory (never auto-installed)
  --queries <file>          JSON query list for acquire-sap-docs (defaults to CAP topic set)
  --offline                 Pass CDS_MCP_OFFLINE during SNAPSHOT acquisition (measure separately)
  --node <id>               Exact dependency graph node id for impact
  --operation <op>          API operation seed for impact (for example "GET /api/orders")
  --relation <rel>          Impact walk relation: semantic, module, or all (default: all)
  --depth <n>               Maximum impact traversal depth (default: 5)
  --limit <n>               Maximum impacted nodes returned (default: 50)
  --experimental-tools      Opt-in flag for \`fssync mcp\` to register experimental task tools
  --help, -h                Show this help
  --version, -v             Show version

Typical workflow:
  fssync init --project <dir>
  fssync doctor --project <dir>
  fssync refresh --project <dir>
  fssync status --project <dir>
  fssync intelligence discover --project <dir> --enable-discovery
  fssync intelligence import --project <dir> --provider sap-odata --artifact odata/a.xml --artifact odata/b.xml
  fssync intelligence refresh --project <dir> --dry-run
  fssync intelligence refresh --project <dir>
  fssync mcp

Artifact defaults (under --project):
  .fssync/documentation/current.json
  .fssync/test-intelligence/current.json
  .fssync/intelligence/providers/{sarif,sap-csn,sap-odata,correlation,sap-cap-docs,sap-cap-handlers}/

Exit codes:
  0  Command succeeded with zero error findings (or status/refresh/explain success)
  1  Scan finished with one or more confirmed error findings, or refresh partial failure
  2  Usage, configuration, OpenAPI, discovery ambiguity, doctor failure, or I/O error
`;

export const DEFAULT_CONFIG = `{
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
`;
