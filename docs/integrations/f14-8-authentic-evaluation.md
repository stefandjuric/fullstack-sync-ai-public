# F14.8 — Authentic SAP CAP evaluation (reproducible)

Public-safe L0/L1 evaluation of FullStack Sync AI against compiler-generated CSN/EDMX. **L2/L3 deferred. No paid inference.**

## 1. Prepare pinned public samples

```bash
# Official bookshop (not vendored) + independently authored procurement CDS
node packages/eval/scripts/f14-8-provision-corpus.mjs
```

Artifacts land under gitignored `.local/f14-8-eval/`. Pinned toolchains: `@sap/cds@9.9.4` / `@sap/cds-dk@9.9.8` and `@sap/cds@10.2.2` / `@sap/cds-dk@10.2.1`. Bookshop commit: `1807533b3c40f16e92e7b1e26b37e94d346188a8`.

## 2. Generate authentic CSN and EDMX

The provisioner runs evaluation-only:

```text
cds compile <model> --to json
cds compile <service.cds> -s <Service> --to edmx
```

Do **not** `cds watch`, deploy, or connect to BTP/HANA. Production importers never execute `cds`.

## 3. Import through library APIs

```ts
import {
  importCsnArtifact,
  importODataArtifact,
  persistCsnImportSnapshot,
  persistODataImportSnapshot,
  correlateProviders,
  persistCorrelationSnapshot,
  refreshIncrementalIntelligence,
} from '@fssync/intelligence';
```

## 4. Persist intelligence and request context

```ts
import { assembleTaskContext, loadPassiveIntelligenceContribution } from '@fssync/context';

const intelligence = loadPassiveIntelligenceContribution({ projectRoot, projectId });
assembleTaskContext(snapshot, request, { includeIntelligence: true, intelligence });
```

## 5. MCP

Start `fssync-mcp` / `apps/mcp-server/dist/main.js`. Call `get_task_context` with `includeIntelligence: true`. Inventory remains **19** tools. No automatic provider refresh.

## 6. Deterministic evaluation

```bash
pnpm exec vitest run packages/eval/src/f14-8-authentic-eval.test.ts
```

Tests skip authentic compiler checks when `.local/f14-8-eval/generated` is absent.

## Surfaces

| Capability | Agent-facing | Library-only |
| --- | --- | --- |
| MCP `includeIntelligence` | Yes | — |
| CSN/OData import | No CLI turnkey | Yes |
| Incremental refresh | No CLI turnkey | Yes |
| CAP compile | Never production | Eval script only |
