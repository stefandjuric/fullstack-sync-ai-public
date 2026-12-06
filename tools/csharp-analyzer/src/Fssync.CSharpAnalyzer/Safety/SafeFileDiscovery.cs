using System.Security.Cryptography;
using System.Text;

namespace Fssync.CSharpAnalyzer.Safety;

public static class SafeFileDiscovery
{
    private static readonly HashSet<string> ExcludedDirs = new(StringComparer.OrdinalIgnoreCase)
    {
        "bin", "obj", ".git", "node_modules", "dist", "build", "TestResults", ".vs", ".idea",
    };

    public static IReadOnlyList<DiscoveredFile> DiscoverCSharpFiles(
        string projectRoot,
        string backendRoot,
        int maxFiles,
        int maxFileBytes,
        out List<string> omissions)
    {
        omissions = new List<string>();
        var project = Path.GetFullPath(projectRoot);
        var backend = Path.GetFullPath(backendRoot);
        string realBackend;
        try
        {
            realBackend = Path.GetFullPath(new DirectoryInfo(backend).FullName);
        }
        catch (Exception ex)
        {
            omissions.Add($"BACKEND_ROOT_UNREADABLE: {ex.Message}");
            return Array.Empty<DiscoveredFile>();
        }

        if (!Directory.Exists(realBackend))
        {
            omissions.Add("BACKEND_ROOT_MISSING");
            return Array.Empty<DiscoveredFile>();
        }

        var files = new List<DiscoveredFile>();
        Walk(realBackend, realBackend, project, 0, maxFiles, maxFileBytes, files, omissions);
        files.Sort((a, b) => string.CompareOrdinal(a.RelativePath, b.RelativePath));
        return files;
    }

    private static void Walk(
        string dir,
        string realBackend,
        string projectRoot,
        int depth,
        int maxFiles,
        int maxFileBytes,
        List<DiscoveredFile> files,
        List<string> omissions)
    {
        if (depth > 12 || files.Count >= maxFiles) return;

        IEnumerable<FileSystemInfo> entries;
        try
        {
            entries = new DirectoryInfo(dir).EnumerateFileSystemInfos()
                .OrderBy(e => e.Name, StringComparer.Ordinal);
        }
        catch (Exception ex)
        {
            omissions.Add($"DIR_UNREADABLE:{dir}:{ex.Message}");
            return;
        }

        foreach (var entry in entries)
        {
            if (files.Count >= maxFiles)
            {
                omissions.Add($"MAX_FILES_REACHED:{maxFiles}");
                return;
            }

            if ((entry.Attributes & FileAttributes.ReparsePoint) != 0)
            {
                omissions.Add($"SYMLINK_SKIPPED:{entry.FullName}");
                continue;
            }

            if (entry is DirectoryInfo di)
            {
                if (ExcludedDirs.Contains(di.Name) || di.Name.StartsWith('.')) continue;
                string realDir;
                try
                {
                    realDir = Path.GetFullPath(di.FullName);
                }
                catch
                {
                    continue;
                }

                if (!realDir.StartsWith(realBackend, StringComparison.Ordinal))
                {
                    omissions.Add($"PATH_ESCAPE_SKIPPED:{di.FullName}");
                    continue;
                }

                Walk(realDir, realBackend, projectRoot, depth + 1, maxFiles, maxFileBytes, files, omissions);
                continue;
            }

            if (entry is not FileInfo fi) continue;
            if (!fi.Name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) continue;
            if (fi.Name.EndsWith(".g.cs", StringComparison.OrdinalIgnoreCase)) continue;
            if (fi.Name.EndsWith(".Designer.cs", StringComparison.OrdinalIgnoreCase)) continue;

            string realFile;
            try
            {
                realFile = Path.GetFullPath(fi.FullName);
            }
            catch
            {
                continue;
            }

            if (!realFile.StartsWith(realBackend, StringComparison.Ordinal))
            {
                omissions.Add($"PATH_ESCAPE_SKIPPED:{fi.FullName}");
                continue;
            }

            if (fi.Length > maxFileBytes)
            {
                omissions.Add($"FILE_TOO_LARGE:{Relative(projectRoot, realFile)}:{fi.Length}");
                continue;
            }

            string text;
            try
            {
                text = File.ReadAllText(realFile);
            }
            catch (Exception ex)
            {
                omissions.Add($"FILE_UNREADABLE:{Relative(projectRoot, realFile)}:{ex.Message}");
                continue;
            }

            var relative = Relative(projectRoot, realFile);
            files.Add(new DiscoveredFile(relative, realFile, text, Sha256Hex(text)));
        }
    }

    public static string Relative(string root, string absolute)
    {
        var rel = Path.GetRelativePath(root, absolute).Replace('\\', '/');
        return rel;
    }

    public static string Sha256Hex(string text)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(text));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}

public sealed record DiscoveredFile(string RelativePath, string AbsolutePath, string Text, string ContentHash);
