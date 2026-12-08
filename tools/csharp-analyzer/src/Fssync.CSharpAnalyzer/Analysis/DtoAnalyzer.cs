using Fssync.CSharpAnalyzer.Protocol;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Fssync.CSharpAnalyzer.Analysis;

public static class DtoAnalyzer
{
    public static void Analyze(AnalysisCompilation analysis, AnalyzerResponse response, CancellationToken ct)
    {
        var dtoNames = new HashSet<string>(StringComparer.Ordinal);
        foreach (var ep in response.Endpoints)
        {
            if (!string.IsNullOrEmpty(ep.RequestDtoName)) dtoNames.Add(ep.RequestDtoName);
            if (!string.IsNullOrEmpty(ep.ResponseDtoName)) dtoNames.Add(ep.ResponseDtoName);
        }

        foreach (var (relative, tree) in analysis.TreesByRelativePath.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var model = analysis.Compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            var root = tree.GetCompilationUnitRoot(ct);

            foreach (var typeDecl in root.DescendantNodes().OfType<TypeDeclarationSyntax>())
            {
                var symbol = model.GetDeclaredSymbol(typeDecl, ct) as INamedTypeSymbol;
                if (symbol is null) continue;
                if (symbol.TypeKind is not (TypeKind.Class or TypeKind.Struct)) continue;
                if (InheritsController(symbol) || InheritsDbContext(symbol)) continue;
                if (symbol.Name.EndsWith("Controller", StringComparison.Ordinal)) continue;
                if (symbol.Name.EndsWith("DbContext", StringComparison.Ordinal)) continue;
                if (symbol.Name.EndsWith("Validator", StringComparison.Ordinal)) continue;
                if (symbol.Name.EndsWith("Tests", StringComparison.Ordinal) || symbol.Name.EndsWith("Test", StringComparison.Ordinal))
                    continue;

                var role = InferRole(symbol, dtoNames);
                if (role == "unknown" && !LooksLikeDto(symbol)) continue;

                var fields = ExtractFields(symbol, relative);
                var fluent = FindFluentRules(analysis.Compilation, symbol, fields, ct);

                response.Dtos.Add(new DtoRecord
                {
                    Name = symbol.Name,
                    FullName = symbol.ToDisplayString(),
                    Kind = symbol.IsRecord ? "record" : symbol.TypeKind == TypeKind.Struct ? "struct" : "class",
                    Role = role,
                    Span = SpanOf(symbol, relative),
                    Fields = fields,
                    FluentValidationRules = fluent,
                    Provenance = "observed",
                    ContractKind = "declared",
                });
            }
        }

        response.Dtos = response.Dtos
            .OrderBy(d => d.Span.File, StringComparer.Ordinal)
            .ThenBy(d => d.Name, StringComparer.Ordinal)
            .ToList();
    }

    private static bool LooksLikeDto(INamedTypeSymbol symbol)
    {
        if (symbol.GetAttributes().Any(a => a.AttributeClass?.Name is "ApiControllerAttribute")) return false;
        var props = symbol.GetMembers().OfType<IPropertySymbol>().Where(p => p.DeclaredAccessibility == Accessibility.Public).ToList();
        return props.Count > 0 && props.All(p => p.GetMethod is not null);
    }

    private static string InferRole(INamedTypeSymbol symbol, HashSet<string> referenced)
    {
        var name = symbol.Name;
        var shortName = symbol.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
        if (referenced.Contains(name) || referenced.Contains(shortName))
        {
            if (name.EndsWith("Request", StringComparison.OrdinalIgnoreCase) ||
                name.EndsWith("Command", StringComparison.OrdinalIgnoreCase) ||
                name.EndsWith("Input", StringComparison.OrdinalIgnoreCase))
                return "request-body";
            if (name.EndsWith("Response", StringComparison.OrdinalIgnoreCase) ||
                name.EndsWith("Result", StringComparison.OrdinalIgnoreCase) ||
                name.EndsWith("Dto", StringComparison.OrdinalIgnoreCase))
                return "response";
            return "request-body";
        }
        if (name.EndsWith("Request", StringComparison.OrdinalIgnoreCase)) return "request-body";
        if (name.EndsWith("Response", StringComparison.OrdinalIgnoreCase)) return "response";
        if (name.EndsWith("Dto", StringComparison.OrdinalIgnoreCase)) return "unknown";
        return LooksLikeDto(symbol) ? "unknown" : "unknown";
    }

