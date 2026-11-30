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
