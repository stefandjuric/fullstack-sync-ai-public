using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Fssync.CSharpAnalyzer.Protocol;
using Fssync.CSharpAnalyzer.Safety;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class AnalysisHost
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
        PropertyNameCaseInsensitive = true,
    };

    public static AnalyzerResponse Handle(AnalyzerRequest request, CancellationToken externalCt = default)
    {
        var sw = Stopwatch.StartNew();
        var response = new AnalyzerResponse
        {
            ProtocolVersion = ProtocolVersions.Current,
            RequestId = request.RequestId,
            AnalyzerMode = "roslyn-semantic",
            Capabilities = new AnalyzerCapabilities(),
        };

        if (!string.Equals(request.ProtocolVersion, ProtocolVersions.Current, StringComparison.Ordinal))
        {
            return Fail(response, "PROTOCOL_VERSION_MISMATCH",
                $"Expected {ProtocolVersions.Current}, got {request.ProtocolVersion}");
        }

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(externalCt);
        if (request.TimeoutMs > 0)
        {
            cts.CancelAfter(request.TimeoutMs);
        }

        try
        {
            return request.Command.ToLowerInvariant() switch
            {
                "ping" => Ping(response, sw),
                "capabilities" => Capabilities(response, sw),
                "analyze" => Analyze(request, response, cts.Token, sw),
                _ => Fail(response, "UNKNOWN_COMMAND", $"Unsupported command '{request.Command}'"),
            };
        }
        catch (OperationCanceledException)
        {
            return Fail(response, "TIMEOUT_OR_CANCELLED", "Analysis cancelled or timed out.");
        }
        catch (Exception ex)
        {
            return Fail(response, "ANALYZER_EXCEPTION", $"{ex.GetType().Name}: {ex.Message}");
        }
    }

    private static AnalyzerResponse Ping(AnalyzerResponse response, Stopwatch sw)
    {
        response.Ok = true;
        response.AnalysisDurationMs = sw.ElapsedMilliseconds;
        return response;
    }

    private static AnalyzerResponse Capabilities(AnalyzerResponse response, Stopwatch sw)
    {
        response.Ok = true;
        response.AnalysisDurationMs = sw.ElapsedMilliseconds;
        return response;
    }

    private static AnalyzerResponse Analyze(
        AnalyzerRequest request,
        AnalyzerResponse response,
        CancellationToken ct,
        Stopwatch sw)
    {
        if (string.IsNullOrWhiteSpace(request.ProjectRoot) || string.IsNullOrWhiteSpace(request.BackendRoot))
        {
            return Fail(response, "INVALID_REQUEST", "projectRoot and backendRoot are required.");
        }

        var features = request.Features.Count > 0
            ? new HashSet<string>(request.Features, StringComparer.OrdinalIgnoreCase)
            : new HashSet<string>(response.Capabilities!.Features, StringComparer.OrdinalIgnoreCase);

        var files = SafeFileDiscovery.DiscoverCSharpFiles(
            request.ProjectRoot,
            request.BackendRoot,
            request.MaxFiles,
            request.MaxFileBytes,
            out var discoveryOmissions);

        foreach (var o in discoveryOmissions)
        {
            response.Omissions.Add(new OmissionRecord { Code = "DISCOVERY", Message = o });
        }

        response.FilesScanned = files.Select(f => f.RelativePath).ToList();
        if (files.Count == 0)
        {
            response.Ok = true;
            response.PartialCoverage = true;
            response.Diagnostics.Add(new DiagnosticRecord
            {
                Severity = "info",
                Code = "NO_CSHARP_FILES",
                Message = "No C# source files discovered under backendRoot.",
                Provenance = "observed",
            });
            response.AnalysisDurationMs = sw.ElapsedMilliseconds;
            return EnforceOutputBound(response, request.MaxOutputBytes);
        }

        var compilation = CompilationFactory.Create(files);
        response.ReferenceResolution = compilation.ReferenceMode;
        response.PartialCoverage = compilation.PartialCoverage;
        foreach (var note in compilation.ReferenceNotes.Where(n => n.StartsWith("ref-miss", StringComparison.Ordinal)))
        {
            response.Omissions.Add(new OmissionRecord { Code = "REFERENCE_MISS", Message = note });
            response.PartialCoverage = true;
        }

        // Never emit, never execute, never run generators.
        if (features.Contains("endpoints"))
            EndpointAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("dtos"))
            DtoAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("di") || features.Contains("business-rules"))
            DiAndBusinessAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("auth"))
            AuthAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("efcore"))
            EfCoreAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("tests"))
            TestAnalyzer.Analyze(compilation, response, ct);
        if (features.Contains("chunks"))
            ChunkAnalyzer.Analyze(compilation, response, ct);

        // Attach ctor deps onto matching controller endpoints when empty.
        foreach (var ep in response.Endpoints.Where(e => e.ServiceDependencies.Count == 0))
        {
            var deps = response.ServiceDependencies
                .Where(d => d.Consumer == ep.ControllerName)
                .Select(d => d.Dependency)
                .Distinct(StringComparer.Ordinal)
                .ToList();
            if (deps.Count > 0) ep.ServiceDependencies = deps;
        }

        response.Ok = true;
        response.AnalysisDurationMs = sw.ElapsedMilliseconds;
        return EnforceOutputBound(response, request.MaxOutputBytes);
    }

    private static AnalyzerResponse EnforceOutputBound(AnalyzerResponse response, int maxOutputBytes)
    {
        var json = JsonSerializer.Serialize(response, JsonOptions);
        var bytes = Encoding.UTF8.GetByteCount(json);
        if (bytes <= maxOutputBytes) return response;

        // Drop heaviest optional payloads first while preserving endpoints/diagnostics.
        response.Chunks.Clear();
        response.Omissions.Add(new OmissionRecord
        {
            Code = "OUTPUT_BOUNDED_CHUNKS_DROPPED",
            Message = $"Response exceeded {maxOutputBytes} bytes; chunks omitted.",
        });
        json = JsonSerializer.Serialize(response, JsonOptions);
        bytes = Encoding.UTF8.GetByteCount(json);
        if (bytes <= maxOutputBytes) return response;

        response.BusinessRules.Clear();
        response.Tests.Clear();
        response.Omissions.Add(new OmissionRecord
        {
            Code = "OUTPUT_BOUNDED_SECONDARY_DROPPED",
            Message = "Business rules and tests omitted to satisfy output bound.",
        });
        response.PartialCoverage = true;
        return response;
    }

    private static AnalyzerResponse Fail(AnalyzerResponse response, string code, string message)
    {
        response.Ok = false;
        response.Error = new AnalyzerError { Code = code, Message = message };
        response.Diagnostics.Add(new DiagnosticRecord
        {
            Severity = "error",
            Code = code,
            Message = message,
            Provenance = "observed",
        });
        return response;
    }
}
