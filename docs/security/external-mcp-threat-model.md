# External MCP Intelligence — Security Threat Model

- **Status:** Accepted for F15-R1 research; binding for any later external MCP client work
- **Date:** 2026-12-11
- **Iteration:** F15-R1
- **Authoritative guidance reviewed:**
  - OWASP MCP Security Cheat Sheet
  - OWASP MCP Top 10 — MCP03 Tool Poisoning
  - Existing `docs/architecture/provider-security-and-trust-policy.md`
  - Existing no-execution / test-execution authorization policies

## Trust posture

Treat as **untrusted external data**:

- Tool names, descriptions, annotations, and schemas
- Server instructions / prompts
- Tool results and embedded URIs
- Resource listings and templates
- Sampling / elicitation requests
- Any content that originated from an external MCP server

Tool annotations (`readOnlyHint`, `destructiveHint`, etc.) are **hints only**, not a security boundary.

## Assets

| Asset | Why it matters |
| --- | --- |
| Local source tree and `.fssync` artifacts | Integrity of application understanding |
| Human-approved requirements | Normative business knowledge |
| Credentials / tokens | Enterprise secret material |
| Agent context window | Prompt-injection surface |
| Host process / network | Execution and exfiltration boundary |
| Customer project isolation | Cross-project / cross-tenant leakage |

## Threats and controls

| Threat | Risk | Required controls |
| --- | --- | --- |
| Malicious MCP server | Critical | Explicit allowlisted providers only; pin version; no auto-install; review before enable |
| Tool poisoning (description/schema) | Critical | Treat descriptions as data; pin reviewed tool definition hashes; reject schema drift; never execute imperative text found in descriptions |
| Prompt injection via results | High | Mark `untrustedSourceData`; prefer structured fields/ids over narrative; redact; never follow result instructions |
| Unexpected tool schema changes | High | Schema validation against pinned allowlist; fail closed on mismatch |
| Arbitrary command execution | Critical | No shell interpolation; argv arrays only; deny tools that execute shell/OS commands; research processes isolated |
| Unauthorized process creation | Critical | Default `DISABLED`; SNAPSHOT/LIVE require explicit authorization; production context path creates zero provider processes |
| Unauthorized network access | Critical | Default deny; offline mode verification; no ambient network for ordinary context |
| Credential leakage | Critical | Isolated env maps; no inheritance of broad process env; never log secrets; never pass `.env` paths |
| Token passthrough / confused deputy | Critical | Per-provider credentials; project-scoped tokens; no forwarding of fssync or unrelated cloud tokens |
| SSRF via resource URIs | High | Reject unsolicited resource fetch; allowlist URI schemes/hosts if ever authorized; no redirect following by default |
| Cross-project data leakage | High | Bind acquisition to explicit project root/id; reject foreign paths; no shared mutable caches across projects without keys |
| Cross-tenant leakage | High | No multi-tenant shared provider process with mixed credentials |
| Path traversal / symlink escape | High | Reuse existing path-safety; resolve and reject escapes before correlating file evidence |
| Unbounded responses | High | Max bytes, max items, max string lengths; truncate/reject; measure serialization cost |
| Malicious external resource references | High | Do not fetch help URLs, schemas, or attachments unless explicitly designed |
| Unexpected downloads (embeddings, models) | High | Pre-provision caches for offline; verify offline claims; block first-use downloads in production defaults |
| Supply-chain compromise | Critical | Pin versions/digests; prefer already-reviewed packages; no `npx` latest in production |
| Cache poisoning | High | Cache keys include provider version, tool schema hash, project id, input hashes; integrity checks |
| Stale evidence presented as current | Medium | Distinguish acquisition vs analysis time; freshness states; never fabricate provenance |
| Recursive provider invocation | High | Depth limit 0/1; providers must not be allowed to request further provider calls through fssync |
| Provider impersonation | High | Explicit config identity; verify expected server name/version where protocol allows; pin command path |
| Unsolicited sampling / elicitation | High | Reject unsupported capabilities unless later ADR authorizes |
| Mutating tool execution | High | Independent deny list + allowlist; ignore server claims of safety |
| Context budget overflow | Medium | External evidence competes in existing budget; drop lowest-ranked first with diagnostics |

## Execution boundary summary

```
DISABLED  → no process, no network, no overhead
SNAPSHOT  → separate authorized acquisition → persist → passive consume
LIVE_OPT_IN → explicit authz + scopes → bounded call → normalize → never silent
```

## Mandatory implementation rules (future production client)

1. Fail closed on identity, authorization, or compatibility mismatches.
2. Do not inherit broad environment variables or unrelated credentials.
3. Do not automatically install provider packages.
4. Do not use shell interpolation for provider commands.
5. Do not execute commands discovered inside provider responses.
6. Do not expose an arbitrary tool execution endpoint.
7. Do not transparently proxy external tools into the production fssync MCP inventory.
8. Extend adversarial tests when a subsystem gains provider process or network capability.

## Residual risks

- Host MCP clients may still configure upstream servers directly beside fssync; federation cannot police agent-direct misuse.
- Official provider offline flags may be incomplete until measured.
- License/redistribution constraints may block shipping certain provider caches.

## Verification expectations for F15-R1

Adversarial research tests must cover disabled/unavailable/unauthorized providers and tools, schema validation failures, timeouts, cancellation, oversized responses, prompt injection, malicious descriptions, unexpected URIs, credential sentinels, cross-project evidence, stale analysis, duplicates, recursion, unexpected server requests, offline network claims where measurable, process cleanup, budget overflow, and unchanged production MCP inventory (19).
