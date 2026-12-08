using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

/// <summary>
/// Resolves nested MapGroup prefixes and extension-method endpoint registrars
/// (e.g. api.MapGroup("/api"); api.MapIdentityEndpoints()) without executing code.
/// </summary>
public sealed class RouteGroupResolver
{
    private readonly AnalysisCompilation _analysis;
    private readonly Dictionary<ISymbol, string> _thisParamPrefix = new(SymbolEqualityComparer.Default);
    private readonly Dictionary<(IMethodSymbol Method, string Local), string> _localPrefix = new(new MethodLocalComparer());
    private Dictionary<string, IMethodSymbol>? _registrarsByName;

    public RouteGroupResolver(AnalysisCompilation analysis) => _analysis = analysis;

    public void Build(CancellationToken ct)
    {
        _registrarsByName = IndexRegistrars(ct);
        for (var pass = 0; pass < 6; pass++)
        {
            ct.ThrowIfCancellationRequested();
            ResolveLocalMapGroups(ct);
            PropagateExtensionCallSites(ct);
        }
    }

    public string? ResolveReceiverPrefix(IMethodSymbol? containingMethod, string receiverText)
    {
        if (containingMethod is null) return null;

        foreach (var key in new[] { containingMethod, containingMethod.OriginalDefinition })
        {
            if (_localPrefix.TryGetValue((key, receiverText), out var local)) return local;
        }

        var candidates = new List<IMethodSymbol> { containingMethod, containingMethod.OriginalDefinition };
        if (containingMethod.ReducedFrom is not null) candidates.Add(containingMethod.ReducedFrom);

        foreach (var method in candidates)
        {
            if (_thisParamPrefix.TryGetValue(method, out var methodPrefix) &&
                method.Parameters.Length > 0 &&
                receiverText == method.Parameters[0].Name)
            {
                return methodPrefix;
            }

            foreach (var param in method.Parameters)
            {
                if (param.Name == receiverText && _thisParamPrefix.TryGetValue(param, out var pref))
                    return pref;
            }
        }

        return null;
    }

    private Dictionary<string, IMethodSymbol> IndexRegistrars(CancellationToken ct)
    {
        var map = new Dictionary<string, IMethodSymbol>(StringComparer.Ordinal);
        foreach (var tree in _analysis.TreesByRelativePath.Values)
        {
            ct.ThrowIfCancellationRequested();
            var model = _analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            foreach (var methodDecl in tree.GetCompilationUnitRoot(ct).DescendantNodes().OfType<MethodDeclarationSyntax>())
            {
                if (!methodDecl.Identifier.Text.StartsWith("Map", StringComparison.Ordinal)) continue;
                if (methodDecl.ParameterList.Parameters.Count == 0) continue;
                if (methodDecl.ParameterList.Parameters[0].Modifiers.All(m => !m.IsKind(SyntaxKind.ThisKeyword)))
                    continue;
                var method = model.GetDeclaredSymbol(methodDecl, ct) as IMethodSymbol;
                if (method is null) continue;
                map[method.Name] = method;
            }
        }
        return map;
    }

