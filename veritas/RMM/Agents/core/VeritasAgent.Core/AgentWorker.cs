using System.Net.NetworkInformation;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using VeritasAgent.Models;
using VeritasAgent.Services;

namespace VeritasAgent;

/// <summary>
/// Agent main loop, identical on every OS:
///  1. light heartbeat every N minutes (status, metrics, light inventory);
///  2. between heartbeats, poll /rmm/agent/commands every ~20 s (full sync, update, heartbeat now);
///  3. full inventory only when the server asks for it, and only once the server lets us
///     (it staggers fleet-wide syncs and answers 503 + Retry-After when saturated).
/// </summary>
public sealed class AgentWorker : BackgroundService
{
    private const int FailRetryBaseSeconds = 5;
    private const int FailRetryMaxSeconds = 120;
    private const int ResumeSettleSeconds = 3;

    private readonly ILogger<AgentWorker> _logger;
    private readonly IAgentConfigStore _store;
    private readonly AgentApiClient _api;
    private readonly IInventoryCollector _inventory;
    private readonly AgentUpdater _updater;
    private readonly IMachineIdentity _identity;
    private readonly IAgentEventSink _events;
    private readonly IWakeSignalSource? _wake;
    private readonly JobRunner _jobs;
    private readonly IOsUpdateScanner? _updateScanner;
    private readonly object _waitGate = new();
    private CancellationTokenSource? _waitCts;
    private int _failStreak;
    private int _resumePending;
    private DateTime _busyUntilUtc = DateTime.MinValue;

    public AgentWorker(
        ILogger<AgentWorker> logger,
        IAgentConfigStore store,
        AgentApiClient api,
        IInventoryCollector inventory,
        AgentUpdater updater,
        IMachineIdentity identity,
        IEnumerable<IAgentEventSink> events,
        IEnumerable<IWakeSignalSource> wakeSources,
        JobRunner jobs,
        IEnumerable<IOsUpdateScanner> updateScanners)
    {
        _logger = logger;
        _store = store;
        _api = api;
        _inventory = inventory;
        _updater = updater;
        _identity = identity;
        _events = events.FirstOrDefault() ?? new NullEventSink();
        _wake = wakeSources.FirstOrDefault();
        _jobs = jobs;
        _updateScanner = updateScanners.FirstOrDefault();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Leave StartAsync immediately: inventory collection is synchronous (WMI, /proc…).
        await Task.Yield();

        _logger.LogInformation("Veritas Agent {Version} starting ({Platform}/{Arch})", AgentInfo.Version, AgentInfo.Platform, AgentInfo.Arch);
        _events.Write($"Veritas Agent {AgentInfo.Version} starting");

        try
        {
            _updater.ReconcilePendingUpdate();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not reconcile previous update");
        }

        NetworkChange.NetworkAvailabilityChanged += OnNetworkAvailabilityChanged;
        if (_wake is not null)
        {
            _wake.Wake += OnWake;
            try { _wake.Start(); } catch (Exception ex) { _logger.LogWarning(ex, "Wake signal source unavailable"); }
        }
        if (_updateScanner is not null)
            _updateScanner.ScanCompleted += OnUpdateScanCompleted;

        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                if (Interlocked.Exchange(ref _resumePending, 0) == 1)
                {
                    try { await Task.Delay(TimeSpan.FromSeconds(ResumeSettleSeconds), stoppingToken); }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
                }

                TimeSpan delay;
                AgentConfig? config = null;
                try
                {
                    config = _store.Load();
                    var shortRetry = await RunCycleAsync(config, stoppingToken);
                    config = _store.Load();
                    _failStreak = 0;
                    delay = shortRetry
                        ? TimeSpan.FromSeconds(30)
                        : TimeSpan.FromMinutes(Interval(config)) + TimeSpan.FromMilliseconds(Random.Shared.Next(0, 30_000));
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (ServerBusyException busy)
                {
                    _logger.LogInformation("Server busy — next heartbeat in {Seconds}s", (int)busy.RetryAfter.TotalSeconds);
                    delay = busy.RetryAfter + TimeSpan.FromMilliseconds(Random.Shared.Next(0, 10_000));
                }
                catch (NotConfiguredException ex)
                {
                    _logger.LogWarning("{Message}", ex.Message);
                    delay = TimeSpan.FromMinutes(1);
                }
                catch (Exception ex)
                {
                    _failStreak = Math.Min(_failStreak + 1, 30);
                    _logger.LogError(ex, "Heartbeat cycle failed (streak {Streak})", _failStreak);
                    if (_failStreak == 1 || _failStreak % 10 == 0)
                        _events.Write($"Heartbeat failed: {ex.Message}", AgentEventLevel.Warning);
                    // Network not ready at boot, server restarting…: retry in seconds, not after the full interval.
                    delay = TimeSpan.FromSeconds(Math.Min(FailRetryMaxSeconds, FailRetryBaseSeconds * Math.Pow(2, Math.Min(_failStreak - 1, 5))));
                }

                config ??= SafeLoad();
                using var waitCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                lock (_waitGate) _waitCts = waitCts;
                try
                {
                    await WaitForNextCycleAsync(config, delay, waitCts.Token);
                }
                catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
                {
                    _logger.LogInformation("Wait interrupted — heartbeat now");
                }
                finally
                {
                    lock (_waitGate)
                    {
                        if (ReferenceEquals(_waitCts, waitCts)) _waitCts = null;
                    }
                }
            }
        }
        finally
        {
            NetworkChange.NetworkAvailabilityChanged -= OnNetworkAvailabilityChanged;
            if (_wake is not null)
            {
                _wake.Wake -= OnWake;
                try { _wake.Stop(); } catch { /* ignore */ }
            }
            if (_updateScanner is not null)
                _updateScanner.ScanCompleted -= OnUpdateScanCompleted;
        }

