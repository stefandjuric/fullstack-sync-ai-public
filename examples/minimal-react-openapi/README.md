# Minimal React + OpenAPI Example Project

This small synthetic project demonstrates the complete FullStack Sync AI developer-preview workflow.

## Files

- `openapi.json` — OpenAPI 3.0.3 contract (`GET /api/books`, `POST /api/books` requiring `title` and `author`).
- `src/BooksPage.tsx` — React + TypeScript caller with one valid `GET /api/books` call and one clean `POST /api/books` call.
- `fssync.config.json` — Checked-in configuration referencing the JSON Schema.

## Try the Workflow

From a disposable copy of this directory (with the local preview tarball installed):

```bash
# 1. Preview discovery
npx fullstack-sync-ai init --project . --dry-run

# 2. Check prerequisites
npx fullstack-sync-ai doctor --project .

# 3. Scan (passes with 0 errors)
npx fullstack-sync-ai scan --project .

# 4. Inspect static blast radius of GET /api/books
npx fullstack-sync-ai impact --project . --operation "GET /api/books"

# 5. Optional Application Intelligence artifacts for MCP docs/TI tools
npx fullstack-sync-ai refresh --project .
npx fullstack-sync-ai status --project .

# 6. Introduce a mismatch (remove `author` from POST /api/books in src/BooksPage.tsx),
#    re-run `scan` (reports MISSING_REQUIRED_REQUEST_FIELD, exit code 1),
#    run `explain MISSING_REQUIRED_REQUEST_FIELD`, restore `author`, and re-scan (exit code 0).
```

See also [docs/cli-artifact-lifecycle.md](../../docs/cli-artifact-lifecycle.md) and [docs/quickstart.md](../../docs/quickstart.md).

