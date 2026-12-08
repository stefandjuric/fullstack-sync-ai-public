# F6.6f — Adaptive Context Efficiency and Benchmark Stabilization Specification

- **Campaign ID:** `f6-6f-adaptive-context-20261128`
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch `feature/context-budget-optimization`)
- **Predecessor Campaign:** `f6-6c-overnight-20261128-0240z` (`docs/iterations/f6-6c-overnight-20261128-0240z-campaign-report.md`)
- **Checkpoints Root (outside repo):** `/tmp/f6-6f-adaptive-context-20261128/checkpoints/`

## 0. Global Constraints & Preservation Boundaries

1. **Zero live coding-agent sessions** during F6.6f (no overnight live benchmark, no Cursor CLI model runs, zero paid API usage).
2. **Zero embeddings or vector databases** (consistent with F6.7 recommendation).
3. **Production MCP defaults preserved byte-for-byte:** Do not modify `apps/mcp-server/src/*`, `apps/mcp-server/dist/main.js`, `packages/context/src/{assemble,compact}.ts`, `packages/core/src/project-graph.ts`, `packages/retrieval/src/{index,hybrid-context}.ts`, or any historical `docs/iterations/f6-3d..f6-6c*` artifacts.
4. **External environments untouched:** Do not modify `/home/devuser/Desktop/example-eval-app`, DevBridge, or `~/.cursor/*`.
5. **Git safety:** No commits, pushes, deployments, or destructive Git commands. Leave all changes uncommitted for architect review.
6. **Every implementation phase** must include deterministic unit/regression tests, offline evaluation where applicable, and validation gates persisted as JSON checkpoints before proceeding to the next phase.

---

## 1. Ordered Iterations & Acceptance Gates

### F6.6f.1 — Telemetry Reconciliation & Deterministic Fixture Stabilization
- **Objectives:**
  1. Reconcile all overnight `f6-6c-overnight-20261128-0240z` telemetry artifacts (`pilot.json`, `expanded.json`, `phase-f-forensics.json`, `phase-g-optimization.json`) into a single verified machine-readable reconciliation ledger confirming `0` accounting discrepancies across all 22 sessions.
  2. Replace external mutable `/home/devuser/Desktop/example-eval-app` dependencies in `packages/core/src/chunks.test.ts` and `packages/core/src/chunk-graph-index.test.ts` with self-contained deterministic in-repo fixtures covering the exact same chunking, dynamic URL, JSX action, direct/inherited/orphan/ambiguous ownership, and API-operation linking semantics.
- **Gate:** `0` telemetry reconciliation discrepancies; `pnpm build`, `pnpm lint`, `pnpm typecheck`, and **full `pnpm vitest run --maxConcurrency=4` pass 100% (`37/37` test files, `0` failures)** without touching live Synprivx.

