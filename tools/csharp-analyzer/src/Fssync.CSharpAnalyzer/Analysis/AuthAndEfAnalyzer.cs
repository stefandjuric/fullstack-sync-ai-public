using Fssync.CSharpAnalyzer.Protocol;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class AuthAnalyzer
{
    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);

            foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
            {
                var symbol = model.GetDeclaredSymbol(typeDecl, ct) as INamedTypeSymbol;
                if (symbol is null) continue;
                AddAuthFromSymbol(symbol, relative, response);

                foreach (var method in symbol.GetMembers().OfType<IMethodSymbol>())
                {
                    AddAuthFromSymbol(method, relative, response);
                }
            }

            foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                if (invocation.Expression is not MemberAccessExpressionSyntax ma) continue;
                var name = ma.Name.Identifier.Text;
                if (name is not ("RequireAuthorization" or "AllowAnonymous" or "AddPolicy" or "AddAuthorization"))
                    continue;

                var roles = new List<string>();
                var policies = new List<string>();
                foreach (var arg in invocation.ArgumentList.Arguments)
                {
                    if (arg.Expression is LiteralExpressionSyntax lit &&
                        lit.Kind() == SyntaxKind.StringLiteralExpression)
                    {
                        if (name == "AddPolicy") policies.Add(lit.Token.ValueText);
                        else policies.Add(lit.Token.ValueText);
                    }
                }

                response.AuthDeclarations.Add(new AuthDeclarationRecord
                {
                    Target = invocation.ToString().Length > 120
                        ? invocation.ToString()[..120]
                        : invocation.ToString(),
                    Kind = name,
                    Roles = roles,
                    Policies = policies,
                    Span = SpanOfNode(invocation, relative),
                    Provenance = "observed",
                    SecurityGuarantee = "none-static-observation-only",
                });
            }
        }

        // Mirror endpoint auth metadata into auth declarations for graph linking.
        foreach (var ep in response.Endpoints)
        {
            foreach (var meta in ep.AuthMetadata)
            {
                response.AuthDeclarations.Add(new AuthDeclarationRecord
                {
                    Target = ep.Id,
                    Kind = meta.StartsWith("AllowAnonymous", StringComparison.Ordinal) ? "AllowAnonymous" : "Authorize",
                    Roles = ExtractRoles(meta),
                    Policies = ExtractPolicies(meta),
                    Span = ep.Span,
                    Provenance = "observed",
                    SecurityGuarantee = "none-static-observation-only",
                });
            }
        }

        response.AuthDeclarations = response.AuthDeclarations
            .OrderBy(a => a.Span.File, StringComparer.Ordinal)
            .ThenBy(a => a.Span.Line)
            .ThenBy(a => a.Target, StringComparer.Ordinal)
            .ToList();
    }

    private static void AddAuthFromSymbol(ISymbol symbol, string relative, AnalyzerResponse response)
    {
        foreach (var attr in symbol.GetAttributes())
        {
            var name = attr.AttributeClass?.Name;
            if (name is not ("AuthorizeAttribute" or "AllowAnonymousAttribute")) continue;
            var roles = new List<string>();
            var policies = new List<string>();
            var rolesArg = attr.NamedArguments.FirstOrDefault(kv => kv.Key == "Roles").Value.Value as string;
            var policyArg = attr.NamedArguments.FirstOrDefault(kv => kv.Key == "Policy").Value.Value as string;
            if (!string.IsNullOrEmpty(rolesArg))
                roles.AddRange(rolesArg.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
            if (!string.IsNullOrEmpty(policyArg)) policies.Add(policyArg);

            response.AuthDeclarations.Add(new AuthDeclarationRecord
            {
                Target = symbol.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                Kind = name == "AllowAnonymousAttribute" ? "AllowAnonymous" : "Authorize",
                Roles = roles,
                Policies = policies,
                Span = SpanOf(symbol, relative),
                Provenance = "observed",
                SecurityGuarantee = "none-static-observation-only",
            });
        }
    }

    private static List<string> ExtractRoles(string meta)
    {
        const string prefix = "Authorize:Roles=";
        if (!meta.StartsWith(prefix, StringComparison.Ordinal)) return new List<string>();
        return meta[prefix.Length..].Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).ToList();
    }

    private static List<string> ExtractPolicies(string meta)
    {
        const string prefix = "Authorize:Policy=";
        if (meta.StartsWith(prefix, StringComparison.Ordinal)) return new List<string> { meta[prefix.Length..] };
        if (meta.StartsWith("RequireAuthorization:", StringComparison.Ordinal))
            return new List<string> { meta["RequireAuthorization:".Length..] };
        return new List<string>();
    }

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

