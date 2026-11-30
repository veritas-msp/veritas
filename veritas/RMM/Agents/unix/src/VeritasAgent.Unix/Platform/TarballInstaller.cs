using Microsoft.Extensions.Hosting;

namespace VeritasAgent.Platform;

/// <summary>
/// Self-update for Linux/macOS: unpack the new version next to the running one, check it starts,
/// flip the <c>current</c> symlink atomically, then exit so systemd/launchd restart us on the new binary.
/// The launcher script rolls back to <c>previous</c> if the new version keeps crashing before it reports.
/// </summary>
internal sealed class TarballInstaller : IPackageInstaller
{
    private const int KeepVersions = 3;
    private readonly UnixPaths _paths;
    private readonly IHostApplicationLifetime _lifetime;
    private readonly ILogger<TarballInstaller> _logger;

    public TarballInstaller(UnixPaths paths, IHostApplicationLifetime lifetime, ILogger<TarballInstaller> logger)
    {
        _paths = paths;
        _lifetime = lifetime;
        _logger = logger;
    }

    public string PackageFormat => "tar.gz";

    public Task<string?> InstallAsync(string packagePath, string targetVersion, CancellationToken ct)
    {
        var error = Stage(packagePath, targetVersion, out var versionDir);
        if (error is not null) return Task.FromResult<string?>(error);

        error = Activate(_paths, versionDir!);
        if (error is not null) return Task.FromResult<string?>(error);

        _logger.LogInformation("Agent {Version} activated — restarting service", targetVersion);
        PruneOldVersions();
        // systemd (Restart=always) / launchd (KeepAlive) start the new binary.
        _ = Task.Run(async () =>
        {
            await Task.Delay(1500);
            _lifetime.StopApplication();
        });
        return Task.FromResult<string?>(null);
    }

    private string? Stage(string packagePath, string targetVersion, out string? versionDir)
    {
        versionDir = Path.Combine(_paths.VersionsDirectory, targetVersion);
        var staging = versionDir + ".staging";
        try
        {
            if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
            Directory.CreateDirectory(staging);
            var tar = Shell.Run("tar", $"-xzf \"{packagePath}\" -C \"{staging}\"", timeoutSeconds: 120);
            if (tar is null || tar.ExitCode != 0)
                return $"Could not extract package: {tar?.Stderr.Trim() ?? "tar unavailable"}";

            // Archives may contain a top-level folder.
            var binary = Directory.EnumerateFiles(staging, UnixPaths.BinaryName, SearchOption.AllDirectories).FirstOrDefault();
            if (binary is null) return "Package does not contain the veritas-agent binary";
            var root = Path.GetDirectoryName(binary)!;
            foreach (var file in Directory.EnumerateFiles(root))
            {
                if (Path.GetFileName(file) is UnixPaths.BinaryName or UnixPaths.LauncherName)
                    UnixConfigStore.TrySetMode(file, (UnixFileMode)0b111_101_101); // 0755
            }

            if (OperatingSystem.IsMacOS()) ServiceInstaller.MacSign(binary);
            var probe = Shell.Run(binary, "--version", timeoutSeconds: 30);
            var reported = probe?.Stdout.Trim();
            if (probe is null || probe.ExitCode != 0 || !Services.VersionUtil.IsSame(reported, targetVersion))
                return $"New binary failed its self-test (reported '{reported ?? "nothing"}', expected {targetVersion})";

            if (Directory.Exists(versionDir)) Directory.Delete(versionDir, recursive: true);
            Directory.Move(root, versionDir);
            if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
            return null;
        }
        catch (Exception ex)
        {
            try { if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true); } catch { /* ignore */ }
            return $"Could not stage the update: {ex.Message}";
        }
    }

    /// <summary>Points <c>current</c> at <paramref name="versionDir"/> (keeping the old target as <c>previous</c>).</summary>
    internal static string? Activate(UnixPaths paths, string versionDir)
    {
        try
        {
            Directory.CreateDirectory(paths.InstallRoot);
            var oldTarget = ResolveLink(paths.CurrentLink);
            if (oldTarget is not null && !PathsEqual(oldTarget, versionDir))
                ReplaceLink(paths.PreviousLink, oldTarget);
            ReplaceLink(paths.CurrentLink, versionDir);

            // Keep the launcher in bin/ in sync with the active version.
            var launcher = Path.Combine(versionDir, UnixPaths.LauncherName);
            if (File.Exists(launcher))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(paths.LauncherPath)!);
                var tmp = paths.LauncherPath + ".new";
                File.Copy(launcher, tmp, overwrite: true);
                UnixConfigStore.TrySetMode(tmp, (UnixFileMode)0b111_101_101);
                File.Move(tmp, paths.LauncherPath, overwrite: true);
            }
            return null;
        }
        catch (Exception ex)
        {
            return $"Could not activate the new version: {ex.Message}";
        }
    }

    private static string? ResolveLink(string link)
    {
        try
        {
            var info = new DirectoryInfo(link);
            if (info.LinkTarget is null) return null;
            return Path.IsPathRooted(info.LinkTarget) ? info.LinkTarget : Path.GetFullPath(Path.Combine(Path.GetDirectoryName(link)!, info.LinkTarget));
        }
        catch
        {
            return null;
        }
    }

    /// <summary>rename(2) over the old link: readers never see a missing <c>current</c>.</summary>
    private static void ReplaceLink(string link, string target)
    {
        var tmp = link + ".tmp";
        if (File.Exists(tmp) || Directory.Exists(tmp) || new FileInfo(tmp).LinkTarget is not null)
            File.Delete(tmp);
        File.CreateSymbolicLink(tmp, target);
        var mv = Shell.Run("mv", OperatingSystem.IsMacOS() ? $"-fh \"{tmp}\" \"{link}\"" : $"-Tf \"{tmp}\" \"{link}\"");
        if (mv is null || mv.ExitCode != 0)
            throw new IOException($"mv failed: {mv?.Stderr.Trim()}");
    }

    private static bool PathsEqual(string a, string b) =>
        string.Equals(Path.GetFullPath(a).TrimEnd('/'), Path.GetFullPath(b).TrimEnd('/'), StringComparison.Ordinal);

    private void PruneOldVersions()
    {
        try
        {
            var keep = new HashSet<string>(StringComparer.Ordinal);
            foreach (var link in new[] { _paths.CurrentLink, _paths.PreviousLink })
                if (ResolveLink(link) is { } t) keep.Add(Path.GetFullPath(t).TrimEnd('/'));

            var dirs = Directory.EnumerateDirectories(_paths.VersionsDirectory)
                .Select(d => new DirectoryInfo(d))
                .OrderByDescending(d => d.CreationTimeUtc)
                .ToList();
            foreach (var dir in dirs.Skip(KeepVersions))
            {
                if (keep.Contains(dir.FullName.TrimEnd('/'))) continue;
                try { dir.Delete(recursive: true); } catch { /* ignore */ }
            }
        }
        catch
        {
            // best-effort
        }
    }
}
