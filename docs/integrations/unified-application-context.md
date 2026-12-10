# Unified application context (F14.7)

- **Packages:** `@fssync/context` (assembly/packing) + MCP adapter
- **Opt-in MCP flag:** `includeIntelligence: true` on existing `get_task_context`
- **Tools inventory:** remains **19** (no new tools)
- **Default:** omitted/false — production behavior unchanged

## What it does

When enabled, `get_task_context` loads **persisted** passive intelligence under `.fssync/intelligence/` (SARIF, CSN, OData, correlation, lifecycle), gates by freshness / conservative `generationConsistencyRef`, selects task-relevant evidence, and packs it into an optional `intelligence` envelope section within the existing character budget.

## What it does not do

- Does not call `refreshIncrementalIntelligence` or recompute monolithic correlation
- Does not parse raw CSN/SARIF/EDMX during ordinary context requests
- Does not execute cds, scanners, apps, or fetch live `$metadata`
- Does not promote imported claims into verified facts
- Does not auto-approve documentation or treat tests as requirement satisfaction

## Library API

```ts
import {
  assembleTaskContext,
  loadPassiveIntelligenceContribution,
} from '@fssync/context';

const contribution = loadPassiveIntelligenceContribution({
  projectRoot,
  projectId,
});

const envelope = assembleTaskContext(snapshot, request, {
  includeIntelligence: true,
  intelligence: contribution, // or intelligenceProjectRoot: projectRoot
});
```

## MCP example

```json
{
  "name": "get_task_context",
  "arguments": {
    "projectPath": "/path/to/project",
    "symbols": ["Books"],
    "description": "bookshop Books entity",
    "direction": "dependencies",
    "characterBudget": 80000,
    "includeIntelligence": true
  }
}
```

Imported messages/annotations remain **untrusted data**, not instructions.
