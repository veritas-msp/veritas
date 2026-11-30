using VeritasAgent.Models;

namespace VeritasAgent.Platform;

/// <summary>
/// <c>veritas-agent install|uninstall|status</c>: lays out /opt/veritas-agent (or /Library/Veritas/Agent),
/// writes the config and registers the systemd unit / launchd daemon.
/// </summary>
internal static class ServiceInstaller
{
    private const string SystemdUnit = """
        [Unit]
        Description=Veritas RMM Agent
        Documentation=https://github.com/veritas-msp/veritas
        After=network-online.target
        Wants=network-online.target

        [Service]
        Type=notify
        ExecStart={LAUNCHER}
        Restart=always
        RestartSec=10
        TimeoutStopSec=30
        KillMode=mixed
        Environment=DOTNET_gcConcurrent=0
        Environment=DOTNET_GCHeapHardLimit=0x10000000
        Nice=5
        IOSchedulingClass=idle

        [Install]
        WantedBy=multi-user.target
        """;

    private const string LaunchdPlist = """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
          <key>Label</key><string>{LABEL}</string>
          <key>ProgramArguments</key>
          <array><string>{LAUNCHER}</string></array>
          <key>RunAtLoad</key><true/>
          <key>KeepAlive</key><true/>
          <key>ThrottleInterval</key><integer>10</integer>
          <key>ProcessType</key><string>Background</string>
          <key>EnvironmentVariables</key>
          <dict>
            <key>DOTNET_gcConcurrent</key><string>0</string>
            <key>DOTNET_GCHeapHardLimit</key><string>0x10000000</string>
          </dict>
          <key>StandardOutPath</key><string>{LOGDIR}/agent.stdout.log</string>
          <key>StandardErrorPath</key><string>{LOGDIR}/agent.stderr.log</string>
        </dict>
        </plist>
        """;

    public static int Install(string[] args)
    {
        if (!IsRoot())
        {
            Console.Error.WriteLine("veritas-agent install must run as root (sudo).");
            return 1;
        }

        var url = Arg(args, "--url") ?? Environment.GetEnvironmentVariable("VERITAS_API_URL");
        var token = Arg(args, "--token") ?? Environment.GetEnvironmentVariable("VERITAS_ENROLLMENT_TOKEN");
        var familyArg = Arg(args, "--family") ?? Environment.GetEnvironmentVariable("VERITAS_FAMILY");
        var family = NormalizeFamily(string.IsNullOrWhiteSpace(familyArg)
            ? (OperatingSystem.IsLinux() ? "serveurs" : "ordinateurs")
            : familyArg);
        var paths = UnixPaths.Current;
        var store = new UnixConfigStore(paths);
        var config = store.Load();
        var alreadyEnrolled = !string.IsNullOrWhiteSpace(config.AgentSecret);

        if (string.IsNullOrWhiteSpace(url) && string.IsNullOrWhiteSpace(config.ApiUrl))
        {
            Console.Error.WriteLine("Missing --url <https://your-veritas/api>.");
            return 2;
        }
        if (string.IsNullOrWhiteSpace(token) && !alreadyEnrolled)
        {
            Console.Error.WriteLine("Missing --token <enrollment token> (or VERITAS_ENROLLMENT_TOKEN).");
            return 2;
        }

        // 1. Binaries: copy the folder we run from into versions/<version> and point current at it.
        var sourceDir = AppContext.BaseDirectory;
        var versionDir = Path.Combine(paths.VersionsDirectory, AgentInfo.Version);
        Directory.CreateDirectory(paths.VersionsDirectory);
        if (!PathsEqual(sourceDir, versionDir))
        {
            Directory.CreateDirectory(versionDir);
            foreach (var file in Directory.EnumerateFiles(sourceDir))
            {
                var name = Path.GetFileName(file);
                if (name.EndsWith(".tar.gz", StringComparison.Ordinal)) continue;
                // Copy + rename: the target may be the binary currently running (re-install of
                // the same version) — writing over it fails with ETXTBSY, renaming over it works.
                var target = Path.Combine(versionDir, name);
                var tmp = target + ".new";
                File.Copy(file, tmp, overwrite: true);
                File.Move(tmp, target, overwrite: true);
            }
        }
        foreach (var name in new[] { UnixPaths.BinaryName, UnixPaths.LauncherName })
        {
            var p = Path.Combine(versionDir, name);
            if (File.Exists(p)) UnixConfigStore.TrySetMode(p, (UnixFileMode)0b111_101_101);
        }
        if (OperatingSystem.IsMacOS()) MacSign(Path.Combine(versionDir, UnixPaths.BinaryName));

        var error = TarballInstaller.Activate(paths, versionDir);
        if (error is not null)
        {
            Console.Error.WriteLine(error);
            return 1;
        }
        if (!File.Exists(paths.LauncherPath))
        {
            Console.Error.WriteLine($"Launcher missing from the package ({UnixPaths.LauncherName}).");
            return 1;
        }
        TryCreateCliLink(paths);

        // 2. Config. A new token or server means a new enrollment; otherwise keep the existing identity.
        var serverChanged = !string.IsNullOrWhiteSpace(url)
                            && !string.Equals(url.Trim().TrimEnd('/'), config.ApiUrl, StringComparison.OrdinalIgnoreCase);
        var tokenChanged = !string.IsNullOrWhiteSpace(token) && token.Trim() != config.EnrollmentToken;
        if (!string.IsNullOrWhiteSpace(url)) config.ApiUrl = url.Trim().TrimEnd('/');
        if (!string.IsNullOrWhiteSpace(token)) config.EnrollmentToken = token.Trim();
        if (serverChanged || tokenChanged)
        {
            config.AgentSecret = null;
            config.AgentId = null;
        }
        // Re-running the installer without --family keeps the family chosen at first install.
        if (!string.IsNullOrWhiteSpace(familyArg) || !alreadyEnrolled)
            config.EquipmentFamily = family;
        Directory.CreateDirectory(paths.DataDirectory);
        Directory.CreateDirectory(paths.LogDirectory);
        store.Save(config);

        // 3. Service.
        var ok = OperatingSystem.IsMacOS() ? InstallLaunchd(paths) : InstallSystemd(paths);
        if (!ok) return 1;

        Console.WriteLine($"Veritas Agent {AgentInfo.Version} installed ({AgentInfo.Platform}/{AgentInfo.Arch}).");
        Console.WriteLine(alreadyEnrolled && !serverChanged && !tokenChanged
            ? "Existing enrollment kept."
            : "The agent will enroll within a few seconds and appear in Veritas → Administration → RMM.");
        return 0;
    }