    private static List<DtoFieldRecord> ExtractFields(INamedTypeSymbol symbol, string relative)
    {
        var fields = new List<DtoFieldRecord>();
        foreach (var prop in GetAllProperties(symbol))
        {
            if (prop.DeclaredAccessibility != Accessibility.Public) continue;
            if (prop.IsStatic) continue;

            var ignored = prop.GetAttributes().Any(a =>
                a.AttributeClass?.Name is "JsonIgnoreAttribute" or "IgnoreDataMemberAttribute");
            var explicitJsonName = prop.GetAttributes()
                .FirstOrDefault(a => a.AttributeClass?.Name == "JsonPropertyNameAttribute")
                ?.ConstructorArguments.FirstOrDefault().Value as string;
            string? jsonName;
            string jsonNameSource;
            if (!string.IsNullOrEmpty(explicitJsonName))
            {
                jsonName = explicitJsonName;
                jsonNameSource = "attribute";
            }
            else if (HasUnresolvedNamingPolicy(symbol))
            {
                jsonName = null;
                jsonNameSource = "unresolved";
            }
            else
            {
                jsonName = ToCamelCase(prop.Name);
                jsonNameSource = "camelCase-default";
            }

            var nullable =
                prop.NullableAnnotation == NullableAnnotation.Annotated ||
                (prop.Type is INamedTypeSymbol n && n.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T);
            var (required, requiredSource) = ResolveRequired(symbol, prop, nullable);

            var validation = prop.GetAttributes()
                .Where(a => a.AttributeClass?.ContainingNamespace?.ToDisplayString()
                    ?.StartsWith("System.ComponentModel.DataAnnotations", StringComparison.Ordinal) == true)
                .Select(FormatValidationAttribute)
                .ToList();

            string? binding = null;
            foreach (var attr in prop.GetAttributes())
            {
                binding = attr.AttributeClass?.Name switch
                {
                    "FromBodyAttribute" => "Body",
                    "FromQueryAttribute" => "Query",
                    "FromRouteAttribute" => "Route",
                    "FromHeaderAttribute" => "Header",
                    _ => binding,
                };
            }

            var enumValues = new List<string>();
            string? enumSerialization = null;
            var type = UnwrapNullable(prop.Type);
            if (type.TypeKind == TypeKind.Enum)
            {
                enumValues = type.GetMembers().OfType<IFieldSymbol>()
                    .Where(f => f.HasConstantValue)
                    .Select(f => f.Name)
                    .ToList();
                enumSerialization = UsesStringEnum(prop) || UsesStringEnum(type) || UsesStringEnum(symbol)
                    ? "string"
                    : "unresolved";
            }

            var item = DescribeItem(type);
            fields.Add(new DtoFieldRecord
            {
                Name = prop.Name,
                JsonName = jsonName,
                JsonNameSource = jsonNameSource,
                TypeText = prop.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat),
                Kind = MapKind(prop.Type),
                Required = required,
                RequiredSource = requiredSource,
                Nullable = nullable,
                ItemTypeText = item.TypeText,
                ItemKind = item.Kind,
                Inherited = !SymbolEqualityComparer.Default.Equals(prop.ContainingType, symbol),
                Ignored = ignored,
                EnumValues = enumValues,
                EnumSerialization = enumSerialization,
                Validation = validation,
                BindingSource = binding,
                Span = SpanOf(prop, relative),
            });
        }
        return fields.OrderBy(f => f.Name, StringComparer.Ordinal).ToList();
    }

    private static IEnumerable<IPropertySymbol> GetAllProperties(INamedTypeSymbol symbol)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var current = symbol; current is not null && current.SpecialType != SpecialType.System_Object; current = current.BaseType)
        {
            foreach (var prop in current.GetMembers().OfType<IPropertySymbol>())
            {
                if (seen.Add(prop.Name)) yield return prop;
            }
        }
    }

    private static ITypeSymbol UnwrapNullable(ITypeSymbol type)
    {
        if (type is INamedTypeSymbol named && named.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T)
            return named.TypeArguments[0];
        return type;
    }

    private static (bool Required, string Source) ResolveRequired(INamedTypeSymbol owner, IPropertySymbol prop, bool nullable)
    {
        if (prop.IsRequired ||
            prop.GetAttributes().Any(a => a.AttributeClass?.Name is "RequiredAttribute" or "JsonRequiredAttribute"))
            return (true, "attribute");

        if (owner.IsRecord)
        {
            var parameter = owner.Constructors
                .SelectMany(ctor => ctor.Parameters)
                .FirstOrDefault(parameter => string.Equals(parameter.Name, prop.Name, StringComparison.Ordinal));
            if (parameter is not null)
                return parameter.HasExplicitDefaultValue
                    ? (false, "positional-default")
                    : (true, "positional-no-default");
        }

        if (nullable) return (false, "nullable");
        if (prop.NullableAnnotation == NullableAnnotation.None && !prop.Type.IsValueType)
            return (false, "unresolved");
        return (true, "non-nullable");
    }

    private static bool HasUnresolvedNamingPolicy(INamedTypeSymbol type)
    {
        var attr = type.GetAttributes().FirstOrDefault(a => a.AttributeClass?.Name == "JsonObjectAttribute");
        if (attr is null) return false;
        foreach (var argument in attr.NamedArguments)
        {
            if (argument.Key != "NamingPolicy") continue;
            var text = argument.Value.Value?.ToString();
            if (text is null or "CamelCase" or "1") return false;
            return true;
        }
        return false;
    }

    private static string ToCamelCase(string name)
    {
        if (string.IsNullOrEmpty(name) || char.IsLower(name[0])) return name;
        return char.ToLowerInvariant(name[0]) + name[1..];
    }

    private static string FormatValidationAttribute(AttributeData attr)
    {
        var name = attr.AttributeClass!.Name.Replace("Attribute", "", StringComparison.Ordinal);
        if (name is "MinLength" or "MaxLength" or "StringLength" or "MinimumLength" or "MaximumLength" or "Range" or "Length" or "RegularExpression")
        {
            var args = attr.ConstructorArguments.Select(argument => argument.Value?.ToString() ?? "").ToList();
            if (args.Count > 0) return name + ":" + string.Join(':', args);
        }
        return name;
    }

    private static bool UsesStringEnum(ISymbol symbol)
    {
        foreach (var attr in symbol.GetAttributes())
        {
            if (attr.AttributeClass?.Name != "JsonConverterAttribute") continue;
            if (attr.ConstructorArguments.FirstOrDefault().Value is INamedTypeSymbol converter &&
                converter.Name == "JsonStringEnumConverter")
                return true;
        }
        return false;
    }

    private static (string? TypeText, string? Kind) DescribeItem(ITypeSymbol type)
    {
        type = UnwrapNullable(type);
        if (type is IArrayTypeSymbol array)
            return (array.ElementType.Name, MapKind(array.ElementType));
        if (type is INamedTypeSymbol named && IsCollectionName(named) && named.TypeArguments.Length == 1)
        {
            var element = named.TypeArguments[0];
            var text = element is INamedTypeSymbol elementNamed ? elementNamed.Name : element.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
            return (text, MapKind(element));
        }
        if (type is INamedTypeSymbol objectType && MapKind(type) == "object")
            return (objectType.Name, "object");
        return (null, null);
    }

    private static bool IsCollectionName(INamedTypeSymbol type) =>
        type.SpecialType != SpecialType.System_String &&
        type.Name is "List" or "IList" or "IReadOnlyList" or "ICollection" or "IReadOnlyCollection"
            or "IEnumerable" or "ISet" or "HashSet" or "Collection" or "IAsyncEnumerable";

    private static string MapKind(ITypeSymbol type)
    {
        type = UnwrapNullable(type);
        if (type.TypeKind == TypeKind.Enum) return "enum";
        if (type.SpecialType == SpecialType.System_Char) return "string";
        if (type.Name is "Guid" or "DateTime" or "DateTimeOffset" or "DateOnly" or "TimeOnly" or "TimeSpan" or "Uri")
            return "string";
        return type.SpecialType switch
        {
            SpecialType.System_String => "string",
            SpecialType.System_Boolean => "boolean",
            SpecialType.System_Byte or SpecialType.System_SByte or SpecialType.System_Int16 or SpecialType.System_UInt16
                or SpecialType.System_Int32 or SpecialType.System_UInt32 or SpecialType.System_Int64 or SpecialType.System_UInt64
                or SpecialType.System_Single or SpecialType.System_Double or SpecialType.System_Decimal => "number",
            _ when type is IArrayTypeSymbol => "array",
            _ when type is INamedTypeSymbol named && IsCollectionName(named) => "array",
            _ when type.TypeKind is TypeKind.Class or TypeKind.Struct or TypeKind.Interface => "object",
            _ => "unknown",
        };
    }

    private static List<string> FindFluentRules(
        Compilation compilation,
        INamedTypeSymbol dto,
        List<DtoFieldRecord> fields,
        CancellationToken ct)
    {
        var rules = new List<string>();
        var validators = compilation.GetSymbolsWithName(n => n.EndsWith("Validator", StringComparison.Ordinal), SymbolFilter.Type)
            .OfType<INamedTypeSymbol>();
        foreach (var validator in validators)
        {
            ct.ThrowIfCancellationRequested();
            var baseType = validator.BaseType;
            while (baseType is not null)
            {
                if (baseType.Name == "AbstractValidator" && baseType.TypeArguments.Length == 1 &&
                    SymbolEqualityComparer.Default.Equals(baseType.TypeArguments[0], dto))
                {
                    foreach (var loc in validator.DeclaringSyntaxReferences)
                    {
                        var node = loc.GetSyntax(ct);
                        foreach (var inv in node.DescendantNodes().OfType<InvocationExpressionSyntax>())
                        {
                            var text = inv.ToString();
                            if (text.Contains("RuleFor", StringComparison.Ordinal))
                                rules.Add(text.Length > 200 ? text[..200] : text);
                            var constraint = SimpleFluentConstraint(inv);
                            if (constraint is null) continue;
                            var field = fields.FirstOrDefault(candidate =>
                                string.Equals(candidate.Name, constraint.Value.Property, StringComparison.Ordinal));
                            if (field is not null && !field.Validation.Contains(constraint.Value.Token, StringComparer.Ordinal))
                                field.Validation.Add(constraint.Value.Token);
                        }
                    }
                }
                baseType = baseType.BaseType;
            }
        }
        foreach (var field in fields)
            field.Validation.Sort(StringComparer.Ordinal);
        return rules.Distinct(StringComparer.Ordinal).OrderBy(r => r, StringComparer.Ordinal).Take(50).ToList();
    }

    private static (string Property, string Token)? SimpleFluentConstraint(InvocationExpressionSyntax invocation)
    {
        if (invocation.Expression is not MemberAccessExpressionSyntax access) return null;
        var name = access.Name.Identifier.Text;
        if (name is not ("NotEmpty" or "NotNull" or "EmailAddress" or "MinimumLength" or "MaximumLength" or "MinLength" or "MaxLength"))
            return null;
        var property = PropertyFromRuleChain(invocation);
        if (property is null) return null;
        if (name is "MinimumLength" or "MaximumLength" or "MinLength" or "MaxLength")
        {
            var argument = invocation.ArgumentList.Arguments.FirstOrDefault()?.Expression;
            if (argument is not LiteralExpressionSyntax literal) return null;
            return (property, $"{name}:{literal.Token.ValueText}");
        }
        return (property, name);
    }

    private static string? PropertyFromRuleChain(InvocationExpressionSyntax invocation)
    {
        ExpressionSyntax? current = invocation.Expression;
        while (current is not null)
        {
            if (current is MemberAccessExpressionSyntax access)
            {
                if (access.Name.Identifier.Text == "RuleFor" && access.Parent is InvocationExpressionSyntax rule)
                    return LambdaMember(rule);
                current = access.Expression;
                continue;
            }
            if (current is InvocationExpressionSyntax nested)
            {
                if (nested.Expression is IdentifierNameSyntax identifier && identifier.Identifier.Text == "RuleFor")
                    return LambdaMember(nested);
                current = nested.Expression;
                continue;
            }
            break;
        }
        return null;
    }

    private static string? LambdaMember(InvocationExpressionSyntax ruleFor)
    {
        if (ruleFor.ArgumentList.Arguments.Count == 0) return null;
        var expression = ruleFor.ArgumentList.Arguments[0].Expression;
        if (expression is not LambdaExpressionSyntax lambda || lambda.ExpressionBody is not MemberAccessExpressionSyntax member)
            return null;
        return member.Name.Identifier.Text;
    }

    private static bool InheritsController(INamedTypeSymbol type)
    {
        for (var c = type.BaseType; c is not null; c = c.BaseType)
            if (c.Name is "ControllerBase" or "Controller") return true;
        return false;
    }

    private static bool InheritsDbContext(INamedTypeSymbol type)
    {
        for (var c = type.BaseType; c is not null; c = c.BaseType)
            if (c.Name == "DbContext") return true;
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
}
