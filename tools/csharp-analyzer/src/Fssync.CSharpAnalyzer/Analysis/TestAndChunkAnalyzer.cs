using System.Security.Cryptography;
using System.Text;
using Fssync.CSharpAnalyzer.Protocol;
using Fssync.CSharpAnalyzer.Safety;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class TestAnalyzer
{
    private static readonly HashSet<string> TestAttributes = new(StringComparer.Ordinal)
    {
        "FactAttribute", "TheoryAttribute", // xUnit
        "TestAttribute", "TestMethodAttribute", // NUnit / MSTest
        "TestCaseAttribute", "DataTestMethodAttribute",
    };

    private static readonly HashSet<string> SkipAttributes = new(StringComparer.Ordinal)
    {
        "FactAttribute", // Trait Skip checked separately via named args — Fact itself isn't skip
        "SkipAttribute",
        "IgnoreAttribute",
    };

    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);

            foreach (var methodDecl in root.DescendantNodes().OfType<MethodDeclarationSyntax>())
            {
                var method = model.GetDeclaredSymbol(methodDecl, ct);
                if (method is null) continue;

                var semanticAttr = method.GetAttributes()
                    .FirstOrDefault(a => a.AttributeClass is not null && TestAttributes.Contains(a.AttributeClass.Name));
                string? attrName = semanticAttr?.AttributeClass?.Name;
                var recognition = "confirmed";
                if (attrName is null)
                {
                    // Syntax fallback when xUnit/NUnit/MSTest metadata refs are unavailable.
                    attrName = methodDecl.AttributeLists
                        .SelectMany(a => a.Attributes)
                        .Select(a => a.Name.ToString())
                        .Select(n => n.Contains('.') ? n.Split('.').Last() : n)
                        .Select(n => n.EndsWith("Attribute", StringComparison.Ordinal) ? n : n + "Attribute")
                        .FirstOrDefault(n => TestAttributes.Contains(n));
                    if (attrName is null) continue;
                    recognition = "inferred";
                }

                var framework = attrName switch
                {
                    "FactAttribute" or "TheoryAttribute" => "xunit",
                    "TestMethodAttribute" or "DataTestMethodAttribute" => "mstest",
                    _ => "nunit",
                };

                var refs = new HashSet<string>(StringComparer.Ordinal);
                var assertions = new List<string>();
                var structured = new List<TestAssertionRecord>();
                var mockInteractions = new List<string>();

                foreach (var id in methodDecl.DescendantNodes().OfType<IdentifierNameSyntax>())
                {
                    var sym = model.GetSymbolInfo(id, ct).Symbol;
                    if (sym is IMethodSymbol or INamedTypeSymbol or IPropertySymbol)
                    {
                        var display = sym.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
                        if (!display.StartsWith("Xunit", StringComparison.Ordinal) &&
                            !display.StartsWith("NUnit", StringComparison.Ordinal) &&
                            !display.StartsWith("Microsoft.VisualStudio.TestTools", StringComparison.Ordinal) &&
                            !display.StartsWith("Moq", StringComparison.Ordinal) &&
                            !display.StartsWith("NSubstitute", StringComparison.Ordinal))
                        {
                            refs.Add(display);
                        }
                    }
                }

                foreach (var inv in methodDecl.DescendantNodes().OfType<InvocationExpressionSyntax>())
                {
                    var text = inv.ToString();
                    if (text.StartsWith("Assert.", StringComparison.Ordinal) ||
                        text.StartsWith("ClassicAssert.", StringComparison.Ordinal) ||
                        text.Contains("Should", StringComparison.Ordinal))
                    {
                        assertions.Add(text.Length > 160 ? text[..160] : text);
                        structured.Add(ParseAssertion(inv, model, relative, ct, framework));
                    }

                    if (text.Contains(".Verify(", StringComparison.Ordinal) ||
                        text.Contains(".Received(", StringComparison.Ordinal) ||
                        text.Contains(".DidNotReceive(", StringComparison.Ordinal))
                    {
                        var clipped = text.Length > 160 ? text[..160] : text;
                        mockInteractions.Add(clipped);
                        structured.Add(new TestAssertionRecord
                        {
                            Api = text.Contains(".Verify(", StringComparison.Ordinal) ? "Moq.Verify" : "NSubstitute.Received",
                            Category = "mock-interaction",
                            Polarity = text.Contains("DidNotReceive", StringComparison.Ordinal) ? "negative" : "positive",
                            Text = clipped,
                            Span = SpanOfNode(inv, relative),
                        });
                    }
                }

                var (isParameterized, parameterSource, inlineCount) = ReadParameterized(methodDecl, attrName, semanticAttr);
                var isSkipped = ReadSkipped(methodDecl, semanticAttr);
                var lifecycle = ReadLifecycleNotes(method.ContainingType, model, ct);

                response.Tests.Add(new TestMethodRecord
                {
                    Framework = framework,
                    ClassName = method.ContainingType?.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)
                        ?? method.ContainingType?.Name
                        ?? "Unknown",
                    MethodName = method.Name,
                    Span = SpanOf(method, relative),
                    ReferencedSymbols = refs.OrderBy(r => r, StringComparer.Ordinal).Take(40).ToList(),
                    Assertions = assertions.Distinct(StringComparer.Ordinal).Take(30).ToList(),
                    StructuredAssertions = structured.Take(40).ToList(),
                    IsParameterized = isParameterized,
                    ParameterSource = parameterSource,
                    InlineDataCount = inlineCount,
                    IsSkipped = isSkipped,
                    AttributeRecognition = recognition,
                    LifecycleNotes = lifecycle,
                    MockInteractions = mockInteractions.Distinct(StringComparer.Ordinal).Take(20).ToList(),
                    Provenance = recognition == "confirmed" ? "observed" : "inferred",
                });
            }
        }

        response.Tests = response.Tests
            .OrderBy(t => t.Span.File, StringComparer.Ordinal)
            .ThenBy(t => t.ClassName, StringComparer.Ordinal)
            .ThenBy(t => t.MethodName, StringComparer.Ordinal)
            .ToList();
    }

    private static (bool isParameterized, string? source, int? inlineCount) ReadParameterized(
        MethodDeclarationSyntax methodDecl,
        string attrName,
        AttributeData? semanticAttr)
    {
        if (attrName is "TheoryAttribute" or "TestCaseAttribute" or "DataTestMethodAttribute")
        {
            var inlineAttrs = methodDecl.AttributeLists
                .SelectMany(a => a.Attributes)
                .Where(a =>
                {
                    var n = a.Name.ToString();
                    n = n.Contains('.') ? n.Split('.').Last() : n;
                    return n is "InlineData" or "InlineDataAttribute"
                        or "TestCase" or "TestCaseAttribute"
                        or "DataRow" or "DataRowAttribute";
                })
                .ToList();

            var memberData = methodDecl.AttributeLists
                .SelectMany(a => a.Attributes)
                .Select(a =>
                {
                    var n = a.Name.ToString();
                    n = n.Contains('.') ? n.Split('.').Last() : n;
                    return n;
                })
                .FirstOrDefault(n =>
                    n is "MemberData" or "MemberDataAttribute"
                        or "ClassData" or "ClassDataAttribute"
                        or "TestCaseSource" or "TestCaseSourceAttribute"
                        or "DynamicData" or "DynamicDataAttribute");

            if (memberData is not null)
            {
                return (true, memberData.Replace("Attribute", "", StringComparison.Ordinal), null);
            }

            if (inlineAttrs.Count > 0)
            {
                var label = attrName switch
                {
                    "TheoryAttribute" => "InlineData",
                    "DataTestMethodAttribute" => "DataRow",
                    _ => "TestCase",
                };
                return (true, label, inlineAttrs.Count);
            }

            return (true, "theory-or-data", null);
        }

        // NUnit [TestCase] on Test methods
        var testCases = methodDecl.AttributeLists
            .SelectMany(a => a.Attributes)
            .Count(a =>
            {
                var n = a.Name.ToString();
                n = n.Contains('.') ? n.Split('.').Last() : n;
                return n is "TestCase" or "TestCaseAttribute" or "DataRow" or "DataRowAttribute";
            });
        if (testCases > 0)
        {
            return (true, "TestCase", testCases);
        }

        _ = semanticAttr;
        return (false, null, null);
    }

    private static bool ReadSkipped(MethodDeclarationSyntax methodDecl, AttributeData? semanticAttr)
    {
        if (semanticAttr is not null)
        {
            foreach (var named in semanticAttr.NamedArguments)
            {
                if (named.Key is "Skip" && named.Value.Value is string s && !string.IsNullOrEmpty(s))
                    return true;
            }
        }

        foreach (var attr in methodDecl.AttributeLists.SelectMany(a => a.Attributes))
        {
            var n = attr.Name.ToString();
            n = n.Contains('.') ? n.Split('.').Last() : n;
            if (n is "Ignore" or "IgnoreAttribute" or "Skip" or "SkipAttribute") return true;
            // [Fact(Skip = "...")]
            if (attr.ArgumentList is not null)
            {
                foreach (var arg in attr.ArgumentList.Arguments)
                {
                    if (arg.NameEquals?.Name.Identifier.Text == "Skip") return true;
                }
            }
        }

        return false;
    }

    private static List<string> ReadLifecycleNotes(INamedTypeSymbol? type, SemanticModel model, CancellationToken ct)
    {
        var notes = new List<string>();
        if (type is null) return notes;

        foreach (var ctor in type.Constructors)
        {
            if (ctor.DeclaringSyntaxReferences.Length > 0 && !ctor.IsImplicitlyDeclared)
            {
                notes.Add($"constructor:{ctor.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)}");
            }
        }

        foreach (var iface in type.AllInterfaces)
        {
            var name = iface.Name;
            if (name is "IClassFixture" or "ICollectionFixture" or "IAsyncLifetime" or "IDisposable")
            {
                notes.Add($"fixture-interface:{iface.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)}");
            }
        }

        foreach (var member in type.GetMembers().OfType<IMethodSymbol>())
        {
            foreach (var attr in member.GetAttributes())
            {
                var an = attr.AttributeClass?.Name;
                if (an is "SetUpAttribute" or "TearDownAttribute" or "OneTimeSetUpAttribute"
                    or "OneTimeTearDownAttribute" or "TestInitializeAttribute" or "TestCleanupAttribute"
                    or "ClassInitializeAttribute" or "ClassCleanupAttribute")
                {
                    notes.Add($"lifecycle-attr:{an}:{member.Name}");
                }
            }
        }

        _ = model;
        _ = ct;
        return notes.Distinct(StringComparer.Ordinal).OrderBy(n => n, StringComparer.Ordinal).Take(20).ToList();
    }

    private static TestAssertionRecord ParseAssertion(
        InvocationExpressionSyntax inv,
        SemanticModel model,
        string relative,
        CancellationToken ct,
        string framework)
    {
        var text = inv.ToString();
        var clipped = text.Length > 160 ? text[..160] : text;
        var span = SpanOfNode(inv, relative);

        // FluentAssertions: x.Should().Be(...)
        if (text.Contains(".Should(", StringComparison.Ordinal) || text.Contains(".Should.", StringComparison.Ordinal))
        {
            return new TestAssertionRecord
            {
                Api = "FluentAssertions",
                Category = "other",
                Polarity = "positive",
                Text = clipped,
                Span = span,
                UnresolvedReason = "FluentAssertions recognized but semantics are not comprehensively interpreted in F10.2",
            };
        }

        var symbol = model.GetSymbolInfo(inv, ct).Symbol as IMethodSymbol;
        var apiName = symbol?.Name ?? ExtractAssertMethodName(inv);
        var containing = symbol?.ContainingType?.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)
            ?? (text.StartsWith("ClassicAssert.", StringComparison.Ordinal) ? "ClassicAssert" : "Assert");

        var args = inv.ArgumentList.Arguments;
        string? actual = null;
        string? expected = null;
        string? expectedException = null;
        var polarity = "positive";
        var category = "other";

        // xUnit Assert.Equal(expected, actual) — expected first
        // NUnit Assert.AreEqual(expected, actual) — expected first
        // MSTest Assert.AreEqual(expected, actual) — expected first
        switch (apiName)
        {
            case "Equal":
            case "AreEqual":
                category = "equality";
                expected = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString();
                break;
            case "NotEqual":
            case "AreNotEqual":
                category = "equality";
                polarity = "negative";
                expected = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString();
                break;
            case "True":
            case "IsTrue":
                category = "truthiness";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "true";
                break;
            case "False":
            case "IsFalse":
                category = "truthiness";
                polarity = "negative";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "false";
                break;
            case "Null":
            case "IsNull":
                category = "truthiness";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "null";
                break;
            case "NotNull":
            case "IsNotNull":
                category = "truthiness";
                polarity = "negative";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "null";
                break;
            case "Empty":
                category = "equality";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "empty";
                break;
            case "NotEmpty":
                category = "equality";
                polarity = "negative";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "empty";
                break;
            case "Contains":
                category = "equality";
                // xUnit Assert.Contains(expected, collection) — expected substring/item first
                expected = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString();
                break;
            case "DoesNotContain":
                category = "equality";
                polarity = "negative";
                expected = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString();
                break;
            case "Single":
                category = "equality";
                actual = args.ElementAtOrDefault(0)?.ToString();
                expected = "single-element";
                break;
            case "IsType":
            case "IsInstanceOfType":
            case "IsAssignableFrom":
                category = "equality";
                expected = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString();
                break;
            case "Throws":
            case "ThrowsAsync":
            case "ThrowsException":
            case "ThrowsExceptionAsync":
            case "Catch":
            case "CatchAsync":
                category = "exception";
                expectedException = args.ElementAtOrDefault(0)?.ToString();
                actual = args.ElementAtOrDefault(1)?.ToString() ?? args.ElementAtOrDefault(0)?.ToString();
                break;
            case "All":
                category = "other";
                actual = args.ElementAtOrDefault(0)?.ToString();
                break;
            default:
                category = "unresolved";
                break;
        }

        _ = framework;
        return new TestAssertionRecord
        {
            Api = $"{containing}.{apiName}",
            Category = category,
            Polarity = polarity,
            Actual = Truncate(actual, 120),
            Expected = Truncate(expected, 120),
            ExpectedException = Truncate(expectedException, 120),
            Text = clipped,
            Span = span,
            UnresolvedReason = apiName == "All"
                ? "Assert.All body not expanded"
                : category == "unresolved"
                    ? $"Unrecognized assertion API: {apiName}"
                    : null,
        };
    }

    private static string ExtractAssertMethodName(InvocationExpressionSyntax inv)
    {
        return inv.Expression switch
        {
            MemberAccessExpressionSyntax ma => ma.Name.Identifier.Text,
            IdentifierNameSyntax id => id.Identifier.Text,
            _ => "Unknown",
        };
    }

    private static string? Truncate(string? value, int max) =>
        value is null ? null : value.Length <= max ? value : value[..max] + "…";

    private static SourceSpan SpanOf(ISymbol symbol, string relative)
    {
        var loc = symbol.Locations.FirstOrDefault(l => l.IsInSource);
        if (loc is null) return new SourceSpan { File = relative, Line = 1, Column = 1 };
        var lineSpan = loc.GetLineSpan();
        return new SourceSpan
        {
            File = relative,
            Line = lineSpan.StartLinePosition.Line + 1,
            Column = lineSpan.StartLinePosition.Character + 1,
            EndLine = lineSpan.EndLinePosition.Line + 1,
            EndColumn = lineSpan.EndLinePosition.Character + 1,
        };
    }

    private static SourceSpan SpanOfNode(SyntaxNode node, string relative)
    {
        var lineSpan = node.GetLocation().GetLineSpan();
        return new SourceSpan
        {
            File = relative,
            Line = lineSpan.StartLinePosition.Line + 1,
            Column = lineSpan.StartLinePosition.Character + 1,
            EndLine = lineSpan.EndLinePosition.Line + 1,
            EndColumn = lineSpan.EndLinePosition.Character + 1,
        };
    }
}