    public static int Uninstall(string[] args)
    {
        if (!IsRoot())
        {
            Console.Error.WriteLine("veritas-agent uninstall must run as root (sudo).");
            return 1;
        }
        var purge = args.Contains("--purge");
        var paths = UnixPaths.Current;
        if (OperatingSystem.IsMacOS())
        {
            Shell.Run("launchctl", $"bootout system/{UnixPaths.LaunchdLabel}", 30);
            TryDelete(UnixPaths.LaunchdPlistPath);
        }
        else
        {
            Shell.Run("systemctl", "disable --now veritas-agent.service", 60);
            TryDelete(UnixPaths.SystemdUnitPath);
            Shell.Run("systemctl", "daemon-reload", 30);
        }
        TryDelete("/usr/local/bin/veritas-agent");
        TryDeleteDir(paths.InstallRoot);
        if (purge)
        {
            TryDeleteDir(paths.ConfigDirectory);
            TryDeleteDir(paths.DataDirectory);
            TryDeleteDir(paths.LogDirectory);
        }
        Console.WriteLine(purge ? "Veritas Agent removed (configuration purged)." : "Veritas Agent removed (configuration kept; use --purge to delete it).");
        return 0;
    }

    public static int Status()
    {
        var paths = UnixPaths.Current;
        AgentConfig config;
        try { config = new UnixConfigStore(paths).Load(); }
        catch (UnauthorizedAccessException) { Console.Error.WriteLine("Run with sudo to read the configuration."); return 1; }

        Console.WriteLine($"Version     : {AgentInfo.Version} ({AgentInfo.Platform}/{AgentInfo.Arch})");
        Console.WriteLine($"Server      : {(string.IsNullOrEmpty(config.ApiUrl) ? "(not configured)" : config.ApiUrl)}");
        Console.WriteLine($"Enrolled    : {(!string.IsNullOrEmpty(config.AgentSecret) ? $"yes (agent {config.AgentId}, client {config.ClientId})" : "no")}");
        Console.WriteLine($"Family      : {config.EquipmentFamily}");
        Console.WriteLine($"Heartbeat   : every {config.HeartbeatIntervalMinutes} min");
        Console.WriteLine($"Latest      : {config.LatestServerVersion ?? "-"} (auto-update {(config.AutoUpdateEnabled ? "on" : "off")})");
        if (config.LastUpdateAttempt is { Failures: > 0 } a)
            Console.WriteLine($"Last update : {a.TargetVersion} failed {a.Failures}× (last {a.AttemptedAtUtc:u})");
        var service = OperatingSystem.IsMacOS()
            ? Shell.Run("launchctl", $"print system/{UnixPaths.LaunchdLabel}", 10) is { ExitCode: 0 } p
                ? (p.Stdout.Contains("state = running", StringComparison.Ordinal) ? "running" : "loaded")
                : "not installed"
            : Shell.Output("systemctl", "is-active veritas-agent.service", 10, anyExitCode: true)?.Trim() ?? "unknown";
        Console.WriteLine($"Service     : {service}");
        Console.WriteLine($"Logs        : {paths.LogDirectory}");
        return 0;
    }

