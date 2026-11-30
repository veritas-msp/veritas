using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using VeritasAgent.Models;

namespace VeritasAgent.Platform;

/// <summary>
/// File layout. Linux: /opt/veritas-agent (binaries), /etc/veritas-agent (config),
/// /var/lib/veritas-agent (state), /var/log/veritas-agent (logs).
/// macOS: /Library/Veritas/Agent (binaries), /Library/Application Support/Veritas/Agent (config + state),
/// /Library/Logs/Veritas (logs). VERITAS_AGENT_HOME relocates everything (tests, containers).
/// </summary>
internal sealed class UnixPaths : IAgentPaths
{
    public static readonly UnixPaths Current = new();

    private readonly string? _home = Environment.GetEnvironmentVariable("VERITAS_AGENT_HOME") is { Length: > 0 } h ? h : null;

    public string InstallRoot => _home is not null ? Path.Combine(_home, "install")
        : OperatingSystem.IsMacOS() ? "/Library/Veritas/Agent" : "/opt/veritas-agent";

    public string ConfigDirectory => _home is not null ? Path.Combine(_home, "etc")
        : OperatingSystem.IsMacOS() ? "/Library/Application Support/Veritas/Agent" : "/etc/veritas-agent";

    public string DataDirectory => _home is not null ? Path.Combine(_home, "data")
        : OperatingSystem.IsMacOS() ? "/Library/Application Support/Veritas/Agent" : "/var/lib/veritas-agent";

    public string LogDirectory => _home is not null ? Path.Combine(_home, "log")
        : OperatingSystem.IsMacOS() ? "/Library/Logs/Veritas" : "/var/log/veritas-agent";

    public string ConfigPath => Path.Combine(ConfigDirectory, "agent.json");

    public string VersionsDirectory => Path.Combine(InstallRoot, "versions");

    public string CurrentLink => Path.Combine(InstallRoot, "current");

    public string PreviousLink => Path.Combine(InstallRoot, "previous");

    public string LauncherPath => Path.Combine(InstallRoot, "bin", "veritas-agent-run");

    public const string BinaryName = "veritas-agent";
    public const string LauncherName = "veritas-agent-run";
    public const string SystemdUnitPath = "/etc/systemd/system/veritas-agent.service";
    public const string LaunchdLabel = "com.veritas.agent";
    public const string LaunchdPlistPath = "/Library/LaunchDaemons/com.veritas.agent.plist";
}

/// <summary>Config as a root-only JSON file (0600). The agent secret never leaves this file.</summary>
internal sealed class UnixConfigStore : IAgentConfigStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private static readonly object Gate = new();
    private readonly UnixPaths _paths;

    public UnixConfigStore(UnixPaths paths)
    {
        _paths = paths;
    }

    public AgentConfig Load()
    {
        lock (Gate)
        {
            try
            {
                if (!File.Exists(_paths.ConfigPath)) return new AgentConfig();
                return JsonSerializer.Deserialize<AgentConfig>(File.ReadAllText(_paths.ConfigPath), JsonOptions) ?? new AgentConfig();
            }
            catch (JsonException)
            {
                return new AgentConfig();
            }
        }
    }

    public void Save(AgentConfig config)
    {
        lock (Gate)
        {
            Directory.CreateDirectory(_paths.ConfigDirectory);
            TrySetMode(_paths.ConfigDirectory, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            var tmp = _paths.ConfigPath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(config, JsonOptions));
            TrySetMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            File.Move(tmp, _paths.ConfigPath, overwrite: true);
        }
    }

    internal static void TrySetMode(string path, UnixFileMode mode)
    {
        try { File.SetUnixFileMode(path, mode); } catch { /* not owner / not supported */ }
    }
}

internal sealed partial class UnixMachineIdentity : IMachineIdentity
{
    private readonly Lazy<string> _id = new(Compute);

    public string GetMachineId() => _id.Value;

    public string GetHostname()
    {
        try
        {
            var name = System.Net.Dns.GetHostName();
            var dot = name.IndexOf('.');
            return dot > 0 ? name[..dot] : name;
        }
        catch
        {
            return Environment.MachineName;
        }
    }

    /// <summary>
    /// Linux: /etc/machine-id + SMBIOS product UUID (cloned VM templates often share machine-id).
    /// macOS: IOPlatformUUID (hardware UUID).
    /// </summary>
    private static string Compute()
    {
        string raw;
        if (OperatingSystem.IsMacOS())
        {
            var ioreg = Shell.Output("ioreg", "-rd1 -c IOPlatformExpertDevice") ?? "";
            var uuid = PlatformUuidRegex().Match(ioreg) is { Success: true } m ? m.Groups[1].Value : "";
            raw = $"macos|{uuid}|{(string.IsNullOrEmpty(uuid) ? Environment.MachineName : "")}";
        }
        else
        {
            var machineId = Shell.ReadLine("/etc/machine-id") ?? Shell.ReadLine("/var/lib/dbus/machine-id") ?? "";
            var productUuid = Shell.ReadLine("/sys/class/dmi/id/product_uuid") ?? "";
            raw = $"linux|{machineId}|{productUuid}";
            if (string.IsNullOrEmpty(machineId) && string.IsNullOrEmpty(productUuid))
                raw += "|" + Environment.MachineName;
        }
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();
    }

    [GeneratedRegex("\"IOPlatformUUID\"\\s*=\\s*\"([^\"]+)\"")]
    private static partial Regex PlatformUuidRegex();
}
