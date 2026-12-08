using System.Text.Json;
using Fssync.CSharpAnalyzer.Analysis;
using Fssync.CSharpAnalyzer.Protocol;

namespace Fssync.CSharpAnalyzer.Tests;

public class AnalyzerHostTests
{
    [Fact]
    public void Capabilities_returns_protocol_and_safety()
    {
        var response = AnalysisHost.Handle(new AnalyzerRequest
        {
            ProtocolVersion = ProtocolVersions.Current,
            RequestId = "t1",
            Command = "capabilities",
        });

        Assert.True(response.Ok);
        Assert.Equal(ProtocolVersions.Current, response.ProtocolVersion);
        Assert.Contains("no-target-execution", response.Capabilities!.Safety);
        Assert.Contains("endpoints", response.Capabilities.Features);
    }

    [Fact]
    public void Protocol_mismatch_fails_explicitly()
    {
        var response = AnalysisHost.Handle(new AnalyzerRequest
        {
            ProtocolVersion = "0.0.0",
            RequestId = "t2",
            Command = "ping",
        });

        Assert.False(response.Ok);
        Assert.Equal("PROTOCOL_VERSION_MISMATCH", response.Error!.Code);
    }

    [Fact]
    public void Analyze_sample_extracts_endpoints_dtos_di_auth_ef()
    {
        var root = CreateSampleProject();
        try
        {
            var response = AnalysisHost.Handle(new AnalyzerRequest
            {
                ProtocolVersion = ProtocolVersions.Current,
                RequestId = "t3",
                Command = "analyze",
                ProjectRoot = root,
                BackendRoot = Path.Combine(root, "backend"),
                Features = ["endpoints", "dtos", "di", "auth", "efcore", "business-rules", "tests", "chunks"],
                TimeoutMs = 60_000,
            });

            Assert.True(response.Ok, response.Error?.Message);
            Assert.Equal("roslyn-semantic", response.AnalyzerMode);
            Assert.Contains(response.Endpoints, e => e.Method == "GET" && e.CanonicalPath == "/api/orders/{id}");
            Assert.Contains(response.Endpoints, e => e.Method == "POST" && e.CanonicalPath == "/api/orders");
            Assert.Contains(response.Endpoints, e => e.Method == "DELETE" && e.AuthMetadata.Any(a => a.Contains("CanDeleteOrders")));
            Assert.Contains(response.Endpoints, e => e.Kind == "minimal-api" && e.CanonicalPath == "/api/v2/orders/{id}");
            Assert.Contains(response.Endpoints, e => e.Method == "POST" && e.CanonicalPath == "/api/v2/orders" && e.RequestDtoName == "CreateOrderRequest");
            Assert.Contains(response.Dtos, d => d.Name == "CreateOrderRequest" && d.Fields.Any(f => f.Name == "Sku" && f.JsonName == "sku" && f.JsonNameSource == "attribute"));
            Assert.Contains(response.Dtos, d => d.Name == "CreateOrderRequest" && d.Fields.Any(f => f.Name == "CustomerId" && f.Required && f.JsonName == "customerId"));
            Assert.Contains(response.DiRegistrations, d => d.ServiceType.Contains("IOrderService") && d.Lifetime == "Scoped");
            Assert.Contains(response.AuthDeclarations, a => a.Kind == "Authorize" || a.Roles.Count > 0);
            Assert.Contains(response.EfModels, e => e.EntityName == "OrderEntity" && e.DbSetName == "Orders");
            Assert.Contains(response.BusinessRules, b => b.Kind is "exception-path" or "guard-clause" or "early-return");
            Assert.NotEmpty(response.Chunks);
            Assert.All(response.Chunks, c => Assert.True(c.UntrustedSourceData));
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { /* ignore */ }
        }
    }

