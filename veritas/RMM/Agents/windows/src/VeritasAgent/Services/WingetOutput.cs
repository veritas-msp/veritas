using System.Globalization;
using System.Text.RegularExpressions;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>
/// Follows winget's output while it runs: turns its progress bars into job steps (download 45 %,
/// install…) and leaves them, and the spinner, out of the output kept for the console. Works
/// whatever winget's language: it reads the numbers, the units and the URLs, never the words.
/// </summary>
internal sealed partial class WingetProgressWatcher
{
    private readonly IProgress<JobProgress>? _progress;
    private readonly object _gate = new();
    private string _phase;

    /// <param name="uninstall">Uninstalls have a single step: no download.</param>
    public WingetProgressWatcher(IProgress<JobProgress>? progress, bool uninstall)
    {
        _progress = progress;
        _phase = uninstall ? "uninstall" : "prepare";
        _progress?.Report(new JobProgress(_phase));
    }

    /// <summary>ProcessRunner onLine: the line to keep (spinner removed), or null for a progress line.</summary>
    public string? OnLine(string raw)
    {
        // The spinner redraws itself with backspaces ("-\b\\\b|\b"): what is left is the text.
        var line = raw.Contains('\b') ? raw[(raw.LastIndexOf('\b') + 1)..] : raw;
        var trimmed = line.Trim();
        lock (_gate)
        {
            if (trimmed.Length == 0) return raw.Length == 0 ? raw : null;
            if (trimmed is "-" or "\\" or "|" or "/") return null;

            var bytes = BytesRegex().Match(trimmed);
            if (bytes.Success)
            {
                if (_phase != "uninstall")
                {
                    var current = ToBytes(bytes.Groups["cur"].Value, bytes.Groups["cu"].Value);
                    var total = ToBytes(bytes.Groups["max"].Value, bytes.Groups["mu"].Value);
                    _phase = "download";
                    double? pct = total > 0 ? Math.Round(Math.Min(100, current / total * 100), 1) : null;
                    _progress?.Report(new JobProgress("download", pct,
                        $"{bytes.Groups["cur"].Value} {bytes.Groups["cu"].Value} / {bytes.Groups["max"].Value} {bytes.Groups["mu"].Value}"));
                }
                return null;
            }

            // Bars and percentages carry no words: "████▒▒▒▒  45%", "[####----] 45%".
            if (!trimmed.Any(char.IsLetter))
            {
                var percent = PercentRegex().Match(trimmed);
                if (percent.Success)
                {
                    var pct = Math.Min(100, int.Parse(percent.Groups["p"].Value, CultureInfo.InvariantCulture));
                    // During the download it is the download's; otherwise the install's (MSIX).
                    if (_phase == "prepare") _phase = "install";
                    _progress?.Report(new JobProgress(_phase, pct));
                    return null;
                }
                // A bar without size nor percentage (size unknown): it only says it moves.
                if (!trimmed.Any(char.IsDigit)) return null;
            }

            if (_phase != "uninstall" && (trimmed.Contains("https://", StringComparison.OrdinalIgnoreCase)
                                          || trimmed.Contains("http://", StringComparison.OrdinalIgnoreCase)))
            {
                // "Downloading https://…" (also a dependency's): a download starts.
                _phase = "download";
                _progress?.Report(new JobProgress("download"));
            }
            else if (_phase == "download")
            {
                // First message after the download: hash checked, install starting.
                _phase = "install";
                _progress?.Report(new JobProgress("install"));
            }
            return line;
        }
    }

    /// <summary>Back to "preparing" before a second attempt (install retried without scope).</summary>
    public void Restart()
    {
        lock (_gate)
        {
            if (_phase == "uninstall") return;
            _phase = "prepare";
            _progress?.Report(new JobProgress("prepare"));
        }
    }

    private static double ToBytes(string number, string unit)
    {
        var value = double.Parse(number.Replace(',', '.'), CultureInfo.InvariantCulture);
        return unit.ToUpperInvariant() switch
        {
            "KB" => value * 1024,
            "MB" => value * 1024 * 1024,
            "GB" => value * 1024 * 1024 * 1024,
            "TB" => value * 1024 * 1024 * 1024 * 1024,
            _ => value
        };
    }

    // "22.8 MB / 50.0 MB" (winget writes its sizes with English units whatever the language).
    [GeneratedRegex(@"(?<cur>\d+(?:[.,]\d+)?)\s*(?<cu>B|KB|MB|GB|TB)\s*/\s*(?<max>\d+(?:[.,]\d+)?)\s*(?<mu>B|KB|MB|GB|TB)\b", RegexOptions.IgnoreCase)]
    private static partial Regex BytesRegex();