public static class EfCoreAnalyzer
{
    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        var contexts = new List<(INamedTypeSymbol Symbol, string Relative)>();

        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);

            foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
            {
                var symbol = model.GetDeclaredSymbol(typeDecl, ct) as INamedTypeSymbol;
                if (symbol is null) continue;
                var inheritsDbContext = Inherits(symbol, "DbContext") ||
                    (typeDecl.BaseList?.Types.Any(t => t.Type.ToString().Contains("DbContext", StringComparison.Ordinal)) ?? false);
                if (inheritsDbContext)
                {
                    contexts.Add((symbol, relative));
                    ExtractDbSets(symbol, relative, response);
                    // Fallback: DbSet<> properties via syntax when semantic type args are unresolved.
                    if (!response.EfModels.Any(e => e.DbContextName == symbol.Name))
                        ExtractDbSetsFromSyntax(typeDecl, symbol.Name, relative, response);
                }

                if (ImplementsEntityTypeConfiguration(symbol, out var entityType) && entityType is not null)
                {
                    response.EfModels.Add(BuildEntityRecord(entityType, relative, dbSetName: null, dbContextName: null));
                }
            }

            ExtractLinqOperations(relative, root, model, response, ct);
        }

        response.EfModels = response.EfModels
            .GroupBy(e => e.EntityName + "|" + e.Span.File, StringComparer.Ordinal)
            .Select(g => g.First())
            .OrderBy(e => e.Span.File, StringComparer.Ordinal)
            .ThenBy(e => e.EntityName, StringComparer.Ordinal)
            .ToList();
    }

    private static void ExtractDbSets(INamedTypeSymbol context, string relative, AnalyzerResponse response)
    {
        foreach (var prop in context.GetMembers().OfType<IPropertySymbol>())
        {
            if (prop.Type is not INamedTypeSymbol named) continue;
            if (named.Name != "DbSet" || named.TypeArguments.Length != 1) continue;
            var entity = named.TypeArguments[0] as INamedTypeSymbol;
            if (entity is null) continue;
            response.EfModels.Add(BuildEntityRecord(entity, relative, prop.Name, context.Name));
        }
    }

    private static void ExtractDbSetsFromSyntax(
        TypeDeclarationSyntax typeDecl,
        string contextName,
        string relative,
        AnalyzerResponse response)
    {
        foreach (var prop in typeDecl.Members.OfType<PropertyDeclarationSyntax>())
        {
            var typeText = prop.Type.ToString();
            if (!typeText.Contains("DbSet<", StringComparison.Ordinal)) continue;
            var start = typeText.IndexOf("DbSet<", StringComparison.Ordinal);
            var inner = typeText[(start + "DbSet<".Length)..];
            var end = inner.IndexOf('>');
            if (end <= 0) continue;
            var entityName = inner[..end].Trim().Split('.').Last();
            var span = SpanOfNode(prop, relative);
            if (response.EfModels.Any(e => e.EntityName == entityName && e.DbContextName == contextName)) continue;
            response.EfModels.Add(new EfModelRecord
            {
                DbContextName = contextName,
                EntityName = entityName,
                DbSetName = prop.Identifier.Text,
                Span = span,
                Properties = new List<EfEntityPropertyRecord>(),
                Operations = new List<string>(),
                Provenance = "observed",
                SchemaGuarantee = "declared-model-not-deployed-schema",
            });
        }
    }

    private static EfModelRecord BuildEntityRecord(
        INamedTypeSymbol entity,
        string relative,
        string? dbSetName,
        string? dbContextName)
    {
        var props = new List<EfEntityPropertyRecord>();
        foreach (var prop in entity.GetMembers().OfType<IPropertySymbol>())
        {
            if (prop.DeclaredAccessibility != Accessibility.Public || prop.IsStatic) continue;
            var isKey = prop.GetAttributes().Any(a => a.AttributeClass?.Name == "KeyAttribute")
                || prop.Name.Equals("Id", StringComparison.OrdinalIgnoreCase)
                || prop.Name.Equals(entity.Name + "Id", StringComparison.OrdinalIgnoreCase);
            var isFk = prop.GetAttributes().Any(a => a.AttributeClass?.Name == "ForeignKeyAttribute")
                || (prop.Name.EndsWith("Id", StringComparison.Ordinal) && !isKey);
            var isNav = prop.Type.TypeKind is TypeKind.Class or TypeKind.Interface
                && prop.Type.SpecialType == SpecialType.None
                && prop.Type is INamedTypeSymbol n
                && n.Name != "String"
                && !IsSimple(prop.Type);

            props.Add(new EfEntityPropertyRecord
            {
                Name = prop.Name,
                TypeText = prop.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                IsKey = isKey,
                IsForeignKey = isFk && !isNav,
                IsNavigation = isNav,
                Span = SpanOf(prop, EntityFile(entity) ?? relative),
            });
        }

        return new EfModelRecord
        {
            DbContextName = dbContextName,
            EntityName = entity.Name,
            DbSetName = dbSetName,
            Span = SpanOf(entity, EntityFile(entity) ?? relative),
            Properties = props.OrderBy(p => p.Name, StringComparer.Ordinal).ToList(),
            Operations = new List<string>(),
            Provenance = "observed",
            SchemaGuarantee = "declared-model-not-deployed-schema",
        };
    }

    private static string? EntityFile(INamedTypeSymbol entity)
    {
        var loc = entity.Locations.FirstOrDefault(l => l.IsInSource);
        return loc?.GetLineSpan().Path?.Replace('\\', '/');
    }

    private static bool IsSimple(ITypeSymbol type)
    {
        type = type is INamedTypeSymbol n && n.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T
            ? n.TypeArguments[0]
            : type;
        return type.SpecialType != SpecialType.None || type.TypeKind == TypeKind.Enum;
    }

    private static bool ImplementsEntityTypeConfiguration(INamedTypeSymbol symbol, out INamedTypeSymbol? entity)
    {
        entity = null;
        foreach (var iface in symbol.AllInterfaces)
        {
            if (iface.Name == "IEntityTypeConfiguration" && iface.TypeArguments.Length == 1)
            {
                entity = iface.TypeArguments[0] as INamedTypeSymbol;
                return entity is not null;
            }
        }
        return false;
    }

    private static void ExtractLinqOperations(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var name = invocation.Expression is MemberAccessExpressionSyntax ma
                ? ma.Name.Identifier.Text
                : null;
            if (name is null) continue;
            if (name is not ("Include" or "ThenInclude" or "Add" or "Update" or "Remove" or "SaveChanges"
                or "SaveChangesAsync" or "ExecuteUpdate" or "ExecuteDelete" or "ExecuteUpdateAsync" or "ExecuteDeleteAsync"))
                continue;

            // Attach operation evidence to matching entity models when receiver type is visible.
            var span = SpanOfNode(invocation, relative);
            response.Diagnostics.Add(new DiagnosticRecord
            {
                Severity = "info",
                Code = "EFCORE_OPERATION_OBSERVED",
                Message = $"Observed EF Core-related call '{name}' (static observation; query not executed).",
                Span = span,
                Provenance = "observed",
            });

            foreach (var modelRec in response.EfModels)
            {
                if (modelRec.Span.File == relative || invocation.ToString().Contains(modelRec.EntityName, StringComparison.Ordinal))
                {
                    if (!modelRec.Operations.Contains(name))
                        modelRec.Operations.Add(name);
                }
            }
        }
    }

    private static bool Inherits(INamedTypeSymbol type, string name)
    {
        for (var c = type.BaseType; c is not null; c = c.BaseType)
            if (c.Name == name) return true;
        return false;
    }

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
