using System.Diagnostics;

namespace VeritasAgent.Platform;

/// <summary>Runs OS tools with a hard timeout. Never throws: a missing tool simply yields null.</summary>
internal static class Shell
{
    private static readonly string[] SearchPath =
    [
        "/usr/local/sbin", "/usr/local/bin", "/usr/sbin", "/usr/bin", "/sbin", "/bin",
        "/usr/libexec", "/usr/libexec/ApplicationFirewall", "/opt/homebrew/bin", "/snap/bin"
    ];

    public sealed record Result(int ExitCode, string Stdout, string Stderr);

    public static string? Which(string tool)
    {
        if (tool.Contains('/')) return File.Exists(tool) ? tool : null;
        foreach (var dir in SearchPath)
        {
            var candidate = Path.Combine(dir, tool);
            if (File.Exists(candidate)) return candidate;
        }
        return null;
    }

    public static bool Has(string tool) => Which(tool) is not null;

    public static Result? Run(string tool, string arguments = "", int timeoutSeconds = 15)
    {
        var path = Which(tool);
        if (path is null) return null;
        try
        {
            var psi = new ProcessStartInfo(path, arguments)
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            // Stable, parseable output whatever the system locale.
            psi.Environment["LC_ALL"] = "C";
            psi.Environment["LANG"] = "C";
            psi.Environment["DEBIAN_FRONTEND"] = "noninteractive";
            psi.Environment["PATH"] = string.Join(':', SearchPath);

            using var proc = Process.Start(psi);
            if (proc is null) return null;
            var stdout = proc.StandardOutput.ReadToEndAsync();
            var stderr = proc.StandardError.ReadToEndAsync();
            if (!proc.WaitForExit(TimeSpan.FromSeconds(timeoutSeconds)))
            {
                try { proc.Kill(entireProcessTree: true); } catch { /* ignore */ }
                return null;
            }
            Task.WaitAll([stdout, stderr], TimeSpan.FromSeconds(5));
            return new Result(proc.ExitCode, stdout.IsCompletedSuccessfully ? stdout.Result : "",
                stderr.IsCompletedSuccessfully ? stderr.Result : "");
        }
        catch
        {
            return null;
        }
    }

    /// <summary>Stdout when the tool exited 0 (or any exit code if <paramref name="anyExitCode"/>).</summary>
    public static string? Output(string tool, string arguments = "", int timeoutSeconds = 15, bool anyExitCode = false)
    {
        var result = Run(tool, arguments, timeoutSeconds);
        if (result is null) return null;
        if (!anyExitCode && result.ExitCode != 0) return null;
        return result.Stdout;
    }

    public static string? ReadFile(string path)
    {
        try
        {
            return File.Exists(path) ? File.ReadAllText(path) : null;
        }
        catch
        {
            return null;
        }
    }

    public static string? ReadLine(string path) => ReadFile(path)?.Trim().Trim('\0') is { Length: > 0 } s ? s : null;
}
