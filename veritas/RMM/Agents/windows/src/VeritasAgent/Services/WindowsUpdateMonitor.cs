using System.Globalization;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.ServiceProcess;
using System.Text.Json;
using Microsoft.Win32;

namespace VeritasAgent.Services;

/// <summary>Last Windows Update scan, kept on disk so a restart does not lose it.</summary>
internal sealed class WindowsUpdateScanState
{
    public string? ScanId { get; set; }
    public DateTime? LastAttemptAtUtc { get; set; }
    public DateTime? LastSuccessAtUtc { get; set; }
    public double? DurationSeconds { get; set; }
    /// <summary>Error of the last attempt (null when it succeeded). The data stays the last good one.</summary>
    public string? Error { get; set; }
    public string? ErrorCode { get; set; }
    public WindowsUpdateScanData? Data { get; set; }
}

/// <summary>
/// Runs the Windows Update scan on its own schedule (every N hours, after a reboot, after an
/// install) on a background STA thread, and reports the last result with every heartbeat.
/// A slow or stuck Windows Update never delays a heartbeat.
/// </summary>
[SupportedOSPlatform("windows")]
internal sealed class WindowsUpdateMonitor : IOsUpdateScanner
{
    /// <summary>After a boot, let Windows Update start before searching.</summary>
    private static readonly TimeSpan BootSettle = TimeSpan.FromMinutes(5);
    /// <summary>A failed scan is retried sooner than the normal interval.</summary>
    private static readonly TimeSpan FailedRetry = TimeSpan.FromHours(1);
    /// <summary>A search still running after this long is reported as stuck.</summary>
    private static readonly TimeSpan StuckAfter = TimeSpan.FromMinutes(30);
    /// <summary>Failures that a later success of the same update did not fix, over this window.</summary>
    private static readonly TimeSpan FailureWindow = TimeSpan.FromDays(30);

    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = false };

    private readonly string _statePath;
    private readonly ILogger? _logger;
    private readonly object _gate = new();
    private WindowsUpdateScanState _state;
    private Task? _running;
    private DateTime _runningSinceUtc;
    private bool _invalidated;

    public WindowsUpdateMonitor(IAgentPaths paths, ILogger<WindowsUpdateMonitor> logger)
        : this(Path.Combine(paths.DataDirectory, "windows-update-scan.json"), logger)
    {
    }

    internal WindowsUpdateMonitor(string statePath, ILogger? logger)
    {
        _statePath = statePath;
        _logger = logger;
        _state = LoadState();
    }

    public event Action? ScanCompleted;

    public string? CurrentScanId
    {
        get { lock (_gate) return _state.ScanId; }
    }

    public void ScanInBackgroundIfDue(TimeSpan interval)
    {
        lock (_gate)
        {
            if (_running is not null || !IsDueLocked(interval)) return;
            StartLocked();
        }
    }

    public void EnsureFresh(TimeSpan maxAge, TimeSpan timeout)
    {
        Task task;
        lock (_gate)
        {
            if (_running is null)
            {
                var fresh = !_invalidated
                    && _state.Error is null
                    && _state.LastAttemptAtUtc is DateTime last
                    && DateTime.UtcNow - last <= maxAge;
                if (fresh) return;
                task = StartLocked();
            }
            else
            {
                task = _running;
            }
        }
        try
        {
            task.Wait(timeout);
        }
        catch
        {
            // the outcome is in the state
        }
    }

    public void Invalidate()
    {
        lock (_gate) _invalidated = true;
    }

    private bool IsDueLocked(TimeSpan interval)
    {
        if (_state.LastAttemptAtUtc is not DateTime last) return true; // never scanned
        var now = DateTime.UtcNow;
        var uptime = TimeSpan.FromMilliseconds(Environment.TickCount64);
        if (uptime < BootSettle) return false;
        if (_invalidated) return true;
        // Updates finish installing at reboot: the list from before the boot is outdated.
        if (last < now - uptime) return true;
        var wait = _state.Error is null || interval < FailedRetry ? interval : FailedRetry;
        return now - last >= wait;
    }

    private Task StartLocked()
    {
        _invalidated = false;
        _runningSinceUtc = DateTime.UtcNow;
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            var started = DateTime.UtcNow;
            WindowsUpdateScanData? data = null;
            Exception? error = null;
            try
            {
                data = WindowsUpdateScanner.Scan();
            }
            catch (Exception ex)
            {
                error = ex;
            }
            try
            {
                Complete(started, data, error);
            }
            finally
            {
                done.TrySetResult();
            }
            try
            {
                ScanCompleted?.Invoke();
            }
            catch
            {
                // listener failure is not the scan's
            }
        })
        {
            IsBackground = true,
            Name = "VeritasWuaScan"
        };
        thread.SetApartmentState(ApartmentState.STA);
        _running = done.Task;
        thread.Start();
        _logger?.LogInformation("Windows Update scan started");
        return _running;
    }

    private void Complete(DateTime startedUtc, WindowsUpdateScanData? data, Exception? error)
    {
        WindowsUpdateScanState snapshot;
        lock (_gate)
        {
            var next = new WindowsUpdateScanState
            {
                ScanId = startedUtc.ToString("yyyyMMdd'T'HHmmss'Z'", CultureInfo.InvariantCulture) + "-" + Guid.NewGuid().ToString("N")[..6],
                LastAttemptAtUtc = startedUtc,
                DurationSeconds = Math.Round((DateTime.UtcNow - startedUtc).TotalSeconds, 1),
                LastSuccessAtUtc = _state.LastSuccessAtUtc,
                Data = _state.Data
            };
            if (error is null && data is not null)
            {
                next.LastSuccessAtUtc = startedUtc;
                next.Data = data;
            }
            else
            {
                var inner = error is System.Reflection.TargetInvocationException { InnerException: { } ie } ? ie : error;
                next.Error = string.IsNullOrWhiteSpace(inner?.Message) ? "Windows Update scan failed" : inner!.Message.Trim();
                next.ErrorCode = inner is COMException com ? $"0x{com.HResult:X8}" : null;
            }
            _state = next;
            _running = null;
            snapshot = next;
        }

        if (snapshot.Error is null)
        {
            var pending = snapshot.Data?.Updates.Count(u => IsPendingWork(u)) ?? 0;
            _logger?.LogInformation("Windows Update scan done in {Seconds}s: {Pending} pending update(s)", snapshot.DurationSeconds, pending);
        }
        else
        {
            _logger?.LogWarning("Windows Update scan failed ({Code}): {Error}", snapshot.ErrorCode ?? "-", snapshot.Error);
        }
        SaveState(snapshot);
    }

    /// <summary>
    /// Counted as pending: software updates Windows will install. Not optional previews, not feature
    /// upgrades, not antivirus definitions (installed several times a day on their own).
    /// </summary>
    private static bool IsPendingWork(WindowsPendingUpdate u) =>
        u.Kind == "software"
        && !u.Optional
        && u.Classification != "upgrade"
        && !WindowsUpdateClassification.IsDefinition(u.Classification, u.Kb);

    // ---------- report ----------

    public Dictionary<string, object?> GetReport(bool includeDetails)
    {
        WindowsUpdateScanState state;
        bool running;
        DateTime runningSince;
        lock (_gate)
        {
            state = _state;
            running = _running is not null;
            runningSince = _runningSinceUtc;
        }

        var now = DateTime.UtcNow;
        var report = new Dictionary<string, object?>
        {
            ["scanSource"] = "wua",
            ["scanId"] = state.ScanId,
            ["lastScanAt"] = Iso(state.LastSuccessAtUtc),
            ["lastScanAttemptAt"] = Iso(state.LastAttemptAtUtc),
            ["scanDurationSec"] = state.DurationSeconds,
            ["scanError"] = state.Error,
            ["scanErrorCode"] = state.ErrorCode,
            ["scanInProgress"] = running
        };
        if (running && now - runningSince > StuckAfter)
        {
            report["scanStuck"] = true;
            report["scanError"] ??= $"Windows Update search still running after {(int)(now - runningSince).TotalMinutes} min";
        }

        var data = state.Data;
        report["health"] = ReadHealth(data?.MicrosoftUpdate);
        if (data is null || state.LastSuccessAtUtc is null)
            return report;

        var software = data.Updates.Where(u => u.Kind == "software").ToList();
        var pending = software.Where(IsPendingWork).ToList();
        var security = pending.Where(u => WindowsUpdateClassification.IsSecurity(u.Classification, u.Severity)).ToList();
        report["pending"] = pending.Count > 0;
        report["pendingCount"] = pending.Count;
        report["securityPendingCount"] = security.Count;
        report["criticalPendingCount"] = security.Count(u => string.Equals(u.Severity, "Critical", StringComparison.OrdinalIgnoreCase));
        report["rebootLikelyCount"] = pending.Count(u => u.RebootLikely);
        report["oldestPendingSecurityReleasedAt"] = Iso(security.Where(u => u.ReleasedAtUtc is not null).Select(u => u.ReleasedAtUtc).Min());
        report["driverCount"] = data.Updates.Count(u => u.Kind == "driver");
        report["optionalCount"] = software.Count(u => u.Optional && u.Classification != "upgrade");
        report["upgradeCount"] = software.Count(u => u.Classification == "upgrade");
        report["definitionPendingCount"] = software.Count(u => WindowsUpdateClassification.IsDefinition(u.Classification, u.Kb));
        report["lastDefinitionUpdateAt"] = Iso(data.LastDefinitionUpdateAtUtc);
        report["windowsLastSearchSuccessAt"] = Iso(data.WindowsLastSearchSuccessAtUtc);
        report["windowsLastInstallSuccessAt"] = Iso(data.WindowsLastInstallSuccessAtUtc);

        var installs = data.History.Where(h => h.Operation == "install").ToList();
        // Last update with a KB (Windows, .NET, Office…): drivers have none.
        report["lastInstallSuccessAt"] = Iso(installs.FirstOrDefault(h => h.Kb is not null && h.Result is "succeeded" or "succeededWithErrors")?.DateUtc);
        var failures = UnresolvedFailures(installs, now);
        report["installFailureCount"] = failures.Count;
        report["lastInstallFailureAt"] = Iso(failures.FirstOrDefault()?.DateUtc);

        if (includeDetails)
        {
            report["pendingItems"] = pending.Select(ToItem).ToList();
            report["driverItems"] = data.Updates.Where(u => u.Kind == "driver").Select(ToItem).ToList();
            report["optionalItems"] = software.Where(u => u.Optional && u.Classification != "upgrade").Select(ToItem).ToList();
            report["upgradeItems"] = software.Where(u => u.Classification == "upgrade").Select(ToItem).ToList();
            report["history"] = data.History.Select(ToHistoryItem).ToList();
        }
        return report;
    }

    /// <summary>Failed installs of the last 30 days not followed by a success of the same update (newest first).</summary>
    internal static List<WindowsUpdateHistoryItem> UnresolvedFailures(IReadOnlyList<WindowsUpdateHistoryItem> installsNewestFirst, DateTime nowUtc)
    {
        var succeeded = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var counted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var failures = new List<WindowsUpdateHistoryItem>();
        foreach (var entry in installsNewestFirst)
        {
            var key = entry.UpdateId ?? entry.Kb ?? entry.Title;
            if (entry.Result is "succeeded" or "succeededWithErrors")
            {
                succeeded.Add(key);
                continue;
            }
            if (entry.Result is not ("failed" or "aborted")) continue;
            if (nowUtc - entry.DateUtc > FailureWindow) continue;
            if (succeeded.Contains(key) || !counted.Add(key)) continue;
            failures.Add(entry);
        }
        return failures;
    }

    private static Dictionary<string, object?> ToItem(WindowsPendingUpdate u) => new()
    {
        ["updateId"] = u.UpdateId,
        ["revision"] = u.Revision,
        ["title"] = u.Title,
        ["kb"] = u.Kb,
        ["classification"] = u.Classification,
        // "category" / "categories" kept for consoles older than 2.1.61.
        ["category"] = u.ClassificationName ?? u.Categories.FirstOrDefault(),
        ["categories"] = u.Categories,
        ["product"] = u.Product,
        ["severity"] = u.Severity,
        ["security"] = WindowsUpdateClassification.IsSecurity(u.Classification, u.Severity),
        ["cves"] = u.Cves,
        ["releasedAt"] = Iso(u.ReleasedAtUtc),
        ["sizeMB"] = u.SizeMB,
        ["rebootLikely"] = u.RebootLikely,
        ["downloaded"] = u.Downloaded,
        ["optional"] = u.Optional
    };

    private static Dictionary<string, object?> ToHistoryItem(WindowsUpdateHistoryItem h) => new()
    {
        ["date"] = Iso(h.DateUtc),
        ["title"] = h.Title,
        ["kb"] = h.Kb,
        ["updateId"] = h.UpdateId,
        ["operation"] = h.Operation,
        ["result"] = h.Result,
        ["errorCode"] = h.ErrorCode,
        ["classification"] = h.Classification
    };

    // ---------- Windows Update settings (registry + services: cheap, read every heartbeat) ----------

    private const string PolicyKey = @"SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate";
    private const string PolicyAuKey = @"SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU";
    private const string MdmKey = @"SOFTWARE\Microsoft\PolicyManager\current\device\Update";
    private const string UxSettingsKey = @"SOFTWARE\Microsoft\WindowsUpdate\UX\Settings";
    /// <summary>A pause started by policy lasts 35 days.</summary>
    private static readonly TimeSpan PolicyPauseLength = TimeSpan.FromDays(35);

    internal static Dictionary<string, object?> ReadHealth(bool? microsoftUpdate)
    {
        var health = new Dictionary<string, object?>();
        try
        {
            using var policy = Registry.LocalMachine.OpenSubKey(PolicyKey);
            using var au = Registry.LocalMachine.OpenSubKey(PolicyAuKey);
            using var mdm = Registry.LocalMachine.OpenSubKey(MdmKey);
            using var ux = Registry.LocalMachine.OpenSubKey(UxSettingsKey);

            var wsusServer = (policy?.GetValue("WUServer") as string)?.Trim();
            var usesWsus = DWord(au, "UseWUServer") == 1 && !string.IsNullOrEmpty(wsusServer);
            health["source"] = usesWsus ? "wsus" : microsoftUpdate == true ? "microsoft-update" : "windows-update";
            health["wsusServer"] = usesWsus ? wsusServer : null;
            health["microsoftUpdate"] = microsoftUpdate;
            health["internetBlocked"] = DWord(policy, "DoNotConnectToWindowsUpdateInternetLocations") == 1;

            health["autoUpdate"] = DWord(au, "NoAutoUpdate") == 1
                ? "disabled"
                : DWord(au, "AUOptions") switch
                {
                    2 => "notify",
                    3 => "download",
                    4 => "scheduled",
                    5 => "local-admin",
                    7 => "notify-restart",
                    _ => "default"
                };

            // Deferrals: group policy first, then MDM (Intune / Windows Update for Business).
            health["qualityDeferralDays"] = DWord(policy, "DeferQualityUpdates") == 1
                ? DWord(policy, "DeferQualityUpdatesPeriodInDays")
                : DWord(mdm, "DeferQualityUpdatesPeriodInDays") is int q and > 0 ? q : null;
            health["featureDeferralDays"] = DWord(policy, "DeferFeatureUpdates") == 1
                ? DWord(policy, "DeferFeatureUpdatesPeriodInDays")
                : DWord(mdm, "DeferFeatureUpdatesPeriodInDays") is int f and > 0 ? f : null;
            health["targetReleaseVersion"] = DWord(policy, "TargetReleaseVersion") == 1
                ? string.Join(" ", new[] { policy?.GetValue("ProductVersion") as string, policy?.GetValue("TargetReleaseVersionInfo") as string }
                    .Where(x => !string.IsNullOrWhiteSpace(x)))
                : null;

            var now = DateTime.UtcNow;
            var pauseEnds = new List<DateTime>();
            foreach (var name in new[] { "PauseUpdatesExpiryTime", "PauseQualityUpdatesEndTime" })
            {
                if (ParseDate(ux?.GetValue(name)) is DateTime end) pauseEnds.Add(end);
            }
            foreach (var key in new[] { policy, mdm })
            {
                if (ParseDate(key?.GetValue("PauseQualityUpdatesStartTime")) is DateTime start)
                    pauseEnds.Add(start + PolicyPauseLength);
            }
            var pausedUntil = pauseEnds.Where(d => d > now).DefaultIfEmpty().Max();
            health["pausedUntil"] = pausedUntil == default ? null : Iso(pausedUntil);
        }
        catch
        {
            // registry unreadable: report what we have
        }

        var services = new Dictionary<string, object?>();
        var disabled = new List<string>();
        foreach (var name in new[] { "wuauserv", "UsoSvc" })
        {
            try
            {
                using var sc = new ServiceController(name);
                var startType = sc.StartType switch
                {
                    ServiceStartMode.Automatic => "auto",
                    ServiceStartMode.Manual => "manual",
                    ServiceStartMode.Disabled => "disabled",
                    var other => other.ToString().ToLowerInvariant()
                };
                services[name] = startType;
                if (startType == "disabled") disabled.Add(name);
            }
            catch
            {
                // service absent (Server Core variants, stripped images)
            }
        }
        health["services"] = services;
        health["disabledServices"] = disabled;
        return health;
    }

    private static int? DWord(RegistryKey? key, string name) => key?.GetValue(name) is int v ? v : null;

    private static DateTime? ParseDate(object? value)
    {
        if (value is not string text || string.IsNullOrWhiteSpace(text)) return null;
        return DateTime.TryParse(text.Trim(), CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d)
            ? d
            : null;
    }

    private static string? Iso(DateTime? value) =>
        value is DateTime d ? DateTime.SpecifyKind(d, DateTimeKind.Utc).ToString("o", CultureInfo.InvariantCulture) : null;

    // ---------- persistence ----------

    private WindowsUpdateScanState LoadState()
    {
        try
        {
            if (File.Exists(_statePath))
                return JsonSerializer.Deserialize<WindowsUpdateScanState>(File.ReadAllText(_statePath), JsonOptions) ?? new();
        }
        catch (Exception ex)
        {
            _logger?.LogWarning("Windows Update scan state unreadable, scanning again: {Message}", ex.Message);
        }
        return new WindowsUpdateScanState();
    }

    private void SaveState(WindowsUpdateScanState state)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_statePath)!);
            var tmp = _statePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(state, JsonOptions));
            File.Move(tmp, _statePath, overwrite: true);
        }
        catch (Exception ex)
        {
            _logger?.LogWarning("Could not save the Windows Update scan state: {Message}", ex.Message);
        }
    }
}
