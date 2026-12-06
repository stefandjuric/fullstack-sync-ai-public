using System.Text;
using System.Text.Json;
using Fssync.CSharpAnalyzer.Analysis;
using Fssync.CSharpAnalyzer.Protocol;

// FullStack Sync AI — optional out-of-process Roslyn analyzer host.
// Safety: never executes analyzed application code, never loads target assemblies,
// never runs MSBuild targets / package restore / source generators for the target.

Console.InputEncoding = Encoding.UTF8;
Console.OutputEncoding = Encoding.UTF8;

if (args.Length > 0 && (args[0] == "--capabilities" || args[0] == "capabilities"))
{
    var caps = AnalysisHost.Handle(new AnalyzerRequest
    {
        ProtocolVersion = ProtocolVersions.Current,
        RequestId = "cli-capabilities",
        Command = "capabilities",
    });
    Console.Out.Write(JsonSerializer.Serialize(caps, AnalysisHost.JsonOptions));
    Console.Out.Write('\n');
    Environment.Exit(caps.Ok ? 0 : 2);
}

string input;
using (var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8))
{
    input = reader.ReadToEnd();
}

if (string.IsNullOrWhiteSpace(input))
{
    WriteFatal("EMPTY_INPUT", "Expected a JSON AnalyzerRequest on stdin.");
    Environment.Exit(2);
}

AnalyzerRequest? request;
try
{
    request = JsonSerializer.Deserialize<AnalyzerRequest>(input, AnalysisHost.JsonOptions);
}
catch (Exception ex)
{
    WriteFatal("MALFORMED_REQUEST", $"JSON parse failed: {ex.Message}");
    Environment.Exit(2);
    throw;
}

if (request is null)
{
    WriteFatal("MALFORMED_REQUEST", "Request deserialized to null.");
    Environment.Exit(2);
}

var response = AnalysisHost.Handle(request!);
Console.Out.Write(JsonSerializer.Serialize(response, AnalysisHost.JsonOptions));
Console.Out.Write('\n');
Environment.Exit(response.Ok ? 0 : 1);

static void WriteFatal(string code, string message)
{
    var response = new AnalyzerResponse
    {
        ProtocolVersion = ProtocolVersions.Current,
        RequestId = "",
        Ok = false,
        AnalyzerMode = "roslyn-semantic",
        Error = new AnalyzerError { Code = code, Message = message },
    };
    Console.Out.Write(JsonSerializer.Serialize(response, AnalysisHost.JsonOptions));
    Console.Out.Write('\n');
}
