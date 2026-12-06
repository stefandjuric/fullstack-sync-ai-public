# Contributing

Thank you for interest in FullStack Sync AI.

## Developer Certificate of Origin (DCO)

By contributing, you certify that you have the right to submit the contribution
under the project's Apache-2.0 license, following the Developer Certificate of
Origin (DCO) 1.1: https://developercertificate.org/

Please sign off commits with:

```bash
git commit -s -m "Your message"
```

GitHub "Signed-off-by" trailers are the expected inbound mechanism for the
public alpha. A separate CLA is **not** required for this policy.

Maintainer note: this DCO policy is the recommended public inbound term for
v0.1.0-alpha and is APPROVED for the public alpha (owner Decision J).

## Development setup

Prerequisites:

- Node.js `>=22`
- `pnpm`
- Optional: .NET SDK ≥ 8 to build `tools/csharp-analyzer`

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
pnpm typecheck
```

## Guidelines

1. Prefer a missed issue over a guessed one.
2. Add analyzer rules only with a fixture or unit test that fails when the rule is removed.
3. Unsupported syntax → `UNRESOLVED_CALL` or ignore — do not invent paths/types.
4. Keep file/line/column 1-based and relative to the project root.
5. Do not execute scanned files. Extend `tests/no-execute.test.ts` when touching scan I/O.
6. Living Documentation approved requirements must never be auto-approved from observations.
7. Do not add a database, dashboard, RAG product index, or AI provider.
8. Prefer synthetic fixtures over copying private application code.

## Security reports

See [SECURITY.md](SECURITY.md). Do not file public issues for undisclosed vulnerabilities.
