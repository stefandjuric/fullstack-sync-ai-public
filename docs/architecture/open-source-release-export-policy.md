# Open Source Release Export Policy

- **Status:** Accepted for F11.2 (sanitized staging export only)
- **Policy version:** `1.0.0` (machine-readable: `tools/release-export/policy.v1.json`)
- **Export schema version:** `1.0.0`
- **Publication default:** `NOT_READY_FOR_PUBLICATION`

## Purpose

Derive a disposable, allowlist-based release candidate staging directory from the private development repository without publishing, without creating a public remote, and without mutating the source working tree (except writes under the ignored staging path).

## Non-goals

- Public GitHub repository creation or visibility changes
- npm publication
- Approved LICENSE addition
- npm publication / clean-environment install campaign (F11.6)
- User-facing CLI artifact lifecycle (deferred to F11.3)
- OpenTelemetry / runtime intelligence

## Architecture

One authoritative implementation tree. Export is **allowlist-first and fail-closed**:

1. Load versioned policy
2. Identify eligible paths under explicit allowlists
3. Classify each path
4. Record git provenance (tracked committed / tracked modified / untracked eligible / ignored)
5. Validate path safety (traversal, containment, symlinks, collisions, size, type)
6. Run bounded sensitive-content heuristics (no secret values in diagnostics)
7. Assess required workspace package closure (including `@fssync/test-execution/passive`)
8. Copy only `include=true` files into `.local/release-export/candidate`
9. Emit public + internal manifests
10. Verify staging integrity

Unknown content is never silently included.

## Classifications

| Classification | Meaning |
| --- | --- |
| `PUBLIC_SOURCE` | Product/source eligible for sanitized export |
| `PUBLIC_BUILD_INPUT` | Manifests / tsconfig / lockfile / schemas |
| `PUBLIC_TEST` | Repo tests under allowlisted test roots |
| `PUBLIC_SYNTHETIC_FIXTURE` | Explicitly allowlisted synthetic fixtures |
| `PUBLIC_DOCUMENTATION` | Explicit public doc allowlist only |
| `INTERNAL_DOCUMENTATION` | Campaign/iteration docs — excluded by default |
| `PRIVATE_EVALUATION` | Eval scripts / private campaign material |
| `PRIVATE_PROJECT_MATERIAL` | Private project markers or private derivatives |
| `GENERATED_ARTIFACT` | `dist`, caches, `.git` metadata |
| `SENSITIVE_OR_REVIEW_REQUIRED` | Credentials, binaries, oversized, unsafe types |
| `UNKNOWN` | Not on allowlist — excluded |

Markdown, JSON, and fixtures are **not** automatically public.

## Required package closure (static + passive MCP)

Must be present in the source export:

- `@fssync/openapi`, `@fssync/graph`, `@fssync/react-analyzer`, `@fssync/core`
- `@fssync/context`, `@fssync/retrieval`, `@fssync/reporter`
- `@fssync/docs`, `@fssync/test-intelligence`, `@fssync/test-execution`
- `@fssync/cli`, `@fssync/mcp-server`

`@fssync/test-execution` is included for the **passive** report interface required by MCP. Controlled execution remains **DISABLED_FOR_PUBLIC_ALPHA**. F11.5 `pack:preview` includes `/passive` and stamps `UNLICENSED` (no MIT/Apache without owner approval).

## License

No license is approved. Apache-2.0 is the preferred candidate only. Export candidates remain `NOT_READY_FOR_PUBLICATION`. See `tools/release-export/license-decision-checklist.md`.

## Maintainer interface

```bash
pnpm release:export:plan
pnpm release:export
pnpm release:export:verify
```

Staging default: `.local/release-export/candidate` (gitignored).

## Status vocabulary

`PLAN_READY` · `EXPORT_CREATED` · `EXPORT_VALIDATION_FAILED` · `REVIEW_REQUIRED` · `BLOCKED` · `NOT_READY_FOR_PUBLICATION`

A successful staging directory is **not** a release approval.
