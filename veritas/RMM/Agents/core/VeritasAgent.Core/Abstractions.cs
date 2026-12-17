using VeritasAgent.Models;

namespace VeritasAgent;

/// <summary>Where the agent keeps its state on this OS.</summary>
public interface IAgentPaths
{
    /// <summary>Root state folder (config, pending update, downloads).</summary>
    string DataDirectory { get; }

    string LogDirectory { get; }
}

/// <summary>Persisted agent configuration (DPAPI on Windows, root-only file on Unix).</summary>
public interface IAgentConfigStore
{
    AgentConfig Load();

    void Save(AgentConfig config);
}

/// <summary>Stable machine identity + hostname as reported to the server.</summary>
public interface IMachineIdentity
{
    string GetMachineId();

    string GetHostname();
}

/// <summary>
/// Collects the inventory. <paramref name="mode"/> is "light" (every heartbeat, must stay fast)
/// or "full" (on demand: software, services, pending updates…).
/// </summary>
public interface IInventoryCollector
{
    Dictionary<string, object?> Collect(IReadOnlyDictionary<string, bool> collectors, string mode);
}

/// <summary>Applies a downloaded, checksum-verified agent package.</summary>
public interface IPackageInstaller
{
    /// <summary>Package format served by the server for this platform (msi, tar.gz).</summary>
    string PackageFormat { get; }

    /// <summary>
    /// Starts installing <paramref name="packagePath"/>. The installer usually stops or restarts
    /// this process. Returns a failure message when the install could not even start, or when
    /// it finished while this process is still alive and did not succeed; null otherwise.
    /// </summary>
    Task<string?> InstallAsync(string packagePath, string targetVersion, CancellationToken ct);

    /// <summary>Last lines of the installer log, attached to a failure report.</summary>
    string? ReadInstallerLogTail() => null;
}

/// <summary>OS-level notable events (Windows Event Log). Optional: defaults to no-op.</summary>
public interface IAgentEventSink
{
    void Write(string message, AgentEventLevel level = AgentEventLevel.Information);
}

public enum AgentEventLevel
{
    Information,
    Warning,
    Error
}

/// <summary>Platform signals that should trigger an immediate heartbeat (resume from sleep…).</summary>
public interface IWakeSignalSource
{
    event Action<string>? Wake;

    void Start();

    void Stop();
}

/// <summary>
/// OS update scan on its own schedule: a Windows Update search can take minutes, so it never runs
/// inside a heartbeat; the heartbeat sends the last result. Optional: platforms without it report
/// updates from their inventory collector.
/// </summary>
public interface IOsUpdateScanner
{
    /// <summary>Raised when a scan attempt ended (success or failure): the worker heartbeats now.</summary>
    event Action? ScanCompleted;

    /// <summary>Identifier of the last result; changes with every scan attempt.</summary>
    string? CurrentScanId { get; }

    /// <summary>
    /// Starts a background scan when the last attempt is older than <paramref name="interval"/>,
    /// predates the last boot or was invalidated. Never blocks.
    /// </summary>
    void ScanInBackgroundIfDue(TimeSpan interval);

    /// <summary>Makes sure the result is at most <paramref name="maxAge"/> old, waiting up to <paramref name="timeout"/>.</summary>
    void EnsureFresh(TimeSpan maxAge, TimeSpan timeout);

    /// <summary>The next heartbeat scans again whatever the interval (updates were just installed).</summary>
    void Invalidate();

    /// <summary>
    /// Fields merged into inventory["updates"]: summary (counts, dates, scan error, OS update
    /// settings) and, with <paramref name="includeDetails"/>, the update lists and the history.
    /// </summary>
    Dictionary<string, object?> GetReport(bool includeDetails);
}

/// <summary>Explicit folders (local diagnostics, tests).</summary>
public sealed class FixedAgentPaths(string dataDirectory, string logDirectory) : IAgentPaths
{
    public string DataDirectory { get; } = dataDirectory;
    public string LogDirectory { get; } = logDirectory;
}

internal sealed class NullEventSink : IAgentEventSink
{
    public void Write(string message, AgentEventLevel level = AgentEventLevel.Information) { }
}
