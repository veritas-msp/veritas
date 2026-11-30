using System.Diagnostics;
using System.Text;
using Microsoft.Win32;

namespace VeritasAgent.Services;

internal sealed class WindowsMachineIdentity : IMachineIdentity
{
    private readonly Lazy<string> _machineId = new(MachineIdProvider.GetMachineId);

    public string GetMachineId() => _machineId.Value;

    public string GetHostname() => Environment.MachineName;
}

internal sealed class WindowsEventSink : IAgentEventSink
{
    public void Write(string message, AgentEventLevel level = AgentEventLevel.Information)
    {
        try
        {
            if (!EventLog.SourceExists(AgentConstants.ServiceName))
                EventLog.CreateEventSource(AgentConstants.ServiceName, "Application");
            var type = level switch
            {
                AgentEventLevel.Error => EventLogEntryType.Error,
                AgentEventLevel.Warning => EventLogEntryType.Warning,
                _ => EventLogEntryType.Information
            };
            EventLog.WriteEntry(AgentConstants.ServiceName, message, type);
        }
        catch
        {
            // Event log may need elevation the first time; the file log still has everything.
        }
    }
}

/// <summary>Heartbeat right after resume from sleep / hibernate.</summary>
internal sealed class PowerWakeSource : IWakeSignalSource
{
    public event Action<string>? Wake;

    public void Start() => SystemEvents.PowerModeChanged += OnPowerModeChanged;

    public void Stop() => SystemEvents.PowerModeChanged -= OnPowerModeChanged;

    private void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) Wake?.Invoke("power resume");
    }
}

/// <summary>
/// Silent MSI major upgrade. The MSI stops this service, replaces the files and restarts it;
/// if msiexec ends while we are still alive, its exit code tells us what went wrong.
/// </summary>
internal sealed class MsiPackageInstaller : IPackageInstaller
{
    private static readonly TimeSpan InstallerWaitLimit = TimeSpan.FromMinutes(15);
    private readonly ILogger<MsiPackageInstaller> _logger;

    public MsiPackageInstaller(ILogger<MsiPackageInstaller> logger)
    {
        _logger = logger;
    }

    public string PackageFormat => "msi";

    private static string LogPath => Path.Combine(AgentConstants.LogDir, "update.log");

    public async Task<string?> InstallAsync(string packagePath, string targetVersion, CancellationToken ct)
    {
        try { if (File.Exists(LogPath)) File.Delete(LogPath); } catch { /* ignore */ }

        var psi = new ProcessStartInfo
        {
            FileName = Path.Combine(Environment.SystemDirectory, "msiexec.exe"),
            Arguments = $"/i \"{packagePath}\" /qn /norestart REBOOT=ReallySuppress /L*v \"{LogPath}\"",
            UseShellExecute = false,
            CreateNoWindow = true
        };

        Process? proc;
        try
        {
            proc = Process.Start(psi);
        }
        catch (Exception ex)
        {
            return $"msiexec could not start: {ex.Message}";
        }
        if (proc is null) return "msiexec could not start";

        _logger.LogInformation("Silent MSI upgrade to {Version} started (pid {Pid})", targetVersion, proc.Id);
        using (proc)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(InstallerWaitLimit);
            try
            {
                // Normally the MSI stops this service before msiexec exits — we never get past this line.
                await proc.WaitForExitAsync(timeout.Token);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return "msiexec still running after 15 minutes";
            }

            return proc.ExitCode switch
            {
                0 or 3010 or 1641 => null, // success (3010/1641 = reboot required/initiated)
                1618 => "Another installation is already in progress on this machine (1618) — will retry later",
                1603 => $"MSI fatal error (1603). {ReadInstallerLogTail()}",
                1638 => "Another version of the product is already installed (1638)",
                1925 or 1601 => $"Windows Installer service unavailable ({proc.ExitCode})",
                var code => $"msiexec exited with code {code}. {ReadInstallerLogTail()}"
            };
        }
    }

    public string? ReadInstallerLogTail()
    {
        try
        {
            if (!File.Exists(LogPath)) return null;
            // MSI logs are UTF-16 when produced by msiexec /L*v.
            var text = File.ReadAllText(LogPath, Encoding.Unicode);
            var lines = text.Split('\n');
            var interesting = lines
                .Where(l => l.Contains("Error ", StringComparison.Ordinal)
                            || l.Contains("Return value 3", StringComparison.Ordinal)
                            || l.Contains("Installation failed", StringComparison.OrdinalIgnoreCase))
                .Select(l => l.Trim())
                .TakeLast(4)
                .ToList();
            return interesting.Count == 0 ? null : string.Join(" | ", interesting);
        }
        catch
        {
            return null;
        }
    }
}