### F6.6f.2 — Experimental Adaptive MCP Skill Guidance & Selective Tool Invocation
- **Objectives:**
  1. Author an isolated experimental adaptive skill (`docs/skills/experimental-adaptive-mcp/SKILL.md` + pilot arm skill `tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md`) without modifying existing production or B/C arm skills.
  2. Implement a deterministic selective-invocation routing & compliance evaluator (`tools/agent-telemetry/f6_6c_pilot/adaptive_policy.py` + `test_adaptive_policy.py`) encoding F6.6c empirical thresholds:
     - Skip MCP on localized lexical/single-store/single-file tasks (`T2`, `T3`).
     - Invoke MCP selectively on cross-layer API-operation impact (`T1`, `T5`) and multi-file auth/discovery architectures (`T4`, `T6`).
     - Enforce spill-safe budget policy (`default 16,000`, `recommended max 24,000`, `hard cap <= 36,000` UTF-8 bytes — strictly below Cursor CLI's `40,000`-byte inline spill limit).
     - Enforce `fileComplete: true` / verified-complete read-trust rules to curb `51.5–59.4%` post-MCP native re-reads.
- **Gate:** All Python telemetry, pilot, and adaptive-policy tests pass (`0` failures); deterministic policy evaluation matches expected routing on `6/6` frozen F6.6c tasks plus edge-case fixtures.

### F6.6f.3 — Opt-In Graph-First Hybrid Retrieval Candidate
- **Objectives:**
  1. Implement strictly opt-in `packages/retrieval/src/hybrid-graph-first.ts` (`0.3.0-experimental-graph-first`) + unit tests `packages/retrieval/src/hybrid-graph-first.test.ts` and eval adapter `packages/eval/src/hybrid-graph-first-strategy.ts`:
     - **Graph-first packing floor:** Pack direct graph-linked chunks (`'g'`) and all relevant graph `nodes` up to a protected budget floor before admitting pure-BM25 (`'b'`-only) or lexical-expansion (`'e'`-only) chunks, directly recovering F6.6b's `-15` graph IR unit & fragment crowding-out.
     - **Metadata deduplication:** Ref-only `seeds.explicit.resolvedRefs` (avoiding repeating full `nodeId` strings already in `nodes`), unreferenced `files` pruning, and compact omission summaries.
     - **Bounded lexical expansion:** Cap pure-BM25 tail chunks (`maxBm25OnlyTailChunks`) by count and relative score (`minBm25TailRelativeScore`) and cap lexical-expansion chunks (`maxExpansionChunks`) so focused tasks stop cleanly instead of saturating 100% of budget with unrelated noise.
     - **Accurate UTF-8 byte budgeting:** Measure and enforce exact `Buffer.byteLength(serialized, 'utf8')` (essential for multi-byte UTF-8 / Serbian characters) with default spill-safe ceiling `<= 36,000` UTF-8 bytes and exact two-pass budget sealing.
  2. Benchmark offline on frozen `synprivx-f6-3d-v2` (6 tasks @ `16,000` UTF-8 bytes/chars) against `compact-snippets`, `experimental-hybrid-compact`, and `hybrid-compact-pruned-v1`.
- **Gate:** Unit tests pass; graph IR recall improves strictly over baseline `experimental-hybrid-compact` (`> 45/59`, targeting `59/59`); zero regression in relevant operations (`17/17`) and diagnostics (`3/3`); strict UTF-8 byte & spill-safe compliance; `6/6` repeat determinism.

### F6.6f.4 — Optional Complete-File Context Representation with Freshness Guarantees & Native-Read Coalescing
- **Objectives:**
  1. Implement strictly opt-in `packages/context/src/complete-file-context.ts` + regression tests `packages/context/src/complete-file-context.test.ts`:
     - Coalesce multiple snippets/chunks from small files (`<= maxCompleteFileLines`, default `140`, and `<= maxCompleteFileUtf8Bytes`, default `6,144`) or high-coverage files (`>= coalesceCoverageRatio`, default `0.55`) into a single complete-file block (`representation: 'complete-file'`, `fileComplete: true`, `lineCount`, `sourceSha256`, `coalescedFromCount`).
     - Enforce **fail-closed source freshness guarantees** via injected `SourceSnippetProvider` + explicit SHA-256 verification against `snapshot.fileHashes[file]` (never emits `fileComplete: true` on `stale`, `missing`, `rejected-*`, or mismatched hash).
     - Preserve redaction (`redactSourceLines`, `redactContextPath`), untrusted-source marking, and exact UTF-8 byte budget limits.
  2. Run deterministic offline analysis over the frozen Synprivx `aaaaaaaa` snapshot + F6.6c re-read overlap list to quantify coalescing coverage and avoided double-reads.
- **Gate:** All unit, freshness, redaction, and UTF-8 budget tests pass; offline analysis quantifies exact coalesced files and net byte impact; zero changes to `assemble.ts` / `compact.ts` defaults.

### F6.6f.5 — Next Controlled Live Benchmark Specification (Offline Only)
- **Objectives:**
  1. Freeze `docs/iterations/f6-6f-5-next-live-benchmark-spec.md` and `docs/iterations/f6-6f-5-next-live-benchmark-spec.json` defining arms, tasks (including a larger `500+`-file repo tier), spill/re-read/`fileComplete`-trust telemetry metrics, resource caps, stopping rules, isolation verification, and pre-registered production promotion criteria.
  2. Execute **zero** live sessions.
- **Gate:** Specification passes schema/consistency check; full final validation (`python3 unittest`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm vitest run --maxConcurrency=4`) passes 100% (`0` failures); preservation manifest confirms `17/17` protected artifacts untouched.
