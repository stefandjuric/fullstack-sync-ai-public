# F10.8 trusted Vitest execution fixture

Synthetic quantity/state rules for authorized trusted-fixture execution and mutation evaluation.

- `isValidQuantity`: inclusive boundary `quantity >= 1`
- Existing tests intentionally miss `quantity === 1`
- `tests/quantity.generated.test.ts` is the deterministic proposal that kills `>=` → `>` mutants

Not a sandbox demonstration by itself. Label runs as `TRUSTED_FIXTURE` unless Docker isolation is applied.