        _logger.LogInformation("Veritas Agent stopping");
        _events.Write("Veritas Agent stopping");
    }

    private AgentConfig? SafeLoad()
    {
        try { return _store.Load(); } catch { return null; }
    }

    private static int Interval(AgentConfig config) =>
        Math.Clamp(config.HeartbeatIntervalMinutes <= 0 ? 5 : config.HeartbeatIntervalMinutes, 1, 1440);

    private int PollSeconds(AgentConfig? config)
    {
        // Someone is acting on this machine from the console: answer within seconds.
        if (_jobs.Running > 0 || DateTime.UtcNow - _jobs.LastJobAtUtc < TimeSpan.FromMinutes(3))
            return 4;
        return Math.Clamp(config?.CommandPollSeconds is > 0 ? config.CommandPollSeconds : 20, 10, 600);
    }

    private void OnWake(string reason)
    {
        Interlocked.Exchange(ref _resumePending, 1);
        RequestImmediateCycle(reason);
    }

    private void OnUpdateScanCompleted() => RequestImmediateCycle("OS update scan finished");

    private static bool UpdatesCollected(AgentConfig config) =>
        !config.Collectors.TryGetValue("updates", out var enabled) || enabled;

    private static TimeSpan UpdatesScanInterval(AgentConfig config) =>
        TimeSpan.FromHours(Math.Clamp(config.UpdatesScanIntervalHours <= 0 ? 12 : config.UpdatesScanIntervalHours, 1, 168));

    /// <summary>
    /// Merges the last OS update scan into inventory["updates"]. The lists and the history go only
    /// with a full sync or when the server does not have this scan yet.
    /// </summary>
    /// <returns>The scan id whose details were attached (to remember once the server stored them).</returns>
    private string? AttachUpdateScan(Dictionary<string, object?> inventory, AgentConfig config, bool full)
    {
        if (_updateScanner is null) return null;
        if (!inventory.TryGetValue("updates", out var raw) || raw is not Dictionary<string, object?> updates) return null;
        try
        {
            var scanId = _updateScanner.CurrentScanId;
            var details = full || (scanId is not null && !string.Equals(scanId, config.UpdatesScanIdSent, StringComparison.Ordinal));
            foreach (var (key, value) in _updateScanner.GetReport(details))
                updates[key] = value;
            return details ? scanId : null;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not attach the OS update scan");
            return null;
        }
    }

    private void OnNetworkAvailabilityChanged(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (e.IsAvailable) RequestImmediateCycle("network available");
    }

    private void RequestImmediateCycle(string reason)
    {
        _logger.LogInformation("Immediate cycle requested: {Reason}", reason);
        lock (_waitGate)
        {
            try { _waitCts?.Cancel(); } catch { /* ignore */ }
        }
    }

    /// <summary>
    /// Sleep until the next heartbeat while polling the command queue, so console actions
    /// (sync, update, heartbeat now) run within ~20 s instead of waiting for the interval.
    /// </summary>
    private async Task WaitForNextCycleAsync(AgentConfig? config, TimeSpan totalDelay, CancellationToken ct)
    {
        var waitStartedAt = DateTime.UtcNow;
        var deadline = waitStartedAt + totalDelay;
        while (!ct.IsCancellationRequested)
        {
            var remaining = deadline - DateTime.UtcNow;
            if (remaining <= TimeSpan.Zero) return;

            var slice = TimeSpan.FromSeconds(Math.Min(PollSeconds(config), Math.Max(1, remaining.TotalSeconds)));
            if (_busyUntilUtc > DateTime.UtcNow)
            {
                var busyLeft = _busyUntilUtc - DateTime.UtcNow;
                if (busyLeft > slice) slice = busyLeft < remaining ? busyLeft : remaining;
            }
            await Task.Delay(slice, ct);

            config = SafeLoad();
            if (config is null || string.IsNullOrWhiteSpace(config.ApiUrl) || string.IsNullOrWhiteSpace(config.AgentSecret))
                continue;
            if (_busyUntilUtc > DateTime.UtcNow)
                continue;

            AgentCommandsResponse commands;
            try
            {
                commands = await _api.FetchCommandsAsync(config.ApiUrl, config.AgentSecret!, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (AgentAuthException ex)
            {
                _logger.LogWarning("Command poll rejected ({Message}) — heartbeat will re-enroll", ex.Message);
                return;
            }
            catch (ServerBusyException busy)
            {
                _busyUntilUtc = DateTime.UtcNow + busy.RetryAfter;
                continue;
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Command poll failed");
                continue;
            }

            if (commands.Jobs is { Count: > 0 } jobs)
            {
                _logger.LogInformation("{Count} remote action(s) received", jobs.Count);
                _jobs.Enqueue(jobs, ct);
            }

            var changed = false;
            if (commands.HeartbeatIntervalMinutes is int minutes and > 0)
            {
                var clamped = Math.Clamp(minutes, 1, 1440);
                if (clamped != config.HeartbeatIntervalMinutes)
                {
                    _logger.LogInformation("Heartbeat interval {Old} → {New} min", config.HeartbeatIntervalMinutes, clamped);
                    config.HeartbeatIntervalMinutes = clamped;
                    changed = true;
                    var revised = waitStartedAt + TimeSpan.FromMinutes(clamped);
                    if (revised < deadline) deadline = revised;
                }
            }
            if (commands.CommandPollSeconds is int poll and > 0 && poll != config.CommandPollSeconds)
            {
                config.CommandPollSeconds = poll;
                changed = true;
            }
            if (!string.IsNullOrWhiteSpace(commands.LatestAgentVersion) && commands.LatestAgentVersion != config.LatestServerVersion)
            {
                config.LatestServerVersion = commands.LatestAgentVersion;
                config.LatestPackageSha256 = commands.LatestPackageSha256;
                changed = true;
            }
            if (changed) _store.Save(config);

            if (commands.ForceUpdateRequested)
            {
                _logger.LogInformation("Update requested from the console");
                _events.Write("Agent update requested from the console");
                await _updater.TryUpdateAsync(config, commands.LatestAgentVersion ?? config.LatestServerVersion,
                    commands.LatestPackageSha256, ct, force: true, requestStamp: commands.UpdateRequestedAt);
                return; // still alive: heartbeat now to report the outcome
            }

            if (commands.FullSyncRequested)
            {
                _logger.LogInformation("Full sync requested from the console");
                try
                {
                    await RunFullSyncAsync(config, commands.SyncRequestedAt, ct);
                }
                catch (ServerBusyException busy)
                {
                    _busyUntilUtc = DateTime.UtcNow + busy.RetryAfter;
                    _logger.LogInformation("Server busy — full sync postponed {Seconds}s", (int)busy.RetryAfter.TotalSeconds);
                    continue;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    _logger.LogWarning(ex, "Full sync failed");
                    _events.Write($"Full sync failed: {ex.Message}", AgentEventLevel.Warning);
                }
                return;
            }

            if (commands.ImmediateHeartbeatRequested)
            {
                _logger.LogInformation("Heartbeat requested from the console");
                return;
            }
        }

        ct.ThrowIfCancellationRequested();
    }

    /// <returns>true when the next cycle should come soon (an update is still in flight).</returns>
    private async Task<bool> RunCycleAsync(AgentConfig config, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(config.ApiUrl))
            throw new NotConfiguredException("Agent is not configured (missing server URL). Reinstall with the server URL and an enrollment token.");

        if (string.IsNullOrWhiteSpace(config.AgentSecret))
            config = await EnrollAsync(config, ct);

        try
        {
            return await HeartbeatCycleAsync(config, ct);
        }
        catch (AgentAuthException ex)
        {
            _logger.LogWarning("Authentication refused ({Message}) — re-enrolling", ex.Message);
            config.AgentSecret = null;
            _store.Save(config);
            if (string.IsNullOrWhiteSpace(config.EnrollmentToken))
                throw new NotConfiguredException("Agent revoked and no enrollment token left. Reinstall with a new enrollment token.");
            config = await EnrollAsync(config, ct);
            return await HeartbeatCycleAsync(config, ct);
        }
    }

    private async Task<AgentConfig> EnrollAsync(AgentConfig config, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(config.EnrollmentToken))
            throw new NotConfiguredException("Enrollment token missing. Reinstall the agent with an enrollment token.");

        _logger.LogInformation("Enrolling with {ApiUrl}", config.ApiUrl);
        EnrollResponse response;
        try
        {
            response = await _api.EnrollAsync(config.ApiUrl, new EnrollRequest
            {
                EnrollmentToken = config.EnrollmentToken!,
                MachineId = _identity.GetMachineId(),
                Hostname = _identity.GetHostname(),
                EquipmentFamily = config.EquipmentFamily
            }, ct);
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("HTTP 4", StringComparison.Ordinal))
        {
            // Bad / expired / exhausted token: nothing will change until someone reconfigures.
            throw new NotConfiguredException($"Enrollment refused: {ex.Message}");
        }

        config.AgentSecret = response.AgentSecret;
        config.AgentId = response.AgentId;
        config.ClientId = response.ClientId;
        ApplyRemoteConfig(config, response.Config);
        _store.Save(config);
        _logger.LogInformation("Enrolled for client {ClientId}", config.ClientId);
        _events.Write($"Enrolled (client {config.ClientId})");
        return config;
    }

    private async Task<bool> HeartbeatCycleAsync(AgentConfig config, CancellationToken ct)
    {
        if (_updateScanner is not null && UpdatesCollected(config))
        {
            try { _updateScanner.ScanInBackgroundIfDue(UpdatesScanInterval(config)); }
            catch (Exception ex) { _logger.LogWarning(ex, "Could not start the OS update scan"); }
        }
        var light = _inventory.Collect(config.Collectors, "light");
        var sentScanId = AttachUpdateScan(light, config, full: false);
        var report = config.PendingUpdateReport;
        var response = await _api.HeartbeatAsync(config.ApiUrl, config.AgentSecret!, new HeartbeatRequest
        {
            Hostname = light.TryGetValue("hostname", out var h) && h is string hs ? hs : _identity.GetHostname(),
            Inventory = light,
            UpdateStatus = report
        }, ct);

        config = _store.Load();
        ApplyRemoteConfig(config, response.Config);
        if (report is not null && response.UpdateStatusAck)
            config.PendingUpdateReport = null;
        if (sentScanId is not null)
            config.UpdatesScanIdSent = sentScanId;
        _store.Save(config);

        var remote = response.Config;
        if (remote?.FullSyncRequested == true)
        {
            _logger.LogInformation("Full sync requested by server");
            try
            {
                await RunFullSyncAsync(config, remote.SyncRequestedAt, ct);
            }
            catch (ServerBusyException busy)
            {
                _busyUntilUtc = DateTime.UtcNow + busy.RetryAfter;
                _logger.LogInformation("Server busy — full sync postponed {Seconds}s", (int)busy.RetryAfter.TotalSeconds);
            }
        }

        var latest = remote?.LatestAgentVersion ?? remote?.AgentVersion;
        var force = remote?.ForceUpdateRequested == true;
        await _updater.TryUpdateAsync(config, latest, remote?.LatestPackageSha256, ct, force, remote?.UpdateRequestedAt);
        // Still alive after a forced update: the installer is running or failed — come back soon to report.
        return force;
    }

    private async Task RunFullSyncAsync(AgentConfig config, string? syncRequestedAt, CancellationToken ct)
    {
        var started = DateTime.UtcNow;
        if (_updateScanner is not null && UpdatesCollected(config))
        {
            // A full sync must show the current state: reuse a scan of the last 15 min, else wait up to 4 min.
            await Task.Run(() => _updateScanner.EnsureFresh(TimeSpan.FromMinutes(15), TimeSpan.FromMinutes(4)), ct);
        }
        var full = await Task.Run(() => _inventory.Collect(config.Collectors, "full"), ct);
        var sentScanId = AttachUpdateScan(full, config, full: true);
        var response = await _api.HeartbeatAsync(config.ApiUrl, config.AgentSecret!, new HeartbeatRequest
        {
            Hostname = full.TryGetValue("hostname", out var h) && h is string hs ? hs : _identity.GetHostname(),
            Inventory = full,
            SyncRequestedAt = syncRequestedAt,
            UpdateStatus = config.PendingUpdateReport
        }, ct);
        var fresh = _store.Load();
        ApplyRemoteConfig(fresh, response.Config);
        if (fresh.PendingUpdateReport is not null && response.UpdateStatusAck)
            fresh.PendingUpdateReport = null;
        if (sentScanId is not null)
            fresh.UpdatesScanIdSent = sentScanId;
        _store.Save(fresh);
        _logger.LogInformation("Full sync sent in {Seconds:0.0}s", (DateTime.UtcNow - started).TotalSeconds);
    }

    private static void ApplyRemoteConfig(AgentConfig config, AgentRemoteConfig? remote)
    {
        if (remote is null) return;
        if (remote.Collectors is not null)
            config.Collectors = new Dictionary<string, bool>(remote.Collectors, StringComparer.OrdinalIgnoreCase);
        if (remote.HeartbeatIntervalMinutes is int minutes and > 0)
            config.HeartbeatIntervalMinutes = Math.Clamp(minutes, 1, 1440);
        if (remote.CommandPollSeconds is int poll and > 0)
            config.CommandPollSeconds = poll;
        if (remote.AutoUpdateEnabled is bool autoUpdate)
            config.AutoUpdateEnabled = autoUpdate;
        if (remote.UpdatesScanIntervalHours is int scanHours and > 0)
            config.UpdatesScanIntervalHours = Math.Clamp(scanHours, 1, 168);
        var latest = !string.IsNullOrWhiteSpace(remote.LatestAgentVersion) ? remote.LatestAgentVersion : remote.AgentVersion;
        if (!string.IsNullOrWhiteSpace(latest))
        {
            config.LatestServerVersion = latest;
            config.LatestPackageSha256 = remote.LatestPackageSha256;
        }
    }
}

/// <summary>Configuration problem that only a reinstall / reconfigure can fix: retry slowly.</summary>
public sealed class NotConfiguredException : Exception
{
    public NotConfiguredException(string message) : base(message) { }
}
