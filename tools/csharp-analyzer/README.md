# Fssync.CSharpAnalyzer (optional Roslyn host)

Out-of-process C# analyzer for FullStack Sync AI React + ASP.NET Core intelligence (F8.6+).

## Safety

- Never executes analyzed application code
- Never loads target `bin/` assemblies
- Never runs MSBuild targets, package restore, source generators, or application startup
- Reads `.cs` sources under a bounded backend root only (symlinks skipped)
- Communicates versioned JSON (`1.0.0-roslyn`) over stdin/stdout

## Pinned dependencies

| Package | Version | Role |
| --- | --- | --- |
| Microsoft.CodeAnalysis.CSharp | 4.11.0 | Roslyn syntax/semantic APIs |
| Microsoft.EntityFrameworkCore | 8.0.11 | Analyzer-owned EF metadata references |
| FluentValidation | 11.11.0 | Analyzer-owned FluentValidation metadata |
| System.Text.Json | 8.0.5 | Protocol serialization |
| TargetFramework | net8.0 | Runtime |
| FrameworkReference | Microsoft.AspNetCore.App | Analyzer-owned ASP.NET metadata |

## Build & test

```bash
dotnet build -c Release
dotnet test -c Release
```

Binary (default discovery path):

`tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll`

Override with `FSSYNC_CSHARP_ANALYZER=/absolute/path/to/Fssync.CSharpAnalyzer.dll`.

## Protocol

Request (`command`: `ping` | `capabilities` | `analyze`):

```json
{
  "protocolVersion": "1.0.0-roslyn",
  "requestId": "…",
  "command": "analyze",
  "projectRoot": "/path/to/project",
  "backendRoot": "/path/to/project/apps/api",
  "features": ["endpoints", "dtos", "di", "auth", "efcore", "business-rules", "tests", "chunks"],
  "timeoutMs": 60000,
  "maxOutputBytes": 8000000
}
```

Response always includes `analyzerMode: "roslyn-semantic"` on success. The TypeScript bridge refuses any other mode (no silent downgrade to heuristics).

## TypeScript integration

`@fssync/core` config:

```json
{
  "backend": {
    "openapi": "./openapi.json",
    "root": "./apps/api",
    "framework": "aspnet-core",
    "csharpAnalyzer": "auto"
  }
}
```

- `auto` — prefer Roslyn; if unavailable, use the F8.3 static subset with `analyzerMode: static-subset-fallback`
- `roslyn` — require Roslyn; emit error diagnostics if unavailable (no silent fallback)
- `static-subset` — F8.3 TypeScript subset only

React-only and NestJS workflows never invoke this analyzer.
