using Fssync.CSharpAnalyzer.Protocol;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class DiAndBusinessAnalyzer
{
    private static readonly HashSet<string> LifetimeMethods = new(StringComparer.Ordinal)
    {
        "AddScoped", "AddTransient", "AddSingleton",
    };

    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);

            ExtractDiRegistrations(relative, root, model, response, ct);
            ExtractConstructorInjection(relative, root, model, response, ct);
            ExtractBusinessRules(relative, root, model, response, ct);
            ExtractMediatR(relative, root, model, response, ct);
        }

        DetectAmbiguousRegistrations(response);

        response.DiRegistrations = response.DiRegistrations
            .OrderBy(d => d.Span.File, StringComparer.Ordinal)
            .ThenBy(d => d.Span.Line)
            .ThenBy(d => d.ServiceType, StringComparer.Ordinal)
            .ToList();
        response.ServiceDependencies = response.ServiceDependencies
            .OrderBy(d => d.Span.File, StringComparer.Ordinal)
            .ThenBy(d => d.Consumer, StringComparer.Ordinal)
            .ThenBy(d => d.Dependency, StringComparer.Ordinal)
            .ToList();
        response.BusinessRules = response.BusinessRules
            .OrderBy(b => b.Id, StringComparer.Ordinal)
            .ToList();
    }

    private static void ExtractDiRegistrations(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var name = GetInvocationName(invocation);
            if (name is null || !LifetimeMethods.Contains(name)) continue;

            string? serviceType = null;
            string? implType = null;

            if (invocation.Expression is MemberAccessExpressionSyntax
                {
                    Name: GenericNameSyntax { TypeArgumentList.Arguments.Count: >= 1 } generic
                })
            {
                serviceType = generic.TypeArgumentList.Arguments[0].ToString();
                implType = generic.TypeArgumentList.Arguments.Count >= 2
                    ? generic.TypeArgumentList.Arguments[1].ToString()
                    : serviceType;
            }
            else if (invocation.ArgumentList.Arguments.Count >= 1)
            {
                // Factory / non-generic — report unresolved rather than fabricate.
                var span = SpanOfNode(invocation, relative);
                response.Omissions.Add(new OmissionRecord
                {
                    Code = "ASPNET_DI_FACTORY_OR_NONGENERIC",
                    Message = $"{name} registration is factory-based or non-generic and not fully resolved.",
                    Span = span,
                });
                continue;
            }

            if (serviceType is null || implType is null) continue;

            response.DiRegistrations.Add(new DiRegistrationRecord
            {
                Lifetime = name.Replace("Add", "", StringComparison.Ordinal),
                ServiceType = serviceType,
                ImplementationType = implType,
                Span = SpanOfNode(invocation, relative),
                Provenance = "observed",
            });
        }
    }

    private static void ExtractConstructorInjection(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var typeSymbol = model.GetDeclaredSymbol(typeDecl, ct) as INamedTypeSymbol;
            if (typeSymbol is null) continue;

            // Primary constructor parameters on class declaration.
            if (typeDecl.ParameterList is { } primary)
            {
                foreach (var param in primary.Parameters)
                {
                    var pSymbol = model.GetDeclaredSymbol(param, ct);
                    if (pSymbol is null) continue;
                    response.ServiceDependencies.Add(new ServiceDependencyRecord
                    {
                        Consumer = typeSymbol.Name,
                        Dependency = pSymbol.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                        Kind = "primary-constructor",
                        Span = SpanOfNode(param, relative),
                        Provenance = "observed",
                    });
                }
            }

            foreach (var ctor in typeSymbol.Constructors.Where(c => !c.IsStatic && c.Parameters.Length > 0))
            {
                // Skip record copy constructors etc.
                if (ctor.DeclaringSyntaxReferences.Length == 0) continue;
                foreach (var p in ctor.Parameters)
                {
                    response.ServiceDependencies.Add(new ServiceDependencyRecord
                    {
                        Consumer = typeSymbol.Name,
                        Dependency = p.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                        Kind = "constructor",
                        Span = SpanOf(p, relative),
                        Provenance = "observed",
                    });
                }
            }
        }
    }

    private static void ExtractBusinessRules(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var methodDecl in root.DescendantNodes().OfType<MethodDeclarationSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var method = model.GetDeclaredSymbol(methodDecl, ct);
            if (method is null || methodDecl.Body is null) continue;
            var owner = method.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);

            foreach (var ifStmt in methodDecl.Body.DescendantNodes().OfType<IfStatementSyntax>())
            {
                var cond = ifStmt.Condition.ToString();
                var kind = "guard-clause";
                if (cond.Contains("Authorize", StringComparison.OrdinalIgnoreCase) ||
                    cond.Contains("User", StringComparison.Ordinal) ||
                    cond.Contains("IsInRole", StringComparison.Ordinal))
                    kind = "conditional-authorization";

                var thenThrows = ifStmt.Statement.DescendantNodes().OfType<ThrowStatementSyntax>().Any()
                    || (ifStmt.Statement is ThrowStatementSyntax);
                var earlyReturn = ifStmt.Statement is ReturnStatementSyntax
                    || ifStmt.Statement.DescendantNodes().OfType<ReturnStatementSyntax>().Any();

                if (thenThrows) kind = "exception-path";
                else if (earlyReturn && kind == "guard-clause") kind = "early-return";

                var span = SpanOfNode(ifStmt, relative);
                response.BusinessRules.Add(new BusinessRuleEvidence
                {
                    Id = $"biz:{relative}:{span.Line}:{span.Column}",
                    Kind = kind,
                    OwnerSymbol = owner,
                    Summary = Truncate(cond, 160),
                    Span = span,
                    Provenance = "observed",
                    Evidence = { $"if ({Truncate(cond, 120)})" },
                });
            }

            foreach (var usingStmt in methodDecl.Body.DescendantNodes().OfType<UsingStatementSyntax>())
            {
                var text = usingStmt.Expression?.ToString() ?? usingStmt.Declaration?.ToString() ?? "";
                if (!text.Contains("Transaction", StringComparison.OrdinalIgnoreCase) &&
                    !text.Contains("BeginTransaction", StringComparison.OrdinalIgnoreCase))
                    continue;
                var span = SpanOfNode(usingStmt, relative);
                response.BusinessRules.Add(new BusinessRuleEvidence
                {
                    Id = $"biz:{relative}:{span.Line}:{span.Column}:tx",
                    Kind = "transaction-boundary",
                    OwnerSymbol = owner,
                    Summary = Truncate(text, 160),
                    Span = span,
                    Provenance = "observed",
                    Evidence = { text },
                });
            }
        }
    }

    private static void ExtractMediatR(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var symbol = model.GetDeclaredSymbol(typeDecl, ct) as INamedTypeSymbol;
            if (symbol is null) continue;
            foreach (var iface in symbol.AllInterfaces)
            {
                if (iface.Name is not ("IRequestHandler" or "INotificationHandler")) continue;
                if (iface.TypeArguments.Length == 0) continue;
                var request = iface.TypeArguments[0].ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
                response.ServiceDependencies.Add(new ServiceDependencyRecord
                {
                    Consumer = symbol.Name,
                    Dependency = request,
                    Kind = "mediatr-handler",
                    Span = SpanOf(symbol, relative),
                    Provenance = "observed",
                });
            }
        }
    }

    private static void DetectAmbiguousRegistrations(AnalyzerResponse response)
    {
        var groups = response.DiRegistrations
            .GroupBy(d => d.ServiceType, StringComparer.Ordinal)
            .Where(g => g.Count() > 1);
        foreach (var g in groups)
        {
            foreach (var reg in g)
            {
                reg.Ambiguous = true;
                reg.Provenance = "ambiguous";
            }
            response.Diagnostics.Add(new DiagnosticRecord
            {
                Severity = "info",
                Code = "ASPNET_DI_MULTIPLE_REGISTRATIONS",
                Message = $"Service type {g.Key} has {g.Count()} registrations; implementation selection is ambiguous at runtime.",
                Span = g.First().Span,
                Provenance = "observed",
            });
        }
    }

    private static string? GetInvocationName(InvocationExpressionSyntax invocation) =>
        invocation.Expression switch
        {
            MemberAccessExpressionSyntax ma => ma.Name.Identifier.Text,
            IdentifierNameSyntax id => id.Identifier.Text,
            GenericNameSyntax g => g.Identifier.Text,
            _ => null,
        };

    private static string Truncate(string s, int max) =>
        s.Length <= max ? s : s[..max];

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