    private void PropagateExtensionCallSites(CancellationToken ct)
    {
        foreach (var tree in _analysis.TreesByRelativePath.Values)
        {
            var model = _analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);
            foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                ct.ThrowIfCancellationRequested();
                if (invocation.Expression is not MemberAccessExpressionSyntax ma) continue;
                var mapName = ma.Name.Identifier.Text;
                if (mapName is "MapGet" or "MapPost" or "MapPut" or "MapPatch" or "MapDelete" or "MapMethods" or "MapGroup")
                    continue;
                if (!mapName.StartsWith("Map", StringComparison.Ordinal)) continue;

                var symbol = model.GetSymbolInfo(invocation, ct).Symbol as IMethodSymbol
                    ?? model.GetSymbolInfo(invocation, ct).CandidateSymbols.OfType<IMethodSymbol>().FirstOrDefault();
                symbol ??= _registrarsByName!.GetValueOrDefault(mapName);
                if (symbol is null) continue;

                var receiverExpr = ma.Expression;
                var callerMethod = ContainingMethod(model, invocation, ct);
                var receiverPrefix = ResolvePrefixExpression(model, callerMethod, receiverExpr, ct);
                if (receiverPrefix is null) continue;

                var original = symbol.ReducedFrom ?? symbol.OriginalDefinition;
                if (original.Parameters.Length == 0) continue;

                _thisParamPrefix[original] = receiverPrefix;
                _thisParamPrefix[original.Parameters[0]] = receiverPrefix;
                _thisParamPrefix[symbol] = receiverPrefix;

                foreach (var decl in original.DeclaringSyntaxReferences)
                {
                    if (decl.GetSyntax(ct) is not MethodDeclarationSyntax methodDecl) continue;
                    var declModel = _analysis.Compilation.GetSemanticModel(methodDecl.SyntaxTree, ignoreAccessibility: true);
                    var declared = declModel.GetDeclaredSymbol(methodDecl, ct);
                    if (declared is null) continue;
                    _thisParamPrefix[declared] = receiverPrefix;
                    if (declared.Parameters.Length > 0)
                        _thisParamPrefix[declared.Parameters[0]] = receiverPrefix;
                }
            }
        }
    }

    private void ResolveLocalMapGroups(CancellationToken ct)
    {
        foreach (var tree in _analysis.TreesByRelativePath.Values)
        {
            var model = _analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);
            foreach (var local in root.DescendantNodes().OfType<VariableDeclaratorSyntax>())
            {
                if (local.Initializer?.Value is not ExpressionSyntax initExpr) continue;
                // Unwrap fluent chains: group.MapGroup("/auth").WithTags("Identity")
                var mapGroupInv = FindMapGroupInvocation(initExpr);
                if (mapGroupInv is null) continue;

                var template = ConstantStringArg(mapGroupInv, model, ct);
                if (template is null) continue;

                var method = ContainingMethod(model, local, ct);
                if (method is null) continue;

                string? parent = null;
                if (mapGroupInv.Expression is MemberAccessExpressionSyntax ma)
                    parent = ResolvePrefixExpression(model, method, ma.Expression, ct);

                parent ??= "";
                var joined = Join(parent, template);
                _localPrefix[(method, local.Identifier.Text)] = joined;
                _localPrefix[(method.OriginalDefinition, local.Identifier.Text)] = joined;
            }
        }
    }

    private string? ResolvePrefixExpression(
        SemanticModel model,
        IMethodSymbol? containing,
        ExpressionSyntax expr,
        CancellationToken ct)
    {
        var text = expr.ToString();
        if (containing is not null)
        {
            if (_localPrefix.TryGetValue((containing, text), out var local)) return local;
            if (_localPrefix.TryGetValue((containing.OriginalDefinition, text), out local)) return local;
        }

        if (expr is IdentifierNameSyntax id && containing is not null)
        {
            var sym = model.GetSymbolInfo(id, ct).Symbol;
            if (sym is IParameterSymbol p && _thisParamPrefix.TryGetValue(p, out var pref))
                return pref;
            if (sym is ILocalSymbol)
            {
                if (_localPrefix.TryGetValue((containing, id.Identifier.Text), out var lp))
                    return lp;
            }
        }

        if (text is "app" or "endpoints" or "builder") return "";
        return ResolveReceiverPrefix(containing, text);
    }

    private static IMethodSymbol? ContainingMethod(SemanticModel model, SyntaxNode node, CancellationToken ct)
    {
        for (var n = node; n is not null; n = n.Parent)
        {
            if (n is MethodDeclarationSyntax m)
                return model.GetDeclaredSymbol(m, ct);
            if (n is LocalFunctionStatementSyntax lf)
                return model.GetDeclaredSymbol(lf, ct);
        }
        return null;
    }

    private static InvocationExpressionSyntax? FindMapGroupInvocation(ExpressionSyntax expr)
    {
        for (var current = expr; current is InvocationExpressionSyntax inv;)
        {
            if (inv.Expression is MemberAccessExpressionSyntax ma &&
                ma.Name.Identifier.Text == "MapGroup")
            {
                return inv;
            }
            current = inv.Expression is MemberAccessExpressionSyntax nested
                ? nested.Expression
                : null!;
            if (current is null) break;
        }
        return null;
    }

    private static string? ConstantStringArg(InvocationExpressionSyntax inv, SemanticModel model, CancellationToken ct)
    {
        if (inv.ArgumentList.Arguments.Count == 0) return null;
        var expr = inv.ArgumentList.Arguments[0].Expression;
        var c = model.GetConstantValue(expr, ct);
        if (c.HasValue && c.Value is string s) return s;
        if (expr is LiteralExpressionSyntax lit && lit.Kind() == SyntaxKind.StringLiteralExpression)
            return lit.Token.ValueText;
        return null;
    }

    public static string Join(string? left, string? right)
    {
        left ??= "";
        right ??= "";
        if (string.IsNullOrEmpty(left)) return Normalize("/" + right.TrimStart('/'));
        if (string.IsNullOrEmpty(right)) return Normalize("/" + left.TrimStart('/'));
        return Normalize("/" + left.Trim('/') + "/" + right.TrimStart('/'));
    }

    private static string Normalize(string path)
    {
        while (path.Contains("//", StringComparison.Ordinal))
            path = path.Replace("//", "/", StringComparison.Ordinal);
        return string.IsNullOrEmpty(path) ? "/" : path;
    }

    private sealed class MethodLocalComparer : IEqualityComparer<(IMethodSymbol Method, string Local)>
    {
        public bool Equals((IMethodSymbol Method, string Local) x, (IMethodSymbol Method, string Local) y) =>
            SymbolEqualityComparer.Default.Equals(x.Method, y.Method) &&
            string.Equals(x.Local, y.Local, StringComparison.Ordinal);

        public int GetHashCode((IMethodSymbol Method, string Local) obj) =>
            HashCode.Combine(SymbolEqualityComparer.Default.GetHashCode(obj.Method), obj.Local);
    }
}
