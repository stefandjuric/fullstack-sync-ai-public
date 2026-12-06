# Draft — Show HN (UNPUBLISHED)

**Title:** Show HN: FullStack Sync AI – local application knowledge for coding agents

**Body:**

I built FullStack Sync AI to give coding agents structured, source-backed context about a React/TypeScript app and its OpenAPI contract (with NestJS/ASP.NET Core analysis where configured).

It runs locally: CLI + MCP stdio, no scanned-code execution, no built-in LLM calls. You refresh Living Documentation and Test Intelligence artifacts, then ask an agent grounded questions (features, rules, impact, tests, potential gaps).

Honest limits: static analysis only; experimental planning/generation; controlled test execution disabled for public alpha; clean-environment verification so far is Linux-focused; package publication/license still an owner gate.

Looking for feedback from people on React + ASP.NET/OpenAPI stacks: where does the first `refresh` + MCP session help, and where does evidence fall short?
