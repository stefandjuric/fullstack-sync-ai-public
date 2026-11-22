export const HELP = `FullStack Sync AI (fssync)

Detect integration mismatches between a React/TypeScript frontend and an
OpenAPI contract. Analysis is static and read-only. Scanned projects are
not executed, installed, or modified.

Usage:
  fssync init [--project <dir>] [--force]
  fssync scan [--project <dir>] [--config <file>] [--format console|json|markdown] [--output <file>]
  fssync --help

Commands:
  init    Write fssync.config.json in the project directory
  scan    Compare frontend API calls with the OpenAPI contract

Options:
  --project   Project directory used to resolve config paths (default: cwd)
  --config    Config file path relative to the project (default: fssync.config.json)
  --format    Report format: console, json, or markdown
  --output    Also write the report to this path, relative to the project
  --force     Overwrite an existing config during init
  --help, -h  Show this help

Exit codes:
  0  Scan finished with no error findings, or help/init succeeded
  1  Scan finished with one or more error findings
  2  Usage, configuration, OpenAPI, or I/O failure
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
