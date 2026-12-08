using System.Collections.Immutable;
using Fssync.CSharpAnalyzer.Safety;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace Fssync.CSharpAnalyzer.Analysis;

public sealed class AnalysisCompilation
{
    public required CSharpCompilation Compilation { get; init; }
    public required IReadOnlyDictionary<string, SyntaxTree> TreesByRelativePath { get; init; }
    public required IReadOnlyList<DiscoveredFile> Files { get; init; }
    public required string ReferenceMode { get; init; }
    public required bool PartialCoverage { get; init; }
    public required IReadOnlyList<string> ReferenceNotes { get; init; }
}

public static class CompilationFactory
{
    public static AnalysisCompilation Create(IReadOnlyList<DiscoveredFile> files)
    {
        var trees = new Dictionary<string, SyntaxTree>(StringComparer.Ordinal);
        var parseOptions = CSharpParseOptions.Default.WithLanguageVersion(LanguageVersion.CSharp12);
        foreach (var file in files)
        {
            var tree = CSharpSyntaxTree.ParseText(
                file.Text,
                parseOptions,
                path: file.RelativePath,
                encoding: System.Text.Encoding.UTF8);
            trees[file.RelativePath] = tree;
        }

        var references = new List<MetadataReference>();
        var notes = new List<string>();
        var partial = false;

        // Trusted platform assemblies from the analyzer runtime (never target bin/).
        var trusted = (string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES");
        if (!string.IsNullOrEmpty(trusted))
        {
            foreach (var path in trusted.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            {
                try
                {
                    references.Add(MetadataReference.CreateFromFile(path));
                }
                catch
                {
                    // ignore unreadable platform refs
                }
            }
            notes.Add("trusted-platform-assemblies");
        }
        else
        {
            partial = true;
            notes.Add("trusted-platform-assemblies-unavailable");
            AddIfExists(references, typeof(object).Assembly.Location);
            AddIfExists(references, typeof(Enumerable).Assembly.Location);
            AddIfExists(references, typeof(System.Runtime.CompilerServices.IsExternalInit).Assembly.Location);
        }

        // Analyzer-owned framework metadata (not target assemblies).
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Mvc.ControllerBase));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Mvc.RouteAttribute));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Mvc.HttpGetAttribute));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Builder.WebApplication));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Http.TypedResults));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute));
        AddTypeAssembly(references, notes, typeof(Microsoft.AspNetCore.Routing.RouteGroupBuilder));
        AddTypeAssembly(references, notes, typeof(Microsoft.Extensions.DependencyInjection.ServiceCollectionServiceExtensions));
        AddTypeAssembly(references, notes, typeof(Microsoft.EntityFrameworkCore.DbContext));
        AddTypeAssembly(references, notes, typeof(Microsoft.EntityFrameworkCore.DbSet<>));
        AddTypeAssembly(references, notes, typeof(FluentValidation.AbstractValidator<>));
        AddTypeAssembly(references, notes, typeof(System.ComponentModel.DataAnnotations.RequiredAttribute));
        AddTypeAssembly(references, notes, typeof(System.Text.Json.Serialization.JsonPropertyNameAttribute));
        AddTypeAssembly(references, notes, typeof(System.Threading.Tasks.Task));
        AddTypeAssembly(references, notes, typeof(System.Collections.Generic.List<>));

        // Deduplicate by display path.
        var unique = references
            .GroupBy(r => r.Display ?? r.ToString(), StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToImmutableArray();

        var compilation = CSharpCompilation.Create(
            assemblyName: "FssyncAnalyzedBackend",
            syntaxTrees: trees.Values,
            references: unique,
            options: new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Debug,
                allowUnsafe: false,
                concurrentBuild: false,
                deterministic: true));

        // Intentionally never call Emit / run generators / load target assemblies.
        return new AnalysisCompilation
        {
            Compilation = compilation,
            TreesByRelativePath = trees,
            Files = files,
            ReferenceMode = "analyzer-framework-refs",
            PartialCoverage = partial,
            ReferenceNotes = notes,
        };
    }

    private static void AddTypeAssembly(List<MetadataReference> refs, List<string> notes, Type type)
    {
        try
        {
            var loc = type.Assembly.Location;
            if (string.IsNullOrEmpty(loc)) return;
            refs.Add(MetadataReference.CreateFromFile(loc));
            notes.Add($"ref:{Path.GetFileName(loc)}");
        }
        catch (Exception ex)
        {
            notes.Add($"ref-miss:{type.FullName}:{ex.GetType().Name}");
        }
    }

    private static void AddIfExists(List<MetadataReference> refs, string? path)
    {
        if (!string.IsNullOrEmpty(path) && File.Exists(path))
        {
            refs.Add(MetadataReference.CreateFromFile(path));
        }
    }
}