public static class ChunkAnalyzer
{
    private const int MaxChunkChars = 6_000;

    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        var fileHashes = analysis.Files.ToDictionary(f => f.RelativePath, f => f.ContentHash, StringComparer.Ordinal);

        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var root = tree.GetCompilationUnitRoot(ct);
            var fileHash = fileHashes.GetValueOrDefault(relative, "");

            foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
            {
                AddChunk(response, relative, fileHash, "type", typeDecl.Identifier.Text, typeDecl);

                foreach (var ctor in typeDecl.Members.OfType<ConstructorDeclarationSyntax>())
                    AddChunk(response, relative, fileHash, "constructor", $"{typeDecl.Identifier.Text}.ctor", ctor);

                foreach (var method in typeDecl.Members.OfType<MethodDeclarationSyntax>())
                {
                    var name = $"{typeDecl.Identifier.Text}.{method.Identifier.Text}";
                    var kind = InferMethodKind(typeDecl, method);
                    if (method.Span.Length <= MaxChunkChars)
                    {
                        AddChunk(response, relative, fileHash, kind, name, method);
                    }
                    else
                    {
                        var parentId = ChunkId(relative, kind, name, method);
                        AddChunk(response, relative, fileHash, kind, name, method, truncated: true, maxChars: MaxChunkChars);
                        foreach (var ifStmt in method.DescendantNodes().OfType<IfStatementSyntax>().Take(20))
                        {
                            AddChunk(response, relative, fileHash, "business-rule-block",
                                $"{name}#if@{ifStmt.GetLocation().GetLineSpan().StartLinePosition.Line + 1}",
                                ifStmt, parentChunkId: parentId);
                        }
                    }
                }

                foreach (var prop in typeDecl.Members.OfType<PropertyDeclarationSyntax>())
                    AddChunk(response, relative, fileHash, "property",
                        $"{typeDecl.Identifier.Text}.{prop.Identifier.Text}", prop);
            }
        }

        response.Chunks = response.Chunks
            .OrderBy(c => c.Id, StringComparer.Ordinal)
            .ToList();
    }

    private static string InferMethodKind(TypeDeclarationSyntax typeDecl, MethodDeclarationSyntax method)
    {
        var typeName = typeDecl.Identifier.Text;
        if (typeName.EndsWith("Controller", StringComparison.Ordinal)) return "endpoint-handler";
        if (typeName.EndsWith("Validator", StringComparison.Ordinal)) return "validation-rule";
        if (method.Identifier.Text == "OnModelCreating") return "ef-configuration";
        if (method.AttributeLists.ToString().Contains("Fact", StringComparison.Ordinal) ||
            method.AttributeLists.ToString().Contains("Test", StringComparison.Ordinal))
            return "test-method";
        return "method";
    }

    private static void AddChunk(
        AnalyzerResponse response,
        string relative,
        string fileHash,
        string kind,
        string symbol,
        SyntaxNode node,
        bool truncated = false,
        int? maxChars = null,
        string? parentChunkId = null)
    {
        var text = node.ToFullString();
        var wasTruncated = truncated;
        if (maxChars is int max && text.Length > max)
        {
            text = text[..max];
            wasTruncated = true;
        }

        var span = SpanOfNode(node, relative);
        var id = ChunkId(relative, kind, symbol, node);
        response.Chunks.Add(new SourceChunkRecord
        {
            Id = id,
            Kind = kind,
            Symbol = symbol,
            Span = span,
            Content = text,
            ContentHash = SafeFileDiscovery.Sha256Hex(text),
            FileHash = fileHash,
            Truncated = wasTruncated,
            UntrustedSourceData = true,
            ParentChunkId = parentChunkId,
        });
    }

    private static string ChunkId(string relative, string kind, string symbol, SyntaxNode node)
    {
        var line = node.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
        var raw = $"{relative}|{kind}|{symbol}|{line}";
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant()[..16];
        return $"csharp-chunk:{hash}";
    }

    private static SourceSpan SpanOfNode(SyntaxNode node, string relative)
    {
        var lineSpan = node.GetLocation().GetLineSpan();
        return new SourceSpan
        {
            File = relative,
            Line = lineSpan.StartLinePosition.Line + 1,
            Column = lineSpan.StartLinePosition.Character + 1,
            EndLine = lineSpan.EndLinePosition.Line + 1,
            EndColumn = lineSpan.EndLinePosition.Character + 1,
        };
    }
}
