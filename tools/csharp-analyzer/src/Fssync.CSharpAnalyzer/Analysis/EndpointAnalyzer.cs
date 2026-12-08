using Fssync.CSharpAnalyzer.Protocol;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class EndpointAnalyzer
{
    private static readonly Dictionary<string, string> HttpAttributeMethods = new(StringComparer.Ordinal)
    {
        ["HttpGetAttribute"] = "GET",
        ["HttpPostAttribute"] = "POST",
        ["HttpPutAttribute"] = "PUT",
        ["HttpPatchAttribute"] = "PATCH",
        ["HttpDeleteAttribute"] = "DELETE",
        ["HttpHeadAttribute"] = "HEAD",
        ["HttpOptionsAttribute"] = "OPTIONS",
    };

    private static readonly Dictionary<string, string> MapMethods = new(StringComparer.Ordinal)
    {
        ["MapGet"] = "GET",
        ["MapPost"] = "POST",
        ["MapPut"] = "PUT",
        ["MapPatch"] = "PATCH",
        ["MapDelete"] = "DELETE",
    };

    public static void Analyze(
        AnalysisCompilation analysis,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        var groups = new RouteGroupResolver(analysis);
        groups.Build(ct);

        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);
            ExtractControllers(relative, root, model, response, ct);
            ExtractMinimalApis(relative, root, model, groups, response, ct);
        }

        response.Endpoints = response.Endpoints
            .OrderBy(e => e.Id, StringComparer.Ordinal)
            .ToList();
    }

    private static void ExtractControllers(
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
            if (typeSymbol is null || typeSymbol.IsAbstract) continue;
            if (!InheritsControllerBase(typeSymbol) && !HasAttribute(typeSymbol, "ApiControllerAttribute"))
            {
                continue;
            }

            var controllerRoutes = GetRouteTemplates(typeSymbol);
            var controllerAuth = GetAuthMetadata(typeSymbol);
            var ctorDeps = GetConstructorDependencies(typeSymbol);
            var apiVersion = GetApiVersion(typeSymbol);

            foreach (var member in typeSymbol.GetMembers().OfType<IMethodSymbol>())
            {
                if (member.MethodKind != MethodKind.Ordinary || member.IsStatic) continue;
                var httpAttrs = member.GetAttributes()
                    .Where(a => a.AttributeClass is not null && HttpAttributeMethods.ContainsKey(a.AttributeClass.Name))
                    .ToList();
                if (httpAttrs.Count == 0) continue;

                foreach (var attr in httpAttrs)
                {
                    var method = HttpAttributeMethods[attr.AttributeClass!.Name];
                    var actionTemplate = GetAttributeStringArg(attr);
                    if (actionTemplate is null && attr.ConstructorArguments.Length > 0 &&
                        attr.ConstructorArguments[0].Kind != TypedConstantKind.Primitive)
                    {
                        RecordDynamic(response, relative, member, "ASPNET_DYNAMIC_HTTP_TEMPLATE",
                            "HTTP method template is not a constant string literal.");
                        continue;
                    }

                    var composed = ComposeRoute(controllerRoutes, actionTemplate);
                    if (composed.Unresolved)
                    {
                        RecordDynamic(response, relative, member, "ASPNET_DYNAMIC_ROUTE_ATTRIBUTE",
                            composed.Reason ?? "Route could not be resolved statically.");
                        continue;
                    }

                    var span = SpanOf(member, relative);
                    var handlerName = member.Name;
                    var id = $"backend:endpoint:aspnet-core:{relative}:{typeSymbol.Name}.{handlerName}:{method}";
                    var auth = controllerAuth.Concat(GetAuthMetadata(member)).Distinct(StringComparer.Ordinal).ToList();
                    var contract = ResolveHandlerContract(member);

                    response.Endpoints.Add(new EndpointRecord
                    {
                        Id = id,
                        Method = method,
                        RawPath = composed.Raw,
                        CanonicalPath = composed.Canonical,
                        ControllerName = typeSymbol.Name,
                        HandlerName = handlerName,
                        HandlerSymbol = member.ToDisplayString(),
                        Kind = "controller",
                        Span = span,
                        RouteParams = ExtractRouteParams(composed.Canonical),
                        AuthMetadata = auth,
                        RequestDtoName = contract.Request,
                        RequestDtoFullName = contract.RequestFullName,
                        ResponseDtoName = contract.Response,
                        ResponseDtoFullName = contract.ResponseFullName,
                        ResponseShape = contract.Shape,
                        ServiceDependencies = ctorDeps,
                        ApiVersion = apiVersion,
                        Provenance = "observed",
                        Confidence = "high",
                        Evidence =
                        {
                            $"roslyn-controller {typeSymbol.Name}.{handlerName} [{method}] {relative}:{span.Line}:{span.Column}",
                        },
                    });
                }
            }
        }
    }

    private static void ExtractMinimalApis(
        string relative,
        CompilationUnitSyntax root,
        SemanticModel model,
        RouteGroupResolver groups,
        AnalyzerResponse response,
        CancellationToken ct)
    {
        foreach (var invocation in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
        {
            ct.ThrowIfCancellationRequested();
            var symbolInfo = model.GetSymbolInfo(invocation, ct);
            var methodSymbol = symbolInfo.Symbol as IMethodSymbol
                ?? symbolInfo.CandidateSymbols.OfType<IMethodSymbol>().FirstOrDefault(IsMapEndpointMethod);

            string? mapName = methodSymbol?.Name;
            if (mapName is null && invocation.Expression is MemberAccessExpressionSyntax ma0)
                mapName = ma0.Name.Identifier.Text;

            if (mapName is null) continue;
            if (!MapMethods.ContainsKey(mapName) && mapName != "MapMethods") continue;

            string? httpMethod;
            string? routeLiteral;
            if (mapName == "MapMethods")
            {
                routeLiteral = GetConstantStringArg(invocation, model, 0, ct);
                httpMethod = GetFirstMapMethodsHttp(invocation, model, ct);
                if (routeLiteral is null || httpMethod is null)
                {
                    RecordInvocationDynamic(response, relative, invocation,
                        "ASPNET_DYNAMIC_MINIMAL_API_ROUTE",
                        "MapMethods route or HTTP methods are not statically resolvable.");
                    continue;
                }
            }
            else if (MapMethods.TryGetValue(mapName, out var m))
            {
                httpMethod = m;
                routeLiteral = GetConstantStringArg(invocation, model, 0, ct);
                if (routeLiteral is null)
                {
                    RecordInvocationDynamic(response, relative, invocation,
                        "ASPNET_DYNAMIC_MINIMAL_API_ROUTE",
                        "Minimal API route is not a constant string literal.");
                    continue;
                }
            }
            else
            {
                continue;
            }

            var containing = ContainingMethod(model, invocation, ct);
            string? receiverPrefix = null;
            if (invocation.Expression is MemberAccessExpressionSyntax ma)
            {
                receiverPrefix = groups.ResolveReceiverPrefix(containing, ma.Expression.ToString());
                // Also try parameter symbol resolution for `group.MapGet`.
                if (receiverPrefix is null && ma.Expression is IdentifierNameSyntax receiverId)
                {
                    var sym = model.GetSymbolInfo(receiverId, ct).Symbol;
                    if (sym is IParameterSymbol || sym is ILocalSymbol)
                        receiverPrefix = groups.ResolveReceiverPrefix(containing, receiverId.Identifier.Text);
                }
            }

            var raw = JoinRoutes(receiverPrefix, routeLiteral);
            var canonical = CanonicalizePath(raw);
            var span = SpanOfNode(invocation, relative);
            var handlerName = ResolveMinimalHandlerName(invocation, model, ct);
            var auth = ExtractChainedAuth(invocation);
            var contract = ResolveMinimalContract(invocation, model, mapName, ct);
            var id = $"backend:endpoint:aspnet-core:{relative}:MinimalApi.{httpMethod}_{span.Line}";

            response.Endpoints.Add(new EndpointRecord
            {
                Id = id,
                Method = httpMethod,
                RawPath = raw,
                CanonicalPath = canonical,
                ControllerName = "MinimalApi",
                HandlerName = handlerName,
                HandlerSymbol = handlerName,
                Kind = "minimal-api",
                Span = span,
                RouteParams = ExtractRouteParams(canonical),
                AuthMetadata = auth,
                RequestDtoName = contract.Request,
                RequestDtoFullName = contract.RequestFullName,
                ResponseDtoName = contract.Response,
                ResponseDtoFullName = contract.ResponseFullName,
                ResponseShape = contract.Shape,
                Provenance = "observed",
                Confidence = receiverPrefix is null ? "medium" : "high",
                Evidence =
                {
                    $"roslyn-minimal {mapName} {relative}:{span.Line}:{span.Column}",
                    receiverPrefix is null
                        ? "route-prefix-partial"
                        : $"route-prefix {receiverPrefix}",
                },
            });
        }
    }

    private static IMethodSymbol? ContainingMethod(SemanticModel model, SyntaxNode node, CancellationToken ct)
    {
        for (var n = node; n is not null; n = n.Parent)
        {
            if (n is MethodDeclarationSyntax m) return model.GetDeclaredSymbol(m, ct);
            if (n is LocalFunctionStatementSyntax lf) return model.GetDeclaredSymbol(lf, ct);
        }
        return null;
    }

    private static bool IsMapEndpointMethod(IMethodSymbol method)
    {
        if (MapMethods.ContainsKey(method.Name) || method.Name == "MapMethods" || method.Name == "MapGroup")
        {
            return true;
        }
        return false;
    }

    private static bool InheritsControllerBase(INamedTypeSymbol type)
    {
        for (var current = type.BaseType; current is not null; current = current.BaseType)
        {
            if (current.Name is "ControllerBase" or "Controller") return true;
        }
        return false;
    }

    private static bool HasAttribute(ISymbol symbol, string attributeName) =>
        symbol.GetAttributes().Any(a => a.AttributeClass?.Name == attributeName);

    private static List<string> GetRouteTemplates(INamedTypeSymbol type)
    {
        var routes = new List<string>();
        foreach (var attr in type.GetAttributes())
        {
            if (attr.AttributeClass?.Name is not ("RouteAttribute" or "RoutePrefixAttribute")) continue;
            var template = GetAttributeStringArg(attr);
            if (template is not null) routes.Add(template);
        }
        if (routes.Count == 0) routes.Add("");
        return routes;
    }

    private static string? GetAttributeStringArg(AttributeData attr)
    {
        if (attr.ConstructorArguments.Length == 0) return "";
        var arg = attr.ConstructorArguments[0];
        if (arg.Kind == TypedConstantKind.Primitive && arg.Value is string s) return s;
        return null;
    }

    private static (string? Raw, string? Canonical, bool Unresolved, string? Reason) ComposeRoute(
        List<string> controllerRoutes,
        string? actionTemplate)
    {
        // Prefer first explicit controller route when multiple (ambiguous but still report).
        var controller = controllerRoutes[0];
        if (controllerRoutes.Exists(r => r.Contains('[') && !IsTokenOnly(r)))
        {
            // token like [controller] is OK
        }

        if (controller is null)
        {
            return (null, null, true, "Controller route unresolved.");
        }

        var action = actionTemplate ?? "";
        var raw = JoinRoutes(ExpandControllerTokens(controller), action);
        return (raw, CanonicalizePath(raw), false, null);
    }

    private static bool IsTokenOnly(string route) =>
        route.Contains("[controller]", StringComparison.OrdinalIgnoreCase)
        || route.Contains("[action]", StringComparison.OrdinalIgnoreCase);

    private static string ExpandControllerTokens(string route) => route;

    private static string JoinRoutes(string? left, string? right)
    {
        // MapGet("/") and MapGet("") both mean the receiver's own path.
        // Trim('/') drops that empty template so "/api/admin/users" + "/" is not "/api/admin/users/".
        left ??= "";
        right ??= "";
        var leftTrim = left.Trim('/');
        var rightTrim = right.Trim('/');
        if (leftTrim.Length == 0 && rightTrim.Length == 0) return "/";
        if (leftTrim.Length == 0) return NormalizeSlashes("/" + rightTrim);
        if (rightTrim.Length == 0) return NormalizeSlashes("/" + leftTrim);
        return NormalizeSlashes("/" + leftTrim + "/" + rightTrim);
    }

    private static string NormalizeSlashes(string path)
    {
        while (path.Contains("//", StringComparison.Ordinal))
            path = path.Replace("//", "/", StringComparison.Ordinal);
        return path == "" ? "/" : path;
    }

    public static string CanonicalizePath(string path)
    {
        path = NormalizeSlashes(path);
        if (path.Length > 1)
            path = path.TrimEnd('/');
        // Expand [controller]/[action] left as-is when unknown; strip route constraints {id:guid} -> {id}
        path = System.Text.RegularExpressions.Regex.Replace(
            path,
            @"\{([^\}:]+)(:[^}]*)?\}",
            "{$1}");
        return path.Length == 0 ? "/" : path;
    }

    public static List<string> ExtractRouteParams(string? canonical)
    {
        if (string.IsNullOrEmpty(canonical)) return new List<string>();
        return System.Text.RegularExpressions.Regex.Matches(canonical, @"\{([^}]+)\}")
            .Select(m => m.Groups[1].Value)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(s => s, StringComparer.Ordinal)
            .ToList();
    }

    private static List<string> GetAuthMetadata(ISymbol symbol)
    {
        var list = new List<string>();
        foreach (var attr in symbol.GetAttributes())
        {
            var name = attr.AttributeClass?.Name;
            if (name == "AllowAnonymousAttribute")
            {
                list.Add("AllowAnonymous");
                continue;
            }
            if (name != "AuthorizeAttribute") continue;
            var roles = attr.NamedArguments.FirstOrDefault(kv => kv.Key == "Roles").Value.Value as string;
            var policy = attr.NamedArguments.FirstOrDefault(kv => kv.Key == "Policy").Value.Value as string;
            if (!string.IsNullOrEmpty(policy)) list.Add($"Authorize:Policy={policy}");
            else if (!string.IsNullOrEmpty(roles)) list.Add($"Authorize:Roles={roles}");
            else list.Add("Authorize");
        }
        return list;
    }

    private static List<string> GetConstructorDependencies(INamedTypeSymbol type)
    {
        var ctor = type.Constructors
            .OrderByDescending(c => c.Parameters.Length)
            .FirstOrDefault(c => !c.IsStatic);
        if (ctor is null) return new List<string>();
        return ctor.Parameters
            .Select(p => p.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat))
            .ToList();
    }

    private static string? GetApiVersion(INamedTypeSymbol type)
    {
        foreach (var attr in type.GetAttributes())
        {
            if (attr.AttributeClass?.Name is not ("ApiVersionAttribute" or "ApiVersion")) continue;
            if (attr.ConstructorArguments.Length > 0 && attr.ConstructorArguments[0].Value is not null)
            {
                return attr.ConstructorArguments[0].Value!.ToString();
            }
        }
        return null;
    }

    private readonly record struct HandlerContract(
        string? Request,
        string? RequestFullName,
        string? Response,
        string? ResponseFullName,
        string Shape);

    private static HandlerContract ResolveHandlerContract(IMethodSymbol method)
    {
        var request = SelectRequestDto(method.Parameters);
        var described = DescribeResponse(method.ReturnType);
        return new HandlerContract(request?.Name, request?.FullName, described.Name, described.FullName, described.Shape);
    }

    private static HandlerContract ResolveMinimalContract(
        InvocationExpressionSyntax invocation,
        SemanticModel model,
        string mapName,
        CancellationToken ct)
    {
        var handlerIndex = mapName == "MapMethods" ? 2 : 1;
        TypeName? request = null;
        var shape = "unresolved";
        string? response = null;
        string? responseFullName = null;

        if (invocation.ArgumentList.Arguments.Count > handlerIndex)
        {
            var handlerExpr = invocation.ArgumentList.Arguments[handlerIndex].Expression;
            var info = model.GetSymbolInfo(handlerExpr, ct);
            var handler = info.Symbol as IMethodSymbol
                ?? info.CandidateSymbols.OfType<IMethodSymbol>().FirstOrDefault();
            if (handler is null && handlerExpr is IdentifierNameSyntax identifier)
            {
                var lookedUp = model.LookupSymbols(identifier.SpanStart, name: identifier.Identifier.Text)
                    .OfType<IMethodSymbol>()
                    .Where(method => method.MethodKind == MethodKind.Ordinary)
                    .ToList();
                if (lookedUp.Count == 1) handler = lookedUp[0];
            }
            if (handler is not null)
            {
                var contract = ResolveHandlerContract(handler);
                request = contract.Request is null ? null : new TypeName(contract.Request, contract.RequestFullName ?? contract.Request);
                response = contract.Response;
                responseFullName = contract.ResponseFullName;
                shape = contract.Shape;
            }
            else if (handlerExpr is LambdaExpressionSyntax lambda)
            {
                request = SelectLambdaRequest(lambda, model, ct);
                if (lambda.ExpressionBody is not null)
                {
                    var returned = model.GetTypeInfo(lambda.ExpressionBody, ct).Type;
                    if (returned is not null)
                    {
                        var described = DescribeResponse(returned);
                        response = described.Name;
                        responseFullName = described.FullName;
                        shape = described.Shape;
                    }
                }
            }
        }

        var validation = FirstChainedType(invocation, model, "WithValidation", ct);
        if (validation is not null)
        {
            var named = BodyTypeName(validation);
            if (named is not null) request = named;
        }

        var produced = ChainedTypes(invocation, model, "Produces", ct);
        if (produced.Count == 1)
        {
            var described = DescribeResponse(produced[0]);
            response = described.Name;
            responseFullName = described.FullName;
            shape = described.Shape;
        }
        else if (produced.Count > 1)
        {
            var described = produced.Select(DescribeResponse).Where(d => d.Name is not null).ToList();
            var names = described.Select(d => d.FullName ?? d.Name).Distinct(StringComparer.Ordinal).ToList();
            if (names.Count == 1)
            {
                response = described[0].Name;
                responseFullName = described[0].FullName;
                shape = described[0].Shape;
            }
            else
            {
                response = null;
                responseFullName = null;
                shape = "unresolved";
            }
        }

        return new HandlerContract(request?.Name, request?.FullName, response, responseFullName, shape);
    }

    private readonly record struct TypeName(string Name, string FullName);

    private static TypeName? SelectRequestDto(IEnumerable<IParameterSymbol> parameters)
    {
        TypeName? fromBody = null;
        var candidates = new List<TypeName>();
        foreach (var parameter in parameters)
        {
            var body = parameter.GetAttributes().Any(a => a.AttributeClass?.Name == "FromBodyAttribute");
            if (!body && !IsBindableBody(parameter.Type)) continue;
            var name = BodyTypeName(parameter.Type);
            if (name is null) continue;
            if (body)
            {
                fromBody = name;
                break;
            }
            candidates.Add(name.Value);
        }

        if (fromBody is not null) return fromBody;
        return candidates.Count == 1 ? candidates[0] : null;
    }

    private static TypeName? SelectLambdaRequest(LambdaExpressionSyntax lambda, SemanticModel model, CancellationToken ct)
    {
        var candidates = new List<TypeName>();
        var parameters = new List<ParameterSyntax>();
        if (lambda is ParenthesizedLambdaExpressionSyntax parenthesized)
            parameters.AddRange(parenthesized.ParameterList.Parameters);
        else if (lambda is SimpleLambdaExpressionSyntax simple)
            parameters.Add(simple.Parameter);
        foreach (var parameter in parameters)
        {
            ITypeSymbol? type = null;
            if (parameter.Type is not null)
                type = model.GetTypeInfo(parameter.Type, ct).Type;
            type ??= model.GetDeclaredSymbol(parameter, ct)?.Type;
            if (type is null || !IsBindableBody(type)) continue;
            var name = BodyTypeName(type);
            if (name is not null) candidates.Add(name.Value);
        }
        return candidates.Count == 1 ? candidates[0] : null;
    }

    private static ITypeSymbol? FirstChainedType(
        InvocationExpressionSyntax endpoint,
        SemanticModel model,
        string methodName,
        CancellationToken ct)
    {
        return ChainedTypes(endpoint, model, methodName, ct).FirstOrDefault();
    }

    private static List<ITypeSymbol> ChainedTypes(
        InvocationExpressionSyntax endpoint,
        SemanticModel model,
        string methodName,
        CancellationToken ct)
    {
        var found = new List<ITypeSymbol>();
        for (SyntaxNode? current = endpoint.Parent; current is MemberAccessExpressionSyntax or InvocationExpressionSyntax; current = current.Parent)
        {
            if (current is not InvocationExpressionSyntax inv || inv.Expression is not MemberAccessExpressionSyntax access)
                continue;
            var name = access.Name switch
            {
                GenericNameSyntax generic => generic.Identifier.Text,
                IdentifierNameSyntax identifier => identifier.Identifier.Text,
                _ => access.Name.Identifier.Text,
            };
            if (!string.Equals(name, methodName, StringComparison.Ordinal)) continue;

            var symbol = model.GetSymbolInfo(inv, ct).Symbol as IMethodSymbol
                ?? model.GetSymbolInfo(inv, ct).CandidateSymbols.OfType<IMethodSymbol>()
                    .FirstOrDefault(candidate => candidate.TypeArguments.Length > 0);
            if (symbol is { TypeArguments.Length: > 0 })
            {
                found.Add(symbol.TypeArguments[0]);
                continue;
            }

            if (access.Name is GenericNameSyntax genericName && genericName.TypeArgumentList.Arguments.Count > 0)
            {
                var type = model.GetTypeInfo(genericName.TypeArgumentList.Arguments[0], ct).Type;
                if (type is not null) found.Add(type);
            }
        }
        return found;
    }

    private static bool IsBindableBody(ITypeSymbol type)
    {
        type = UnwrapNullableType(type);
        if (IsSimpleBinding(type) || IsFrameworkService(type)) return false;
        return LooksLikeDto(type);
    }

    private static bool IsSimpleBinding(ITypeSymbol type)
    {
        if (type.SpecialType != SpecialType.None) return true;
        if (type.TypeKind is TypeKind.Enum or TypeKind.Array) return true;
        return type.Name is "Guid" or "DateTime" or "DateTimeOffset" or "DateOnly" or "TimeOnly"
            or "TimeSpan" or "Uri" or "CancellationToken";
    }

    private static bool IsFrameworkService(ITypeSymbol type)
    {
        var ns = type.ContainingNamespace?.ToDisplayString() ?? "";
        if (ns.StartsWith("System", StringComparison.Ordinal) || ns.StartsWith("Microsoft", StringComparison.Ordinal))
            return true;
        if (type.Name is "CancellationToken" or "ClaimsPrincipal" or "IFormFile") return true;
        if (type.Name.EndsWith("DbContext", StringComparison.Ordinal)) return true;
        if (type.TypeKind == TypeKind.Interface &&
            type.GetMembers().OfType<IMethodSymbol>().Any(method => method.MethodKind == MethodKind.Ordinary))
            return true;
        return false;
    }

    private static TypeName? BodyTypeName(ITypeSymbol type)
    {
        type = UnwrapNullableType(type);
        if (type is INamedTypeSymbol named && IsBindableBody(named))
            return new TypeName(named.Name, named.ToDisplayString());
        return null;
    }

    private readonly record struct ResponseDescription(string? Name, string? FullName, string Shape);

    private static ResponseDescription DescribeResponse(ITypeSymbol type)
    {
        type = UnwrapNullableType(type);
        if (type is not INamedTypeSymbol named)
            return new ResponseDescription(null, null, "unresolved");

        if (named.Name is "Task" or "ValueTask" && named.TypeArguments.Length == 1)
            return DescribeResponse(named.TypeArguments[0]);

        if (named.Name is "ActionResult" or "Ok" or "Created" or "Accepted" or "BadRequest" && named.TypeArguments.Length == 1)
            return DescribeResponse(named.TypeArguments[0]);

        if (named.Name == "Results" && named.TypeArguments.Length > 0)
        {
            var bodies = named.TypeArguments.Select(DescribeResponse).Where(item => item.Name is not null).ToList();
            var names = bodies.Select(item => item.FullName ?? item.Name).Distinct(StringComparer.Ordinal).ToList();
            if (names.Count == 1) return bodies[0];
            return new ResponseDescription(null, null, names.Count == 0 ? "none" : "unresolved");
        }

        if (named.Name is "IResult" or "IActionResult" or "ActionResult" or "Results" or "OkResult"
            or "NotFoundResult" or "NoContentResult" or "BadRequestResult" or "UnauthorizedResult"
            or "ObjectResult" or "JsonResult" or "StatusCodeResult" or "ContentResult"
            or "EmptyResult" or "CreatedResult" or "AcceptedResult")
            return new ResponseDescription(null, null, "unresolved");

        if (TryGetCollectionElement(named, out var element) && element is not null)
        {
            var inner = DescribeResponse(element);
            if (inner.Name is not null) return new ResponseDescription(inner.Name, inner.FullName, "array");
            if (IsSimpleBinding(element) || element.SpecialType == SpecialType.System_String)
                return new ResponseDescription(null, null, "array");
            return new ResponseDescription(null, null, "unresolved");
        }

        if (IsBindableBody(named)) return new ResponseDescription(named.Name, named.ToDisplayString(), "object");
        return new ResponseDescription(null, null, "none");
    }

    private static bool TryGetCollectionElement(INamedTypeSymbol type, out ITypeSymbol? element)
    {
        element = null;
        if (type.SpecialType == SpecialType.System_String) return false;
        if (type.Name is "List" or "IList" or "IReadOnlyList" or "ICollection" or "IReadOnlyCollection"
            or "IEnumerable" or "ISet" or "HashSet" or "Collection" or "IAsyncEnumerable")
        {
            if (type.TypeArguments.Length == 1) element = type.TypeArguments[0];
            return true;
        }
        return false;
    }

    private static ITypeSymbol UnwrapNullableType(ITypeSymbol type)
    {
        if (type is INamedTypeSymbol named && named.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T &&
            named.TypeArguments.Length == 1)
            return named.TypeArguments[0];
        return type;
    }

    private static bool LooksLikeDto(ITypeSymbol type)
    {
        if (type.SpecialType != SpecialType.None) return false;
        if (type.TypeKind is TypeKind.Class or TypeKind.Struct) return true;
        return false;
    }

    private static string? GetConstantStringArg(
        InvocationExpressionSyntax invocation,
        SemanticModel model,
        int index,
        CancellationToken ct)
    {
        if (invocation.ArgumentList.Arguments.Count <= index) return null;
        var expr = invocation.ArgumentList.Arguments[index].Expression;
        var constant = model.GetConstantValue(expr, ct);
        if (constant.HasValue && constant.Value is string s) return s;
        if (expr is LiteralExpressionSyntax lit && lit.Kind() == SyntaxKind.StringLiteralExpression)
            return lit.Token.ValueText;
        return null;
    }

    private static string? GetFirstMapMethodsHttp(
        InvocationExpressionSyntax invocation,
        SemanticModel model,
        CancellationToken ct)
    {
        if (invocation.ArgumentList.Arguments.Count < 2) return null;
        var expr = invocation.ArgumentList.Arguments[1].Expression;
        if (expr is CollectionExpressionSyntax collection)
        {
            foreach (var element in collection.Elements.OfType<ExpressionElementSyntax>())
            {
                var c = model.GetConstantValue(element.Expression, ct);
                if (c.HasValue && c.Value is string s) return s.ToUpperInvariant();
            }
        }
        if (expr is ImplicitArrayCreationExpressionSyntax or ArrayCreationExpressionSyntax)
        {
            foreach (var child in expr.DescendantNodes().OfType<LiteralExpressionSyntax>())
            {
                if (child.Kind() == SyntaxKind.StringLiteralExpression)
                    return child.Token.ValueText.ToUpperInvariant();
            }
        }
        return null;
    }

    private static string ResolveMinimalHandlerName(
        InvocationExpressionSyntax invocation,
        SemanticModel model,
        CancellationToken ct)
    {
        if (invocation.ArgumentList.Arguments.Count < 2) return "handler";
        var handlerExpr = invocation.ArgumentList.Arguments[1].Expression;
        if (handlerExpr is IdentifierNameSyntax id)
        {
            var sym = model.GetSymbolInfo(handlerExpr, ct).Symbol;
            return sym?.Name ?? id.Identifier.Text;
        }
        if (handlerExpr is MemberAccessExpressionSyntax ma)
            return ma.Name.Identifier.Text;
        if (handlerExpr is ParenthesizedLambdaExpressionSyntax or SimpleLambdaExpressionSyntax or AnonymousMethodExpressionSyntax)
            return "lambda";
        return "handler";
    }

    private static List<string> ExtractChainedAuth(InvocationExpressionSyntax invocation)
    {
        var auth = new List<string>();
        // Walk parent invocations for .RequireAuthorization(...) / AllowAnonymous
        SyntaxNode? current = invocation.Parent;
        while (current is MemberAccessExpressionSyntax or InvocationExpressionSyntax)
        {
            if (current is InvocationExpressionSyntax inv &&
                inv.Expression is MemberAccessExpressionSyntax ma)
            {
                var name = ma.Name.Identifier.Text;
                if (name == "RequireAuthorization")
                {
                    if (inv.ArgumentList.Arguments.Count == 0) auth.Add("RequireAuthorization");
                    else
                    {
                        foreach (var arg in inv.ArgumentList.Arguments)
                        {
                            if (arg.Expression is LiteralExpressionSyntax lit &&
                                lit.Kind() == SyntaxKind.StringLiteralExpression)
                            {
                                auth.Add($"RequireAuthorization:{lit.Token.ValueText}");
                            }
                        }
                    }
                }
                else if (name == "AllowAnonymous")
                {
                    auth.Add("AllowAnonymous");
                }
            }
            current = current.Parent;
        }
        return auth;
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

    private static void RecordDynamic(
        AnalyzerResponse response,
        string relative,
        IMethodSymbol member,
        string code,
        string message)
    {
        var span = SpanOf(member, relative);
        response.Diagnostics.Add(new DiagnosticRecord
        {
            Severity = "warning",
            Code = code,
            Message = message,
            Span = span,
            Provenance = "observed",
        });
        response.Omissions.Add(new OmissionRecord
        {
            Code = code,
            Message = $"{member.ContainingType?.Name}.{member.Name}: {message}",
            Span = span,
        });
    }

    private static void RecordInvocationDynamic(
        AnalyzerResponse response,
        string relative,
        InvocationExpressionSyntax invocation,
        string code,
        string message)
    {
        var span = SpanOfNode(invocation, relative);
        response.Diagnostics.Add(new DiagnosticRecord
        {
            Severity = "warning",
            Code = code,
            Message = message,
            Span = span,
            Provenance = "observed",
        });
        response.Omissions.Add(new OmissionRecord { Code = code, Message = message, Span = span });
    }
}
