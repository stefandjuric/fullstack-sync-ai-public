# F14.8 — Real-world evaluation (specification only)

- **Status:** Bounded preparatory specification — **not implemented** in F14.7
- **Depends on:** F14.7 unified application context, F14.5.1 OData, F14.6 orchestration
- **Does not (this document):** paid inference, L2/L3 agent coding benchmarks, or private corpus publication

## Goal

Evaluate FullStack Sync AI against **authentic** compiler-produced SAP CSN/OData corpora and public-safe sample applications, with real MCP client workflows — while keeping deterministic evidence correctness separate from agent-reasoning and coding-task evaluation.

## Scope sketch

1. Authentic CAP compiler CSN + OData metadata compatibility matrix
2. Public-safe SAP sample applications (generic bookshop/procurement)
3. Real MCP client workflows using `includeIntelligence`
4. Deterministic evidence correctness (identities, freshness, correlations)
5. Retrieval quality and budget comparisons vs F14.7 synthetic baseline
6. Explicit evaluation tiers: deterministic / agent-reasoning (L2) / coding-task (L3)
7. Known limitations and deferred L2/L3 work (no paid inference in F14.8 prep)

## Non-goals

- Claiming complete SAP platform support
- Measuring agent productivity without controlled protocols
- Confusing serialized characters with LLM tokens
- Publishing private customer artifacts

## Recommended next step

Owner-approved public-safe corpus selection and deterministic harness extension — stop before paid L2/L3 runs unless separately authorized.