    [Fact]
    public void Analyze_does_not_fabricate_dynamic_routes()
    {
        var root = Path.Combine(Path.GetTempPath(), "fssync-roslyn-" + Guid.NewGuid().ToString("N"));
        var backend = Path.Combine(root, "backend");
        Directory.CreateDirectory(backend);
        File.WriteAllText(Path.Combine(backend, "Dynamic.cs"), """
            using Microsoft.AspNetCore.Builder;
            public static class Dyn {
              public static void Map(WebApplication app, string route) {
                app.MapGet(route, () => "x");
              }
            }
            """);
        try
        {
            var response = AnalysisHost.Handle(new AnalyzerRequest
            {
                ProtocolVersion = ProtocolVersions.Current,
                RequestId = "t4",
                Command = "analyze",
                ProjectRoot = root,
                BackendRoot = backend,
                Features = ["endpoints"],
            });
            Assert.True(response.Ok);
            Assert.DoesNotContain(response.Endpoints, e => e.CanonicalPath is not null && e.Method == "GET");
            Assert.Contains(response.Diagnostics, d => d.Code == "ASPNET_DYNAMIC_MINIMAL_API_ROUTE");
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }

    [Fact]
    public void Analyze_contract_accuracy_fixture_fixes_route_and_dto_metadata()
    {
        var root = Path.Combine(Path.GetTempPath(), "fssync-roslyn-" + Guid.NewGuid().ToString("N"));
        var backend = Path.Combine(root, "backend");
        Directory.CreateDirectory(backend);
        var fixture = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "Fixtures", "ContractAccuracy.cs.txt"));
        if (!File.Exists(fixture))
            fixture = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "Fixtures", "ContractAccuracy.cs.txt"));
        File.Copy(fixture, Path.Combine(backend, "ContractAccuracy.cs"));
        try
        {
            var response = AnalysisHost.Handle(new AnalyzerRequest
            {
                ProtocolVersion = ProtocolVersions.Current,
                RequestId = "contract-accuracy",
                Command = "analyze",
                ProjectRoot = root,
                BackendRoot = backend,
                Features = ["endpoints", "dtos"],
                TimeoutMs = 60_000,
            });

            Assert.True(response.Ok, response.Error?.Message);
            var list = Assert.Single(response.Endpoints, e => e.Method == "GET");
            Assert.Equal("/admin/users", list.CanonicalPath);
            Assert.Equal("UserItemResponse", list.ResponseDtoName);
            Assert.Equal("array", list.ResponseShape);

            var create = Assert.Single(response.Endpoints, e => e.Method == "POST");
            Assert.Equal("/admin/users/notes", create.CanonicalPath);
            Assert.Equal("CreateNoteRequest", create.RequestDtoName);
            Assert.Equal("NoteResponse", create.ResponseDtoName);
            Assert.Equal("NoteResponse", create.ResponseDtoFullName);
            Assert.Equal("object", create.ResponseShape);

            var roleChange = Assert.Single(response.Endpoints, e => e.Method == "PUT");
            Assert.Equal("/roles/{id}", roleChange.CanonicalPath);
            Assert.Equal("RoleChange", roleChange.RequestDtoName);

            var request = Assert.Single(response.Dtos, d => d.Name == "CreateNoteRequest");
            Assert.Contains(request.Fields, f => f.Name == "Title" && f.Required && f.RequiredSource == "positional-no-default" && f.JsonName == "title" && f.Validation.Contains("MinimumLength:3") && f.Validation.Contains("MaximumLength:80"));
            Assert.Contains(request.Fields, f => f.Name == "Summary" && f.Nullable && f.Required && f.RequiredSource == "positional-no-default");
            Assert.Contains(request.Fields, f => f.Name == "Featured" && !f.Required && f.RequiredSource == "positional-default" && f.Nullable);
            Assert.Contains(request.Fields, f => f.Name == "Sku" && f.JsonName == "sku" && f.JsonNameSource == "attribute");
            Assert.Contains(request.Fields, f => f.Name == "InternalNote" && f.Ignored);
            Assert.Contains(request.Fields, f => f.Name == "CategoryId" && f.Kind == "string");
            Assert.Contains(request.Fields, f => f.Name == "Priority" && f.Kind == "number" && f.Required);

            var user = Assert.Single(response.Dtos, d => d.Name == "UserItemResponse");
            Assert.Contains(user.Fields, f => f.Name == "Name" && f.Inherited && f.JsonName == "name");
            Assert.Contains(user.Fields, f => f.Name == "CreatedAt" && f.Kind == "string");

            var note = Assert.Single(response.Dtos, d => d.FullName == "NoteResponse");
            Assert.Contains(response.Dtos, d => d.FullName == "DecoyDtos.NoteResponse" && d.Fields.Any(f => f.Name == "OnlyNested"));
            Assert.Contains(note.Fields, f => f.Name == "Tags" && f.Kind == "array" && f.ItemKind == "string");
            Assert.Contains(note.Fields, f => f.Name == "State" && f.Kind == "enum" && f.EnumSerialization == "string" && f.EnumValues.Contains("Draft"));
            Assert.Contains(note.Fields, f => f.Name == "UnconfirmedState" && f.EnumSerialization == "unresolved");

            var annotation = Assert.Single(response.Dtos, d => d.Name == "AnnotationBody");
            Assert.Contains(annotation.Fields, f => f.Name == "Email" && f.Required && f.RequiredSource == "attribute" && f.Validation.Contains("MinLength:2") && f.Validation.Contains("EmailAddress"));
            Assert.Contains(annotation.Fields, f => f.Name == "Nickname" && f.Nullable && !f.Required);
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { /* ignore */ }
        }
    }

    private static string CreateSampleProject()
    {
        var root = Path.Combine(Path.GetTempPath(), "fssync-roslyn-" + Guid.NewGuid().ToString("N"));
        var backend = Path.Combine(root, "backend");
        Directory.CreateDirectory(backend);
        var fixture = Path.Combine(AppContext.BaseDirectory, "Fixtures", "SampleApi.cs.txt");
        if (!File.Exists(fixture))
        {
            // Fallback: locate from source tree relative to test assembly.
            var alt = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "Fixtures", "SampleApi.cs.txt"));
            fixture = alt;
        }
        File.Copy(fixture, Path.Combine(backend, "SampleApi.cs"));
        return root;
    }
}
