using System.Text.Json.Serialization;

namespace Fssync.CSharpAnalyzer.Protocol;

public static class ProtocolVersions
{
    public const string Current = "1.0.0-roslyn";
}

public sealed class AnalyzerRequest
{
    [JsonPropertyName("protocolVersion")]
    public string ProtocolVersion { get; set; } = ProtocolVersions.Current;

    [JsonPropertyName("requestId")]
    public string RequestId { get; set; } = "";

    [JsonPropertyName("command")]
    public string Command { get; set; } = "analyze";

    [JsonPropertyName("projectRoot")]
    public string ProjectRoot { get; set; } = "";

    [JsonPropertyName("backendRoot")]
    public string BackendRoot { get; set; } = "";

    [JsonPropertyName("features")]
    public List<string> Features { get; set; } = new();

    [JsonPropertyName("timeoutMs")]
    public int TimeoutMs { get; set; } = 60_000;

    [JsonPropertyName("maxOutputBytes")]
    public int MaxOutputBytes { get; set; } = 8_000_000;

    [JsonPropertyName("maxFiles")]
    public int MaxFiles { get; set; } = 2_000;

    [JsonPropertyName("maxFileBytes")]
    public int MaxFileBytes { get; set; } = 2_000_000;
}

public sealed class AnalyzerResponse
{
    [JsonPropertyName("protocolVersion")]
    public string ProtocolVersion { get; set; } = ProtocolVersions.Current;

    [JsonPropertyName("requestId")]
    public string RequestId { get; set; } = "";

    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("analyzerMode")]
    public string AnalyzerMode { get; set; } = "roslyn-semantic";

    [JsonPropertyName("error")]
    public AnalyzerError? Error { get; set; }

    [JsonPropertyName("capabilities")]
    public AnalyzerCapabilities? Capabilities { get; set; }

    [JsonPropertyName("filesScanned")]
    public List<string> FilesScanned { get; set; } = new();

    [JsonPropertyName("partialCoverage")]
    public bool PartialCoverage { get; set; }

    [JsonPropertyName("referenceResolution")]
    public string ReferenceResolution { get; set; } = "analyzer-framework-refs";

    [JsonPropertyName("endpoints")]
    public List<EndpointRecord> Endpoints { get; set; } = new();

    [JsonPropertyName("dtos")]
    public List<DtoRecord> Dtos { get; set; } = new();

    [JsonPropertyName("diRegistrations")]
    public List<DiRegistrationRecord> DiRegistrations { get; set; } = new();

    [JsonPropertyName("serviceDependencies")]
    public List<ServiceDependencyRecord> ServiceDependencies { get; set; } = new();

    [JsonPropertyName("businessRules")]
    public List<BusinessRuleEvidence> BusinessRules { get; set; } = new();

    [JsonPropertyName("authDeclarations")]
    public List<AuthDeclarationRecord> AuthDeclarations { get; set; } = new();

    [JsonPropertyName("efModels")]
    public List<EfModelRecord> EfModels { get; set; } = new();

    [JsonPropertyName("tests")]
    public List<TestMethodRecord> Tests { get; set; } = new();

    [JsonPropertyName("chunks")]
    public List<SourceChunkRecord> Chunks { get; set; } = new();

    [JsonPropertyName("diagnostics")]
    public List<DiagnosticRecord> Diagnostics { get; set; } = new();

    [JsonPropertyName("omissions")]
    public List<OmissionRecord> Omissions { get; set; } = new();

    [JsonPropertyName("analysisDurationMs")]
    public long AnalysisDurationMs { get; set; }
}

public sealed class AnalyzerError
{
    [JsonPropertyName("code")]
    public string Code { get; set; } = "";

    [JsonPropertyName("message")]
    public string Message { get; set; } = "";
}

public sealed class AnalyzerCapabilities
{
    [JsonPropertyName("protocolVersion")]
    public string ProtocolVersion { get; set; } = ProtocolVersions.Current;

    [JsonPropertyName("analyzerVersion")]
    public string AnalyzerVersion { get; set; } = "0.1.0";

    [JsonPropertyName("roslynVersion")]
    public string RoslynVersion { get; set; } = "4.11.0";

    [JsonPropertyName("features")]
    public List<string> Features { get; set; } = new()
    {
        "endpoints", "dtos", "di", "auth", "efcore", "tests", "chunks", "business-rules",
    };

    [JsonPropertyName("safety")]
    public List<string> Safety { get; set; } = new()
    {
        "no-target-execution",
        "no-msbuild-targets",
        "no-package-restore",
        "no-target-assembly-load",
        "no-source-generators",
        "bounded-output",
    };

    [JsonPropertyName("referenceMode")]
    public string ReferenceMode { get; set; } = "analyzer-framework-refs";
}

public sealed class SourceSpan
{
    [JsonPropertyName("file")]
    public string File { get; set; } = "";

    [JsonPropertyName("line")]
    public int Line { get; set; }

    [JsonPropertyName("column")]
    public int Column { get; set; }

    [JsonPropertyName("endLine")]
    public int? EndLine { get; set; }

