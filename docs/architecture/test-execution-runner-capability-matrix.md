# F10.8 Runner Capability Matrix

Discovery/generation support does **not** imply execution support.

| Framework | Discovery | Generation | Compilation | Execution | Structured ingest | Mutation | Stability | Verified isolation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| vitest | supported | supported | partial | supported | supported | supported | supported | partial |
| xunit | supported | supported | partial | partial | supported | unsupported | partial | partial |
| jest | supported | partial | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported |
| nunit | partial | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported |
| mstest | partial | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported |

Notes:

- Vitest: trusted-fixture via allowlisted `node` + monorepo vitest; Docker isolation when local node/alpine images present.
- xUnit: TRX ingestion supported; actual execution requires pre-restored NuGet packages (no network restore). C# AST mutation not implemented.
- Isolation “partial” reflects verified Docker controls without claiming host-namespace sandbox completeness.
