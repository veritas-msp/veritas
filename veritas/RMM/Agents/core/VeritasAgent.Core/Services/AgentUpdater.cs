using System.Text.Json;
using Microsoft.Extensions.Logging;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>
/// Remote self-update shared by every platform:
/// download → SHA-256 check → hand over to the platform installer → report the outcome.
/// Failures back off (30 min, 1 h, 2 h … 24 h) so a broken package never loops,
/// unless an admin pushes a new update request from the console.
/// </summary>
public sealed class AgentUpdater
{
    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true };

    private readonly AgentApiClient _api;
    private readonly IPackageInstaller _installer;
    private readonly IAgentConfigStore _store;
    private readonly IAgentPaths _paths;
    private readonly ILogger<AgentUpdater> _logger;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public AgentUpdater(
        AgentApiClient api,
        IPackageInstaller installer,
        IAgentConfigStore store,
        IAgentPaths paths,
        ILogger<AgentUpdater> logger)
    {
        _api = api;
        _installer = installer;
        _store = store;
        _paths = paths;
        _logger = logger;
    }

    private string PendingStatePath => Path.Combine(_paths.DataDirectory, "pending-update.json");

    /// <summary>
    /// Called once at startup: if an update was handed to the installer by a previous process,
    /// record whether we now run the target version.
    /// </summary>
    public void ReconcilePendingUpdate()
    {
        PendingUpdateState? pending = null;
        try
        {
            if (File.Exists(PendingStatePath))
                pending = JsonSerializer.Deserialize<PendingUpdateState>(File.ReadAllText(PendingStatePath));
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Unreadable pending update state — ignoring");
        }
        if (pending is null) return;

        var config = _store.Load();
        var succeeded = !VersionUtil.IsNewer(pending.TargetVersion, AgentInfo.Version);
        if (succeeded)
        {
            _logger.LogInformation("Update {From} → {To} succeeded", pending.FromVersion, AgentInfo.Version);
            config.PendingUpdateReport = new UpdateStatusReport
            {
                State = "succeeded",
                FromVersion = pending.FromVersion,
                TargetVersion = AgentInfo.Version
            };
            config.LastUpdateAttempt = null;
        }
        else
        {
            var log = _installer.ReadInstallerLogTail();
            var error = string.IsNullOrWhiteSpace(log)
                ? "Installer finished but the agent still runs the previous version"
                : $"Installer finished but the agent still runs the previous version. {log}";
            _logger.LogWarning("Update to {Target} failed: still on {Current}", pending.TargetVersion, AgentInfo.Version);
            RecordFailure(config, pending.TargetVersion, pending.RequestStamp, error);
        }
        _store.Save(config);
        TryDelete(PendingStatePath);
        CleanupDownloads();
    }

    /// <param name="requestStamp">updateRequestedAt from the server when an admin forced the update.</param>
    public async Task TryUpdateAsync(AgentConfig config, string? latestVersion, string? expectedSha256,
        CancellationToken ct, bool force = false, string? requestStamp = null)
    {
        if (string.IsNullOrWhiteSpace(config.AgentSecret) || string.IsNullOrWhiteSpace(latestVersion))
            return;
        if (!force && !config.AutoUpdateEnabled)
            return;
        if (!VersionUtil.IsNewer(latestVersion, AgentInfo.Version))
            return;

        // Back off after failures, unless this is a new console request.
        var last = config.LastUpdateAttempt;
        if (last is not null && last.Failures > 0 && VersionUtil.IsSame(last.TargetVersion, latestVersion))
        {
            var isNewRequest = force && !string.IsNullOrEmpty(requestStamp) && requestStamp != last.RequestStamp;
            var wait = TimeSpan.FromMinutes(Math.Min(24 * 60, 30 * Math.Pow(2, Math.Max(0, last.Failures - 1))));
            if (!isNewRequest && DateTime.UtcNow - last.AttemptedAtUtc < wait)
            {
                _logger.LogDebug("Update {Version} failed {Count}× — next attempt after {Wait}", latestVersion, last.Failures, wait);
                return;
            }
        }

        if (!await _gate.WaitAsync(0, ct))
            return; // an update is already in flight

        var packagePath = Path.Combine(DownloadDirectory(), $"VeritasAgent-{latestVersion}.{_installer.PackageFormat}");
        try
        {
            _logger.LogInformation("{Kind} update {Current} → {Latest}", force ? "Forced" : "Automatic", AgentInfo.Version, latestVersion);
            config.LastUpdateAttempt = new UpdateAttempt
            {
                TargetVersion = latestVersion,
                AttemptedAtUtc = DateTime.UtcNow,
                Failures = last is not null && VersionUtil.IsSame(last.TargetVersion, latestVersion) ? last.Failures : 0,
                RequestStamp = requestStamp
            };
            _store.Save(config);

            // Live stages for the console; the final outcome still comes with the next heartbeat.
            Task Report(string stage, int? percent = null) =>
                _api.ReportUpdateProgressAsync(config.ApiUrl, config.AgentSecret!, stage, percent, latestVersion, null, ct);

            await Report("downloading", 0);
            var lastReported = 0;
            var pendingReport = Task.CompletedTask;
            var downloadProgress = new InlineProgress(percent =>
            {
                // Every 20 % is enough to show movement without flooding the server.
                if (percent < 100 && percent < lastReported + 20) return;
                lastReported = percent;
                // Chained so the stages reach the server in order, without slowing the download.
                var previous = pendingReport;
                var stage = percent >= 100 ? "verifying" : "downloading";
                pendingReport = previous.ContinueWith(_ => Report(stage, percent), TaskScheduler.Default).Unwrap();
            });
            await _api.DownloadPackageAsync(config.ApiUrl, config.AgentSecret!, _installer.PackageFormat,
                expectedSha256 ?? config.LatestPackageSha256, packagePath, ct, downloadProgress);
            await pendingReport;

            var state = new PendingUpdateState
            {
                FromVersion = AgentInfo.Version,
                TargetVersion = latestVersion,
                StartedAtUtc = DateTime.UtcNow,
                RequestStamp = requestStamp
            };
            File.WriteAllText(PendingStatePath, JsonSerializer.Serialize(state, JsonOptions));

            await Report("installing");
            var error = await _installer.InstallAsync(packagePath, latestVersion, ct);
            if (error is null)
            {
                // Handed over to the installer: the service is about to stop and start again.
                await Report("restarting");
            }
            else
            {
                TryDelete(PendingStatePath);
                var fresh = _store.Load();
                RecordFailure(fresh, latestVersion, requestStamp, error);
                _store.Save(fresh);
                CopyAttempt(fresh, config);
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Self-update to {Version} failed", latestVersion);
            TryDelete(PendingStatePath);
            TryDelete(packagePath);
            var fresh = _store.Load();
            RecordFailure(fresh, latestVersion, requestStamp, ex.Message);
            _store.Save(fresh);
            CopyAttempt(fresh, config);
        }
        finally
        {
            _gate.Release();
        }
    }

    private void RecordFailure(AgentConfig config, string targetVersion, string? requestStamp, string error)
    {
        var previous = config.LastUpdateAttempt;
        var failures = previous is not null && VersionUtil.IsSame(previous.TargetVersion, targetVersion) ? previous.Failures + 1 : 1;
        config.LastUpdateAttempt = new UpdateAttempt
        {
            TargetVersion = targetVersion,
            AttemptedAtUtc = DateTime.UtcNow,
            Failures = failures,
            RequestStamp = requestStamp ?? previous?.RequestStamp
        };
        config.PendingUpdateReport = new UpdateStatusReport
        {
            State = "failed",
            FromVersion = AgentInfo.Version,
            TargetVersion = targetVersion,
            Error = Truncate(error, 1500)
        };
        _logger.LogWarning("Update to {Version} failed ({Failures}×): {Error}", targetVersion, failures, error);
    }

    private static void CopyAttempt(AgentConfig from, AgentConfig to)
    {
        to.LastUpdateAttempt = from.LastUpdateAttempt;
        to.PendingUpdateReport = from.PendingUpdateReport;
    }

    private string DownloadDirectory()
    {
        var dir = Path.Combine(_paths.DataDirectory, "updates");
        Directory.CreateDirectory(dir);
        return dir;
    }

    private void CleanupDownloads()
    {
        try
        {
            var dir = Path.Combine(_paths.DataDirectory, "updates");
            if (!Directory.Exists(dir)) return;
            foreach (var file in Directory.EnumerateFiles(dir))
                TryDelete(file);
        }
        catch
        {
            // best-effort
        }
    }

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max] + "…";

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { /* ignore */ }
    }
}

/// <summary>IProgress that runs the callback on the reporting thread (Progress&lt;T&gt; posts it asynchronously).</summary>
internal sealed class InlineProgress(Action<int> onReport) : IProgress<int>
{
    public void Report(int value) => onReport(value);
}

public static class VersionUtil
{
    public static bool IsNewer(string candidate, string current)
    {
        if (!Version.TryParse(Normalize(candidate), out var next)) return false;
        if (!Version.TryParse(Normalize(current), out var cur)) return true;
        return next > cur;
    }

    public static bool IsSame(string? candidate, string? current)
    {
        if (candidate is null || current is null) return false;
        if (!Version.TryParse(Normalize(candidate), out var next)) return false;
        if (!Version.TryParse(Normalize(current), out var cur)) return false;
        return next == cur;
    }

    private static string Normalize(string version)
    {
        var clean = version.Trim().TrimStart('v', 'V');
        var plus = clean.IndexOfAny(['+', '-']);
        if (plus > 0) clean = clean[..plus];
        var parts = clean.Split('.', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        while (parts.Length < 3) parts = parts.Append("0").ToArray();
        return string.Join('.', parts.Take(4));
    }
}