    [JsonPropertyName("endColumn")]
    public int? EndColumn { get; set; }
}

public sealed class EndpointRecord
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("method")]
    public string? Method { get; set; }

    [JsonPropertyName("rawPath")]
    public string? RawPath { get; set; }

    [JsonPropertyName("canonicalPath")]
    public string? CanonicalPath { get; set; }

    [JsonPropertyName("controllerName")]
    public string ControllerName { get; set; } = "";

    [JsonPropertyName("handlerName")]
    public string HandlerName { get; set; } = "";

    [JsonPropertyName("handlerSymbol")]
    public string? HandlerSymbol { get; set; }

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "controller";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("routeParams")]
    public List<string> RouteParams { get; set; } = new();

    [JsonPropertyName("authMetadata")]
    public List<string> AuthMetadata { get; set; } = new();

    [JsonPropertyName("requestDtoName")]
    public string? RequestDtoName { get; set; }

    [JsonPropertyName("requestDtoFullName")]
    public string? RequestDtoFullName { get; set; }

    [JsonPropertyName("responseDtoName")]
    public string? ResponseDtoName { get; set; }

    [JsonPropertyName("responseDtoFullName")]
    public string? ResponseDtoFullName { get; set; }

    /// <summary>object, array, none, or unresolved. Null when the endpoint has no response contract.</summary>
    [JsonPropertyName("responseShape")]
    public string? ResponseShape { get; set; }

    [JsonPropertyName("serviceDependencies")]
    public List<string> ServiceDependencies { get; set; } = new();

    [JsonPropertyName("apiVersion")]
    public string? ApiVersion { get; set; }

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("confidence")]
    public string Confidence { get; set; } = "high";

    [JsonPropertyName("evidence")]
    public List<string> Evidence { get; set; } = new();

    [JsonPropertyName("unresolvedReason")]
    public string? UnresolvedReason { get; set; }
}

public sealed class DtoFieldRecord
{
    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("jsonName")]
    public string? JsonName { get; set; }

    /// <summary>attribute, camelCase-default, or unresolved.</summary>
    [JsonPropertyName("jsonNameSource")]
    public string? JsonNameSource { get; set; }

    [JsonPropertyName("typeText")]
    public string TypeText { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "unknown";

    [JsonPropertyName("required")]
    public bool Required { get; set; }

    /// <summary>attribute, positional-no-default, positional-default, non-nullable, or unresolved.</summary>
    [JsonPropertyName("requiredSource")]
    public string? RequiredSource { get; set; }

    [JsonPropertyName("nullable")]
    public bool Nullable { get; set; }

    [JsonPropertyName("itemTypeText")]
    public string? ItemTypeText { get; set; }

    [JsonPropertyName("itemKind")]
    public string? ItemKind { get; set; }

    [JsonPropertyName("inherited")]
    public bool Inherited { get; set; }

    /// <summary>string, numeric, or unresolved. Set only for enum fields.</summary>
    [JsonPropertyName("enumSerialization")]
    public string? EnumSerialization { get; set; }

    [JsonPropertyName("ignored")]
    public bool Ignored { get; set; }

    [JsonPropertyName("enumValues")]
    public List<string> EnumValues { get; set; } = new();

    [JsonPropertyName("validation")]
    public List<string> Validation { get; set; } = new();

    [JsonPropertyName("bindingSource")]
    public string? BindingSource { get; set; }

    [JsonPropertyName("span")]
    public SourceSpan? Span { get; set; }
}

public sealed class DtoRecord
{
    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("fullName")]
    public string? FullName { get; set; }

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "class";

    [JsonPropertyName("role")]
    public string Role { get; set; } = "unknown";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("fields")]
    public List<DtoFieldRecord> Fields { get; set; } = new();

    [JsonPropertyName("fluentValidationRules")]
    public List<string> FluentValidationRules { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("contractKind")]
    public string ContractKind { get; set; } = "declared";
}

public sealed class DiRegistrationRecord
{
    [JsonPropertyName("lifetime")]
    public string Lifetime { get; set; } = "";

    [JsonPropertyName("serviceType")]
    public string ServiceType { get; set; } = "";

    [JsonPropertyName("implementationType")]
    public string ImplementationType { get; set; } = "";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("ambiguous")]
    public bool Ambiguous { get; set; }
}

public sealed class ServiceDependencyRecord
{
    [JsonPropertyName("consumer")]
    public string Consumer { get; set; } = "";

    [JsonPropertyName("dependency")]
    public string Dependency { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "constructor";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";
}

public sealed class BusinessRuleEvidence
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("ownerSymbol")]
    public string OwnerSymbol { get; set; } = "";

    [JsonPropertyName("summary")]
    public string Summary { get; set; } = "";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("evidence")]
    public List<string> Evidence { get; set; } = new();
}

public sealed class AuthDeclarationRecord
{
    [JsonPropertyName("target")]
    public string Target { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("roles")]
    public List<string> Roles { get; set; } = new();

    [JsonPropertyName("policies")]
    public List<string> Policies { get; set; } = new();

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("securityGuarantee")]
    public string SecurityGuarantee { get; set; } = "none-static-observation-only";
}

