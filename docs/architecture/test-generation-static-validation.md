# Test Generation — Static Validation Boundaries (F10.7)

- **Package:** `@fssync/test-intelligence`
- **API:** `generateTests` → `StaticValidationResult` on deterministic proposals
- **Schema:** generation contracts `1.0.0`

## Layers (explicitly distinct)

| Layer | Performed in F10.7? | Meaning |
| --- | --- | --- |
| Schema validation | Yes | Proposal / result shape integrity |
| Syntax validation | Yes (bounded) | Parseable TypeScript/C# snippets; framework declaration syntax |
| Static structural validation | Yes (bounded) | Required assertions present; edit structure; duplicate names/rows; base hash; path safety |
| Semantic type validation | No | No project typechecker against target |
| Compilation validation | No | Not claimed unless an authorized environment actually compiles |
| Runtime execution | No | Generated tests are never executed |

## Checks implemented

- Empty test body rejection
- Missing required assertion
- Constant self-comparison
- Unsupported assertion kind
- Incorrect async assertion pattern (sync `toThrow` vs `rejects`)
- Assertion targeting unrelated subject (where detectable)
- Mocking the subject under test
- Unexpected assertion removal on EXTEND_EXISTING
- Unrelated / unsafe file path
- Duplicate parameter rows
- Base content hash mismatch → `STALE_INPUT`
- Proposal schema / evidence-reference integrity

## Non-claims

Static validation does **not** prove behavioral effectiveness, flakiness freedom, or requirement satisfaction. Mutation testing and controlled execution belong to F10.8+.
