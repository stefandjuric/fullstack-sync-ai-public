# Third-party notices

Companion to [NOTICE](NOTICE). Not legal clearance.

## Runtime npm dependencies (declared, not vendored)

| Package | Version observed locally | Manifest license field |
| --- | --- | --- |
| `typescript` | 5.9.3 | Apache-2.0 |
| `@modelcontextprotocol/server` | 2.4.0 | Apache-2.0 |
| `zod` | 4.6.7 | MIT |
| `ts-morph` | 28.0.0 | MIT |

These packages are installed from the registry when the preview tarball is installed. Their full license texts ship with the installed dependency trees.

## Optional NuGet build dependencies (`tools/csharp-analyzer`)

| Package | Role | Redistribution in npm preview |
| --- | --- | --- |
| Microsoft.CodeAnalysis.CSharp | Roslyn parse/analyze | Not bundled (source-build) |
| Microsoft.EntityFrameworkCore | ASP.NET/EF observation aids | Not bundled |
| FluentValidation | validation observation aids | Not bundled |
| System.Text.Json | protocol JSON | Not bundled |

## Fixtures and examples

Allowlisted fixtures and public examples are intended as synthetic first-party materials. Private-evaluation-derived path-named examples remain excluded by export policy.

## Unknown / unresolved

No separate cleared inventory of copied or adapted third-party source snippets (beyond normal dependencies) was found. Owner Decision C covers notice/attribution acceptance and any additional SBOM work.
