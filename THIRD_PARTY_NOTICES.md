# Third-party notices

Companion to [NOTICE](NOTICE). Not legal clearance. Not a full SBOM.

## Runtime npm dependencies (declared, not vendored)

| Package | Version observed locally | Manifest license field |
| --- | --- | --- |
| `typescript` | 5.9.3 | Apache-2.0 |
| `@modelcontextprotocol/server` | 2.4.0 | Apache-2.0 |
| `zod` | 4.6.7 | MIT |
| `ts-morph` | 28.0.0 | MIT |

## Sampled transitive runtime licenses (local manifests)

| Package | Version | Manifest license field |
| --- | --- | --- |
| `@modelcontextprotocol/core` | 2.4.0 | Apache-2.0 |
| `@ts-morph/common` | 0.29.0 | MIT |
| `code-block-writer` | 13.0.3 | MIT |

Full license texts ship with installed dependency trees from the registry.
Unknown or additional transitive licenses may exist beyond this sample.

## Optional NuGet build dependencies (`tools/csharp-analyzer`)

| Package | Role | In npm package? |
| --- | --- | --- |
| Microsoft.CodeAnalysis.CSharp | Roslyn | No (source-build) |
| Microsoft.EntityFrameworkCore | ASP.NET/EF aids | No |
| FluentValidation | validation aids | No |
| System.Text.Json | protocol JSON | No |

## Adapted / copied third-party source snippets

No separate cleared inventory of copied or adapted third-party source snippets
(beyond normal dependencies) was established. First-party product code is
presented as original FullStack Sync AI material per owner declarations.
This is not a warranty that no uncleared snippet exists.


## SBOM

A basic CycloneDX SBOM is published as `sbom.cdx.json` (direct runtime deps + sampled transitive). It is not a complete transitive closure and is not legal clearance.