    [GeneratedRegex(@"(?<p>\d{1,3})\s?%\s*$")]
    private static partial Regex PercentRegex();
}

/// <summary>
/// winget exit codes (doc/windows/package-manager/winget/returnCodes.md) in words, with a short
/// reason the console translates. A few mean success: already installed, restart to finish.
/// </summary>
internal static class WingetCodes
{
    internal sealed record Info(string Reason, string Text, bool Success = false, bool RebootRequired = false);

    private static readonly Dictionary<uint, Info> Known = new()
    {
        [0x8A150014] = new("no_package", "no package has this exact id in the winget repository"),
        [0x8A150016] = new("multiple_packages", "several packages match: use the exact id"),
        [0x8A150010] = new("no_installer", "no installer of this package fits this machine (architecture, Windows version or scope)"),
        [0x8A150011] = new("hash_mismatch", "the downloaded installer does not match its checksum (published package being updated?)"),
        [0x8A150008] = new("download_failed", "downloading the installer failed"),
        [0x8A15003A] = new("policy", "winget is blocked by Group Policy"),
        [0x8A150046] = new("agreements", "source agreements were not accepted"),
        [0x8A150041] = new("agreements", "package agreements were not accepted"),
        [0x8A15002F] = new("no_uninstaller", "no uninstall command for this program"),
        [0x8A150030] = new("uninstall_failed", "the uninstall command failed"),
        [0x8A150101] = new("app_running", "the application is running: close it, then try again"),
        [0x8A150102] = new("install_in_progress", "another installation is in progress: try again later"),
        [0x8A150103] = new("app_running", "files are in use: close the application, then try again"),
        [0x8A150104] = new("missing_dependency", "a dependency is missing on this machine"),
        [0x8A150105] = new("disk_full", "the disk is full"),
        [0x8A150106] = new("no_memory", "not enough memory"),
        [0x8A150107] = new("no_network", "the installer needs internet access"),
        [0x8A150108] = new("installer_failed", "the installer failed (contact the vendor)"),
        [0x8A15010A] = new("reboot_first", "restart the machine, then try again"),
        [0x8A15010C] = new("cancelled", "the installation was cancelled"),
        [0x8A15010D] = new("other_version", "another version is already installed"),
        [0x8A15010E] = new("newer_version", "a newer version is already installed"),
        [0x8A15010F] = new("policy", "the organization's policies block this installation"),
        [0x8A150110] = new("missing_dependency", "the package dependencies failed to install"),
        [0x8A150111] = new("app_running", "the application is in use by another application"),
        [0x8A150113] = new("not_supported", "this package does not support this system"),
        [0x8A150114] = new("no_upgrade", "the installer cannot upgrade the installed version"),
        [0x8A150115] = new("installer_failed", "the installer failed with its own error code"),
        // Success
        [0x8A15002B] = new("already_installed", "already installed, no newer version available", Success: true),
        [0x8A150061] = new("already_installed", "already installed", Success: true),
        [0x8A150109] = new("reboot_required", "a restart is needed to finish", Success: true, RebootRequired: true),
        [0x8A15010B] = new("reboot_required", "the machine restarts to finish", Success: true, RebootRequired: true),
    };

    public const int NoApplicationsFound = unchecked((int)0x8A150014);
    public const int MultipleApplicationsFound = unchecked((int)0x8A150016);
    public const int NoApplicableInstaller = unchecked((int)0x8A150010);
    public const int NoUninstallInfo = unchecked((int)0x8A15002F);

    public static Info? Describe(int? code) => code is { } c && Known.TryGetValue(unchecked((uint)c), out var info) ? info : null;

    public static string Hex(int code) => $"0x{unchecked((uint)code):X8}";

    /// <summary>The job result of a winget run: readable error, reason for the console, restart flag.</summary>
    public static JobResult ToJobResult(ProcessOutcome outcome, string what)
    {
        if (outcome.TimedOut || outcome.StartError is not null)
            return JobResult.FromProcess(outcome, what);
        var code = outcome.ExitCode ?? -1;
        if (code == 0)
            return JobResult.Ok(outcome.Output, new Dictionary<string, object?> { ["rebootRequired"] = false });
        var info = Describe(code);
        var data = new Dictionary<string, object?>
        {
            ["wingetCode"] = Hex(code),
            ["reason"] = info?.Reason,
            ["rebootRequired"] = info?.RebootRequired ?? false
        };
        if (info is { Success: true })
            return JobResult.Ok($"{outcome.Output.TrimEnd()}\n→ {info.Text}.", data, code);
        return new JobResult
        {
            Status = "failed",
            Error = $"{what}: {info?.Text ?? "failed"} ({Hex(code)})",
            Output = outcome.Output,
            ExitCode = code,
            Result = data
        };
    }
}