public sealed class EfEntityPropertyRecord
{
    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("typeText")]
    public string TypeText { get; set; } = "";

    [JsonPropertyName("isKey")]
    public bool IsKey { get; set; }

    [JsonPropertyName("isForeignKey")]
    public bool IsForeignKey { get; set; }

    [JsonPropertyName("isNavigation")]
    public bool IsNavigation { get; set; }

    [JsonPropertyName("span")]
    public SourceSpan? Span { get; set; }
}

public sealed class EfModelRecord
{
    [JsonPropertyName("dbContextName")]
    public string? DbContextName { get; set; }

    [JsonPropertyName("entityName")]
    public string EntityName { get; set; } = "";

    [JsonPropertyName("dbSetName")]
    public string? DbSetName { get; set; }

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("properties")]
    public List<EfEntityPropertyRecord> Properties { get; set; } = new();

    [JsonPropertyName("operations")]
    public List<string> Operations { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";

    [JsonPropertyName("schemaGuarantee")]
    public string SchemaGuarantee { get; set; } = "declared-model-not-deployed-schema";
}

public sealed class TestMethodRecord
{
    [JsonPropertyName("framework")]
    public string Framework { get; set; } = "";

    [JsonPropertyName("className")]
    public string ClassName { get; set; } = "";

    [JsonPropertyName("methodName")]
    public string MethodName { get; set; } = "";

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("referencedSymbols")]
    public List<string> ReferencedSymbols { get; set; } = new();

    /// <summary>Legacy string assertions (F8/F10.1). Prefer structuredAssertions when present.</summary>
    [JsonPropertyName("assertions")]
    public List<string> Assertions { get; set; } = new();

    /// <summary>F10.2 additive structured assertions. Optional for backward compatibility.</summary>
    [JsonPropertyName("structuredAssertions")]
    public List<TestAssertionRecord> StructuredAssertions { get; set; } = new();

    [JsonPropertyName("isParameterized")]
    public bool IsParameterized { get; set; }

    [JsonPropertyName("parameterSource")]
    public string? ParameterSource { get; set; }

    [JsonPropertyName("inlineDataCount")]
    public int? InlineDataCount { get; set; }

    [JsonPropertyName("isSkipped")]
    public bool IsSkipped { get; set; }

    /// <summary>confirmed when attribute symbol resolved; inferred for syntax-only fallback.</summary>
    [JsonPropertyName("attributeRecognition")]
    public string AttributeRecognition { get; set; } = "confirmed";

    [JsonPropertyName("lifecycleNotes")]
    public List<string> LifecycleNotes { get; set; } = new();

    [JsonPropertyName("mockInteractions")]
    public List<string> MockInteractions { get; set; } = new();

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";
}

/// <summary>F10.2 additive structured assertion observation (protocol-compatible extension).</summary>
public sealed class TestAssertionRecord
{
    [JsonPropertyName("api")]
    public string Api { get; set; } = "";

    [JsonPropertyName("category")]
    public string Category { get; set; } = "other";

    [JsonPropertyName("polarity")]
    public string Polarity { get; set; } = "positive";

    [JsonPropertyName("actual")]
    public string? Actual { get; set; }

    [JsonPropertyName("expected")]
    public string? Expected { get; set; }

    [JsonPropertyName("expectedException")]
    public string? ExpectedException { get; set; }

    [JsonPropertyName("span")]
    public SourceSpan? Span { get; set; }

    [JsonPropertyName("unresolvedReason")]
    public string? UnresolvedReason { get; set; }

    [JsonPropertyName("text")]
    public string Text { get; set; } = "";
}

public sealed class SourceChunkRecord
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("symbol")]
    public string? Symbol { get; set; }

    [JsonPropertyName("span")]
    public SourceSpan Span { get; set; } = new();

    [JsonPropertyName("content")]
    public string Content { get; set; } = "";

    [JsonPropertyName("contentHash")]
    public string ContentHash { get; set; } = "";

    [JsonPropertyName("fileHash")]
    public string FileHash { get; set; } = "";

    [JsonPropertyName("truncated")]
    public bool Truncated { get; set; }

    [JsonPropertyName("untrustedSourceData")]
    public bool UntrustedSourceData { get; set; } = true;

    [JsonPropertyName("parentChunkId")]
    public string? ParentChunkId { get; set; }
}

public sealed class DiagnosticRecord
{
    [JsonPropertyName("severity")]
    public string Severity { get; set; } = "warning";

    [JsonPropertyName("code")]
    public string Code { get; set; } = "";

    [JsonPropertyName("message")]
    public string Message { get; set; } = "";

    [JsonPropertyName("span")]
    public SourceSpan? Span { get; set; }

    [JsonPropertyName("provenance")]
    public string Provenance { get; set; } = "observed";
}

public sealed class OmissionRecord
{
    [JsonPropertyName("code")]
    public string Code { get; set; } = "";

    [JsonPropertyName("message")]
    public string Message { get; set; } = "";

    [JsonPropertyName("span")]
    public SourceSpan? Span { get; set; }
}
