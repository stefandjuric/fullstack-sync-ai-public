# Draft — Technical article introduction (UNPUBLISHED)

## Working title

Local Application Knowledge for AI Coding Agents: Static Evidence Beats Guessed Context

## Introduction

AI coding agents are only as grounded as the context they receive. Chat summaries and ad-hoc file opens miss contracts, cross-layer dependencies, and the difference between observed behavior and approved requirements.

FullStack Sync AI is a local-first toolkit that builds evidence-backed application knowledge from React/TypeScript sources and a local OpenAPI document (with optional NestJS/ASP.NET Core analysis), then exposes it through a CLI and MCP tools. This article walks through a reproducible synthetic fixture: install a preview package, run `doctor` / `scan` / `refresh`, connect MCP, and inspect features, impact, and tests — while staying honest about static-analysis limits, experimental planning/generation, and disabled controlled execution.

## Outline (draft)

1. Problem: unstructured agent context
2. Architecture: analyzers → graph → `.fssync/` artifacts → MCP
3. Reproducible demo on `fixtures/valid-project`
4. What observations are (and are not)
5. Impact without false safety claims
6. Privacy: local analysis vs MCP client providers
7. Roadmap gates: license, publication, pilot
