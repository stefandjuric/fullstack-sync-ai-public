# 0001. Deterministic analysis before AI

## Status

Accepted

## Context

FullStack Sync AI is meant to explain integration drift between a React/TypeScript UI and an ASP.NET Core API. A model can narrate a diff, but a wrong narration is worse than silence: it sends someone to fix a bug that is not there, or hides one that is.

The projects being scanned are also untrusted. An analyzer that evaluates their code, loads their config modules, or uploads their source creates a supply-chain and privacy problem before it creates a useful report.

## Decision

Iteration 0 produces findings only from rules over an OpenAPI document and a TypeScript AST.

- A finding is emitted only when the evidence is in the source or the contract.
- If a URL, method, payload, or type cannot be resolved, the result is `UNRESOLVED_CALL` or no type finding. The scanner does not pick a likely value.
- No AI provider is called. No network request is made to resolve `$ref`s.
- Scanned files are not executed and not modified.
- Later explanation features may describe an existing finding. They may not create a rule result that the deterministic pass did not already emit.

## Consequences

- Custom clients, highly dynamic URLs, and incomplete types show up as gaps instead of as clean bills of health. The report's `responseCompared` flag records when a response type was actually checked.
- The rule set is smaller than a human reviewer. Request bodies are checked for required names, unknown names under `additionalProperties: false`, and enum literals, not for every JSON Schema keyword.
- Tests can assert exact rule ids and source locations. A change in wording still has to keep those ids stable.
- Adding a model later cannot be an excuse to skip a fixture for a new rule.
