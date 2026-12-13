# CAP semantic lineage — practical guide

## What you get

After importing a compiler-produced CSN JSON artifact (passive; no `cds` execution), FullStack Sync AI attaches **CSN-local lineage**:

- Which aspects an entity `includes`
- Whether an effective element is direct, aspect-contributed, inherited, extension-contributed, projected, renamed, generated, or unresolved/ambiguous
- Projection `from` / aliases / chains
- Association targets and inferred service redirects
- Annotation origin when source `annotate`/`extend` evidence exists

## How to use it

1. Place CSN under the project (for example `model/csn.json`).
2. Import via `importCsnArtifact` / intelligence refresh paths (unchanged CLI/MCP inventory).
3. Opt into task context with `includeIntelligence: true`.
4. Read `intelligence.csn[].includes`, `elementOrigins`, `projectionSource`, and compact `lineage[]`.

## Reading confidence

| Signal | Meaning |
| --- | --- |
| `resolution: exact` + `freshness: current` | Strong structural match against current artifact/source evidence |
| `inferred` | Heuristic (for example redirected association, structured path) |
| `ambiguous` + `candidates` | Multiple plausible origins — do not silently pick one |
| `freshness: stale` | Do not treat as verified current even if structurally exact |

## Limitations

- Not a full CDS compiler or precedence engine
- Joins / unions / complex calculated columns stay unresolved or partial
- External library aspects may have identity without project source locations
- Handlers, general CQL/CQN, and effective authorization are **F15.5+**

## Safety

No automatic CAP compiler execution, no LIVE_OPT_IN, no `search_model`, no new MCP tools (inventory remains 19).
