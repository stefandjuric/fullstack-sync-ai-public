# F13.1 — V26 output path investigation and hardening

**Verdict:** Safety defect relative to documented contract → **hardened** (fail closed under `--project`).

## Investigation answers

| Question | Finding |
| --- | --- |
| Which CLI commands accept output paths? | Only `scan` via `--output` or config `output.path`. MCP does not write scan reports. `refresh`/`status` use contained `.fssync/` paths. |
| How resolved (pre-fix)? | `path.resolve(projectRoot, output)` — absolute inputs stay absolute and escape. |
| Project root containment enforced (pre-fix)? | **No** for scan reports. **Yes** for lifecycle artifacts via `resolveUnderProject`. |
| Explicit external absolute output intentional? | **No.** Help text required relative-to-project paths. F12 classified as soft safety limitation. |
| Path traversal possible? | **Yes** pre-fix (`../` / absolute). |
| Symlink traversal possible? | **Yes** pre-fix if a project-local symlink pointed outside. |
| Unexpected overwrite? | Could overwrite arbitrary files outside the project when absolute/`..` paths were accepted (subject to prior guards against config/OpenAPI/frontend-root/`.env` basenames only). |
| Untrusted influence on destinations? | Config `output.path` and CLI `--output` are operator-controlled for that project; after harden both must resolve under `--project`. MCP inputs cannot set scan report paths. Artifact content does not choose report destinations. |
| Documented? | Help claimed relative; behavior allowed absolute — **documentation/contract mismatch**. |

## Decision

Treat as a **safety defect**, not an intentional absolute-output feature. Align implementation with help text and lifecycle containment.

## Hardening (F13.1)

- Added `resolveContainedPath` / `isPathInsideRoot` in `apps/cli/src/lifecycle/paths.ts`.
- `writeReport` uses `resolveContainedPath` before other refuse rules.
- Rejects absolute escapes, `..` traversal, null bytes, and symlink/realpath escapes through existing ancestors.
- Lifecycle `resolveUnderProject` now shares the same containment helper (including symlink checks).
- Tests: unit (lifecycle) + e2e (`cli.test.ts`).

## Residual notes

- Overwriting an existing **in-project** report file remains allowed (expected for `./fssync-report.json`).
- Absolute paths that resolve **inside** the project root remain allowed (equivalent to an absolute form of a contained path).
- `--config` absolute path policy was observed in F11.6 as invalid-JSON fail rather than path-policy; not expanded into a new product feature here beyond output/lifecycle containment.