    private static bool InstallSystemd(UnixPaths paths)
    {
        if (!Shell.Has("systemctl"))
        {
            Console.Error.WriteLine("systemd not found. Run '" + paths.LauncherPath + "' from your init system (OpenRC, runit…).");
            return false;
        }
        File.WriteAllText(UnixPaths.SystemdUnitPath, SystemdUnit.Replace("{LAUNCHER}", paths.LauncherPath) + "\n");
        Shell.Run("systemctl", "daemon-reload", 30);
        Shell.Run("systemctl", "enable veritas-agent.service", 30);
        var restart = Shell.Run("systemctl", "restart veritas-agent.service", 60);
        if (restart is null || restart.ExitCode != 0)
        {
            Console.Error.WriteLine($"systemctl restart failed: {restart?.Stderr.Trim()}");
            return false;
        }
        return true;
    }

    private static bool InstallLaunchd(UnixPaths paths)
    {
        Directory.CreateDirectory(paths.LogDirectory);
        var plist = LaunchdPlist
            .Replace("{LABEL}", UnixPaths.LaunchdLabel)
            .Replace("{LAUNCHER}", paths.LauncherPath)
            .Replace("{LOGDIR}", paths.LogDirectory);
        Shell.Run("launchctl", $"bootout system/{UnixPaths.LaunchdLabel}", 30);
        File.WriteAllText(UnixPaths.LaunchdPlistPath, plist + "\n");
        UnixConfigStore.TrySetMode(UnixPaths.LaunchdPlistPath, (UnixFileMode)0b110_100_100); // 0644, root:wheel
        var boot = Shell.Run("launchctl", $"bootstrap system {UnixPaths.LaunchdPlistPath}", 30);
        if (boot is null || boot.ExitCode != 0)
        {
            Console.Error.WriteLine($"launchctl bootstrap failed: {boot?.Stderr.Trim()}");
            return false;
        }
        Shell.Run("launchctl", $"enable system/{UnixPaths.LaunchdLabel}", 10);
        Shell.Run("launchctl", $"kickstart -k system/{UnixPaths.LaunchdLabel}", 30);
        return true;
    }

    /// <summary>Apple silicon refuses unsigned arm64 code: make sure the binary carries an ad-hoc signature.</summary>
    internal static void MacSign(string binary)
    {
        Shell.Run("xattr", $"-d com.apple.quarantine \"{binary}\"", 10);
        if (Shell.Run("codesign", $"-v \"{binary}\"", 20) is { ExitCode: 0 }) return;
        Shell.Run("codesign", $"--force --sign - \"{binary}\"", 60);
    }

    private static void TryCreateCliLink(UnixPaths paths)
    {
        try
        {
            const string link = "/usr/local/bin/veritas-agent";
            Directory.CreateDirectory("/usr/local/bin");
            if (File.Exists(link) || new FileInfo(link).LinkTarget is not null) File.Delete(link);
            File.CreateSymbolicLink(link, Path.Combine(paths.CurrentLink, UnixPaths.BinaryName));
        }
        catch
        {
            // convenience only
        }
    }

    internal static bool IsRoot()
    {
        if (Environment.GetEnvironmentVariable("VERITAS_AGENT_HOME") is { Length: > 0 }) return true;
        return Shell.Output("id", "-u", 5)?.Trim() == "0";
    }

    private static string? Arg(string[] args, string name)
    {
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == name && i + 1 < args.Length) return args[i + 1];
            if (args[i].StartsWith(name + "=", StringComparison.Ordinal)) return args[i][(name.Length + 1)..];
        }
        return null;
    }

    internal static string NormalizeFamily(string? family)
    {
        var value = (family ?? "").Trim().ToLowerInvariant();
        return value is "serveurs" or "servers" or "server" or "serveur" ? "serveurs" : "ordinateurs";
    }

    private static bool PathsEqual(string a, string b) =>
        string.Equals(Path.GetFullPath(a).TrimEnd('/'), Path.GetFullPath(b).TrimEnd('/'), StringComparison.Ordinal);

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path) || new FileInfo(path).LinkTarget is not null) File.Delete(path); } catch { /* ignore */ }
    }

    private static void TryDeleteDir(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); } catch { /* ignore */ }
    }
}
