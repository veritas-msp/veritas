using System.Globalization;
using System.Text.Json;

namespace VeritasAgent.Platform;

/// <summary>Linux inventory from /proc, /sys, os-release and the distribution's package manager.</summary>
internal sealed class LinuxInventoryCollector : UnixInventoryCollectorBase
{
    private const int SoftwareLimit = 4000;

    private static readonly HashSet<string> RealFileSystems = new(StringComparer.OrdinalIgnoreCase)
    {
        "ext2", "ext3", "ext4", "xfs", "btrfs", "zfs", "f2fs", "jfs", "reiserfs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "bcachefs"
    };

    private static readonly HashSet<string> WatchedServices = new(StringComparer.OrdinalIgnoreCase)
    {
        "ssh", "sshd", "cron", "crond", "docker", "containerd", "nginx", "apache2", "httpd", "mysql", "mariadb",
        "postgresql", "redis", "redis-server", "smbd", "nmbd", "winbind", "sssd", "firewalld", "ufw", "fail2ban",
        "chronyd", "chrony", "systemd-timesyncd", "ntp", "ntpd", "NetworkManager", "systemd-networkd", "rsyslog",
        "auditd", "clamav-daemon", "unattended-upgrades", "zabbix-agent", "zabbix-agent2", "check-mk-agent",
        "veeamservice", "pve-cluster", "pvedaemon", "kubelet", "snapd", "cups"
    };

    public LinuxInventoryCollector(IMachineIdentity identity) : base(identity) { }

    protected override void CollectOs(Dictionary<string, object?> inv, bool full)
    {
        var osRelease = ParseKeyValueFile("/etc/os-release");
        var pretty = osRelease.GetValueOrDefault("PRETTY_NAME") ?? $"{osRelease.GetValueOrDefault("NAME")} {osRelease.GetValueOrDefault("VERSION")}".Trim();
        if (string.IsNullOrWhiteSpace(pretty)) pretty = "Linux";
        var kernel = Shell.ReadLine("/proc/sys/kernel/osrelease");
        var bootTime = BootTimeUtc();
        inv["os"] = new Dictionary<string, object?>
        {
            ["name"] = pretty,
            ["family"] = "linux",
            ["distribution"] = osRelease.GetValueOrDefault("ID"),
            ["distributionLike"] = osRelease.GetValueOrDefault("ID_LIKE"),
            ["version"] = osRelease.GetValueOrDefault("VERSION_ID"),
            ["codename"] = osRelease.GetValueOrDefault("VERSION_CODENAME"),
            ["build"] = kernel,
            ["kernel"] = kernel,
            ["arch"] = AgentInfo.Arch,
            ["lastBoot"] = bootTime?.ToString("o"),
            ["virtualization"] = DetectVirtualization()
        };
        inv["systeme"] = pretty;
    }

    protected override void CollectDomain(Dictionary<string, object?> inv, bool full)
    {
        string? realm = null;
        var realmList = Shell.Output("realm", "list --name-only", timeoutSeconds: 10);
        if (!string.IsNullOrWhiteSpace(realmList))
            realm = realmList.Split('\n', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim();
        if (realm is null)
        {
            var sssd = Shell.ReadFile("/etc/sssd/sssd.conf");
            var line = sssd?.Split('\n').FirstOrDefault(l => l.TrimStart().StartsWith("domains", StringComparison.Ordinal));
            if (line is not null) realm = line[(line.IndexOf('=') + 1)..].Split(',')[0].Trim();
        }
        var dnsDomain = Shell.Output("hostname", "-d", timeoutSeconds: 5)?.Trim();
        var joined = !string.IsNullOrWhiteSpace(realm);
        var name = joined ? realm : (string.IsNullOrWhiteSpace(dnsDomain) ? null : dnsDomain);
        inv["domain"] = new Dictionary<string, object?>
        {
            ["joined"] = joined,
            ["name"] = name,
            ["workgroup"] = null,
            ["dnsDomain"] = string.IsNullOrWhiteSpace(dnsDomain) ? null : dnsDomain
        };
        if (name is not null) inv["domaine"] = name;
    }

    protected override void CollectChassis(Dictionary<string, object?> inv, bool full)
    {
        const string dmi = "/sys/class/dmi/id/";
        var manufacturer = Shell.ReadLine(dmi + "sys_vendor") ?? Shell.ReadLine(dmi + "board_vendor");
        var model = Shell.ReadLine(dmi + "product_name");
        var version = Clean(Shell.ReadLine(dmi + "product_version"));
        // Lenovo stores the marketing name in product_version ("ThinkPad T14 Gen 3").
        if (version is not null && manufacturer?.Contains("LENOVO", StringComparison.OrdinalIgnoreCase) == true)
            model = version;
        var serial = Shell.ReadLine(dmi + "product_serial") ?? Shell.ReadLine(dmi + "chassis_serial");
        var chassisTypes = int.TryParse(Shell.ReadLine(dmi + "chassis_type"), out var ct) ? new[] { ct } : Array.Empty<int>();

        if (manufacturer is null && model is null)
        {
            // Raspberry Pi and other device-tree boards.
            var dtModel = Shell.ReadLine("/proc/device-tree/model") ?? Shell.ReadLine("/sys/firmware/devicetree/base/model");
            if (dtModel is not null)
            {
                model = dtModel;
                manufacturer = dtModel.StartsWith("Raspberry", StringComparison.OrdinalIgnoreCase) ? "Raspberry Pi" : null;
                serial ??= ReadCpuInfo().GetValueOrDefault("Serial");
            }
        }
        ApplyChassis(inv, manufacturer, model, serial, chassisTypes);
    }

    protected override void CollectHardware(Dictionary<string, object?> inv, bool full)
    {
        var cpuInfo = ReadCpuInfo();
        var cpuName = cpuInfo.GetValueOrDefault("model name") ?? cpuInfo.GetValueOrDefault("Model") ?? cpuInfo.GetValueOrDefault("Hardware");
        if (cpuName is null && Shell.Output("lscpu") is { } lscpu)
            cpuName = lscpu.Split('\n').FirstOrDefault(l => l.StartsWith("Model name:", StringComparison.Ordinal))?.Split(':', 2)[1].Trim();

        var physicalCores = CountPhysicalCores();
        var maxKhz = ParseLong(Shell.ReadLine("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq"));
        var curKhz = ParseLong(Shell.ReadLine("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq"));
        var mem = ReadMemInfo();
        var ramGb = mem.TryGetValue("MemTotal", out var totalKb) ? Math.Round(totalKb / 1024d / 1024d, 1) : (double?)null;

        var hardware = new Dictionary<string, object?>
        {
            ["cpu"] = cpuName?.Trim(),
            ["cores"] = physicalCores ?? Environment.ProcessorCount,
            ["logicalProcessors"] = Environment.ProcessorCount,
            ["maxClockMHz"] = maxKhz is > 0 ? maxKhz / 1000 : ParseDouble(cpuInfo.GetValueOrDefault("cpu MHz")) is double mhz ? (long)mhz : null,
            ["currentClockMHz"] = curKhz is > 0 ? curKhz / 1000 : null,
            ["ramGB"] = ramGb,
            ["swapGB"] = mem.TryGetValue("SwapTotal", out var swapKb) ? Math.Round(swapKb / 1024d / 1024d, 1) : null,
            ["disks"] = CollectMountedDisks(d => RealFileSystems.Contains(d.DriveFormat)
                                                && !d.Name.StartsWith("/snap/", StringComparison.Ordinal)
                                                && !d.Name.StartsWith("/var/lib/docker", StringComparison.Ordinal)
                                                && !d.Name.StartsWith("/boot/efi", StringComparison.Ordinal))
        };

        if (full)
        {
            hardware["physicalDisks"] = CollectPhysicalDisks();
            hardware["gpus"] = CollectGpus();
            var modules = CollectRamModules(out var slots);
            hardware["ramModules"] = modules;
            hardware["ramSlotCount"] = slots ?? Math.Max(modules.Count, 1);
        }

        inv["hardware"] = hardware;
        if (cpuName is not null) inv["processeur"] = cpuName.Trim();
        if (ramGb is not null) inv["memoire"] = $"{ramGb} GB";
    }

    protected override void CollectUpdates(Dictionary<string, object?> inv, bool full)
    {
        var rebootRequired = File.Exists("/var/run/reboot-required") || File.Exists("/run/reboot-required");
        var updates = new Dictionary<string, object?>
        {
            ["rebootRequired"] = rebootRequired,
            ["packageManager"] = DetectPackageManager()
        };

        if (full)
        {
            if (!rebootRequired && Shell.Has("needs-restarting"))
            {
                // RHEL family: exit code 1 = reboot needed.
                var nr = Shell.Run("needs-restarting", "-r", timeoutSeconds: 60);
                if (nr is { ExitCode: 1 }) updates["rebootRequired"] = true;
            }
            var pending = ListPendingPackageUpdates(out var scanError);
            if (pending is not null)
            {
                updates["pending"] = pending.Count > 0;
                updates["pendingItems"] = pending;
                updates["pendingCount"] = pending.Count;
                updates["securityCount"] = pending.Count(p => string.Equals(p["severity"] as string, "security", StringComparison.Ordinal));
                updates["driverItems"] = Array.Empty<object>();
                updates["driverCount"] = 0;
                updates["lastScanAt"] = DateTime.UtcNow.ToString("o");
            }
            else if (scanError is not null)
            {
                updates["scanError"] = scanError;
            }
        }
        inv["updates"] = updates;
    }

    protected override void CollectPerformance(Dictionary<string, object?> inv, bool full)
    {
        var cpu = SampleCpuUsage();
        var mem = ReadMemInfo();
        double? ramTotal = null, ramUsed = null, ramFree = null, ramPct = null;
        if (mem.TryGetValue("MemTotal", out var totalKb) && totalKb > 0)
        {
            var availKb = mem.TryGetValue("MemAvailable", out var a) ? a
                : mem.GetValueOrDefault("MemFree") + mem.GetValueOrDefault("Buffers") + mem.GetValueOrDefault("Cached");
            ramTotal = Math.Round(totalKb / 1024d / 1024d, 1);
            ramFree = Math.Round(availKb / 1024d / 1024d, 1);
            ramUsed = Math.Round((totalKb - availKb) / 1024d / 1024d, 1);
            ramPct = Math.Round((totalKb - availKb) * 100d / totalKb, 1);
        }
        var uptime = ParseDouble(Shell.ReadLine("/proc/uptime")?.Split(' ')[0]);
        var load = Shell.ReadLine("/proc/loadavg")?.Split(' ');
        inv["performance"] = new Dictionary<string, object?>
        {
            ["cpuUsagePct"] = cpu,
            ["ramUsagePct"] = ramPct,
            ["ramTotalGB"] = ramTotal,
            ["ramUsedGB"] = ramUsed,
            ["ramFreeGB"] = ramFree,
            ["uptimeSeconds"] = uptime is null ? null : (int)uptime.Value,
            ["processCount"] = CountProcesses(),
            ["loadAverage1"] = load is { Length: >= 3 } ? ParseDouble(load[0]) : null,
            ["loadAverage5"] = load is { Length: >= 3 } ? ParseDouble(load[1]) : null,
            ["loadAverage15"] = load is { Length: >= 3 } ? ParseDouble(load[2]) : null
        };
    }

    protected override void CollectSensors(Dictionary<string, object?> inv, bool full)
    {
        var sensors = new List<Dictionary<string, object?>>();
        double? maxTemp = null;
        try
        {
            foreach (var zone in Directory.EnumerateDirectories("/sys/class/thermal", "thermal_zone*"))
            {
                var milli = ParseLong(Shell.ReadLine(Path.Combine(zone, "temp")));
                if (milli is null or <= 0 or > 150_000) continue;
                var celsius = Math.Round(milli.Value / 1000d, 1);
                maxTemp = Math.Max(maxTemp ?? 0, celsius);
                sensors.Add(new Dictionary<string, object?>
                {
                    ["name"] = Shell.ReadLine(Path.Combine(zone, "type")) ?? Path.GetFileName(zone),
                    ["type"] = "thermal",
                    ["value"] = celsius,
                    ["unit"] = "C"
                });
            }
        }
        catch { /* no thermal zones (VMs) */ }

        try
        {
            foreach (var supply in Directory.EnumerateDirectories("/sys/class/power_supply"))
            {
                if (!string.Equals(Shell.ReadLine(Path.Combine(supply, "type")), "Battery", StringComparison.OrdinalIgnoreCase)) continue;
                sensors.Add(new Dictionary<string, object?>
                {
                    ["name"] = "Battery",
                    ["type"] = "battery",
                    ["value"] = ParseLong(Shell.ReadLine(Path.Combine(supply, "capacity"))),
                    ["unit"] = "%",
                    ["status"] = Shell.ReadLine(Path.Combine(supply, "status"))
                });
            }
        }
        catch { /* no battery */ }

        inv["sensors"] = sensors;
        if (maxTemp is not null) inv["maxTempC"] = maxTemp;
    }

    protected override void CollectSecurity(Dictionary<string, object?> inv, bool full)
    {
        string? firewallProduct = null;
        bool? firewall = null;
        if (Shell.Output("ufw", "status", timeoutSeconds: 10) is { } ufw)
        {
            firewallProduct = "ufw";
            firewall = ufw.Contains("Status: active", StringComparison.OrdinalIgnoreCase);
        }
        if (firewall != true && Shell.Run("firewall-cmd", "--state", timeoutSeconds: 10) is { } fwd)
        {
            firewallProduct = "firewalld";
            firewall = fwd.ExitCode == 0 && fwd.Stdout.Contains("running", StringComparison.OrdinalIgnoreCase);
        }
        if (firewall != true && Shell.Output("nft", "list ruleset", timeoutSeconds: 10) is { } nft)
        {
            var hasRules = nft.Contains("hook input", StringComparison.Ordinal) && nft.Contains("drop", StringComparison.Ordinal);
            if (hasRules) { firewallProduct = "nftables"; firewall = true; }
            else firewall ??= false;
        }

        var encryption = CollectEncryptedVolumes();
        var selinux = Shell.Output("getenforce", timeoutSeconds: 5)?.Trim();
        var apparmor = Shell.ReadLine("/sys/module/apparmor/parameters/enabled");
        var antivirus = DetectAntivirus();

        inv["security"] = new Dictionary<string, object?>
        {
            ["firewall"] = firewall,
            ["firewallProduct"] = firewallProduct,
            ["bitlocker"] = encryption.Any(v => (v["protection"] as string) == "On"),
            ["bitLocker"] = encryption,
            ["diskEncryption"] = encryption.Any(v => (v["protection"] as string) == "On") ? "LUKS" : null,
            ["selinux"] = string.IsNullOrWhiteSpace(selinux) ? null : selinux,
            ["apparmor"] = apparmor is null ? null : apparmor.StartsWith('Y'),
            ["antivirus"] = antivirus,
            ["defenderRealtime"] = null
        };
    }

    protected override void CollectServices(Dictionary<string, object?> inv)
    {
        var output = Shell.Output("systemctl", "list-units --type=service --all --no-legend --no-pager --plain", timeoutSeconds: 20);
        if (output is null) return;
        var enabledStates = ParseUnitFileStates();
        var services = new List<Dictionary<string, object?>>();
        foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            // unit load active sub description…
            var parts = line.Split(' ', 5, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 4) continue;
            var unit = parts[0].TrimStart('●', ' ');
            if (!unit.EndsWith(".service", StringComparison.Ordinal)) continue;
            var name = unit[..^".service".Length];
            var active = parts[2];
            var sub = parts[3];
            var failed = active == "failed";
            if (!failed && !WatchedServices.Contains(name)) continue;
            if (parts[1] == "not-found") continue;
            services.Add(new Dictionary<string, object?>
            {
                ["name"] = name,
                ["displayName"] = parts.Length > 4 ? parts[4].Trim() : name,
                ["state"] = sub == "running" ? "Running" : failed ? "Failed" : "Stopped",
                ["status"] = sub == "running" ? "running" : failed ? "failed" : "stopped",
                ["startMode"] = enabledStates.TryGetValue(unit, out var st) ? (st == "enabled" ? "Auto" : st == "disabled" ? "Disabled" : st) : null
            });
        }
        inv["services"] = services;
    }

    protected override void CollectPeripherals(Dictionary<string, object?> inv)
    {
        var usb = new List<Dictionary<string, object?>>();
        if (Shell.Output("lsusb", timeoutSeconds: 10) is { } lsusb)
        {
            foreach (var line in lsusb.Split('\n', StringSplitOptions.RemoveEmptyEntries).Take(60))
            {
                var idx = line.IndexOf("ID ", StringComparison.Ordinal);
                if (idx < 0) continue;
                var rest = line[(idx + 3)..];
                var space = rest.IndexOf(' ');
                var name = space > 0 ? rest[(space + 1)..].Trim() : rest;
                if (name.Contains("root hub", StringComparison.OrdinalIgnoreCase)) continue;
                usb.Add(new Dictionary<string, object?> { ["name"] = name, ["deviceId"] = space > 0 ? rest[..space] : null });
            }
        }
        inv["peripherals"] = new Dictionary<string, object?> { ["usb"] = usb, ["monitors"] = Array.Empty<object>() };
    }

    protected override void CollectSoftware(Dictionary<string, object?> inv)
    {
        var apps = new List<Dictionary<string, object?>>();
        void Add(string? name, string? version, string? publisher, string source)
        {
            if (apps.Count >= SoftwareLimit || string.IsNullOrWhiteSpace(name)) return;
            apps.Add(new Dictionary<string, object?>
            {
                ["name"] = name.Trim(),
                ["version"] = string.IsNullOrWhiteSpace(version) ? null : version.Trim(),
                ["publisher"] = string.IsNullOrWhiteSpace(publisher) ? null : publisher.Trim(),
                ["source"] = source
            });
        }

        if (Shell.Output("dpkg-query", "-W -f=${db:Status-Abbrev}\\t${Package}\\t${Version}\\t${Maintainer}\\n", timeoutSeconds: 60) is { } dpkg)
        {
            foreach (var line in dpkg.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split('\t');
                if (f.Length >= 3 && f[0].StartsWith("ii", StringComparison.Ordinal))
                    Add(f[1], f[2], f.Length > 3 ? f[3] : null, "dpkg");
            }
        }
        else if (Shell.Output("rpm", "-qa --qf %{NAME}\\t%{VERSION}-%{RELEASE}\\t%{VENDOR}\\n", timeoutSeconds: 90) is { } rpm)
        {
            foreach (var line in rpm.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split('\t');
                if (f.Length >= 2) Add(f[0], f[1], f.Length > 2 && f[2] != "(none)" ? f[2] : null, "rpm");
            }
        }
        else if (Shell.Output("pacman", "-Q", timeoutSeconds: 60) is { } pacman)
        {
            foreach (var line in pacman.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split(' ', 2);
                Add(f[0], f.Length > 1 ? f[1] : null, null, "pacman");
            }
        }
        else if (Shell.Output("apk", "list --installed", timeoutSeconds: 60) is { } apk)
        {
            foreach (var line in apk.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var pkg = line.Split(' ')[0];
                var dash = pkg.LastIndexOf('-', pkg.LastIndexOf('-') - 1);
                Add(dash > 0 ? pkg[..dash] : pkg, dash > 0 ? pkg[(dash + 1)..] : null, null, "apk");
            }
        }

        if (Shell.Output("snap", "list", timeoutSeconds: 30) is { } snap)
        {
            foreach (var line in snap.Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1))
            {
                var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (f.Length >= 2) Add(f[0], f[1], f.Length > 4 ? f[4] : null, "snap");
            }
        }
        if (Shell.Output("flatpak", "list --app --columns=name,version,origin", timeoutSeconds: 30) is { } flatpak)
        {
            foreach (var line in flatpak.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split('\t');
                Add(f[0], f.Length > 1 ? f[1] : null, f.Length > 2 ? f[2] : null, "flatpak");
            }
        }

        inv["software"] = apps.OrderBy(a => a["name"] as string, StringComparer.OrdinalIgnoreCase).ToList();
        inv["softwareCount"] = apps.Count;
    }

    // ---------- helpers ----------

    private static Dictionary<string, string> ParseKeyValueFile(string path)
    {
        var dict = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var line in (Shell.ReadFile(path) ?? "").Split('\n'))
        {
            var eq = line.IndexOf('=');
            if (eq <= 0 || line.TrimStart().StartsWith('#')) continue;
            dict[line[..eq].Trim()] = line[(eq + 1)..].Trim().Trim('"', '\'');
        }
        return dict;
    }

    private static Dictionary<string, string> ReadCpuInfo()
    {
        var dict = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var line in (Shell.ReadFile("/proc/cpuinfo") ?? "").Split('\n'))
        {
            var colon = line.IndexOf(':');
            if (colon <= 0) continue;
            var key = line[..colon].Trim();
            if (!dict.ContainsKey(key)) dict[key] = line[(colon + 1)..].Trim();
        }
        return dict;
    }

    private static int? CountPhysicalCores()
    {
        var pairs = new HashSet<string>(StringComparer.Ordinal);
        string? physical = null;
        foreach (var line in (Shell.ReadFile("/proc/cpuinfo") ?? "").Split('\n'))
        {
            if (line.StartsWith("physical id", StringComparison.Ordinal)) physical = line.Split(':')[1].Trim();
            else if (line.StartsWith("core id", StringComparison.Ordinal)) pairs.Add($"{physical}:{line.Split(':')[1].Trim()}");
        }
        return pairs.Count > 0 ? pairs.Count : null;
    }

    private static Dictionary<string, long> ReadMemInfo()
    {
        var dict = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var line in (Shell.ReadFile("/proc/meminfo") ?? "").Split('\n'))
        {
            var colon = line.IndexOf(':');
            if (colon <= 0) continue;
            var value = line[(colon + 1)..].Trim().Split(' ')[0];
            if (long.TryParse(value, out var kb)) dict[line[..colon]] = kb;
        }
        return dict;
    }

    private static DateTime? BootTimeUtc()
    {
        var stat = Shell.ReadFile("/proc/stat");
        var line = stat?.Split('\n').FirstOrDefault(l => l.StartsWith("btime ", StringComparison.Ordinal));
        return line is not null && long.TryParse(line[6..].Trim(), out var epoch)
            ? DateTimeOffset.FromUnixTimeSeconds(epoch).UtcDateTime
            : null;
    }

    private static double? SampleCpuUsage()
    {
        static (long idle, long total)? Read()
        {
            var line = Shell.ReadFile("/proc/stat")?.Split('\n').FirstOrDefault(l => l.StartsWith("cpu ", StringComparison.Ordinal));
            if (line is null) return null;
            var values = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).Skip(1).Select(v => long.TryParse(v, out var n) ? n : 0).ToArray();
            if (values.Length < 4) return null;
            var idle = values[3] + (values.Length > 4 ? values[4] : 0); // idle + iowait
            var total = values.Take(8).Sum();
            return (idle, total);
        }

        var first = Read();
        Thread.Sleep(500);
        var second = Read();
        if (first is null || second is null) return null;
        var totalDelta = second.Value.total - first.Value.total;
        if (totalDelta <= 0) return null;
        var idleDelta = second.Value.idle - first.Value.idle;
        return Math.Round(Math.Clamp((totalDelta - idleDelta) * 100d / totalDelta, 0, 100), 1);
    }

    private static int CountProcesses()
    {
        try
        {
            return Directory.EnumerateDirectories("/proc").Count(d => int.TryParse(Path.GetFileName(d), out _));
        }
        catch
        {
            return 0;
        }
    }

    private static string? DetectVirtualization()
    {
        var virt = Shell.Output("systemd-detect-virt", timeoutSeconds: 5, anyExitCode: true)?.Trim();
        return string.IsNullOrWhiteSpace(virt) || virt == "none" ? null : virt;
    }

    private static string? DetectPackageManager() =>
        Shell.Has("apt-get") ? "apt"
        : Shell.Has("dnf") ? "dnf"
        : Shell.Has("yum") ? "yum"
        : Shell.Has("zypper") ? "zypper"
        : Shell.Has("pacman") ? "pacman"
        : Shell.Has("apk") ? "apk"
        : null;

    /// <summary>
    /// Pending updates from the local package cache (no repository refresh: the distro's own
    /// timers handle that, and an RMM agent must not lock apt/dnf).
    /// </summary>
    private static List<Dictionary<string, object?>>? ListPendingPackageUpdates(out string? error)
    {
        error = null;
        var items = new List<Dictionary<string, object?>>();
        if (Shell.Has("apt"))
        {
            var output = Shell.Output("apt", "list --upgradable", timeoutSeconds: 120, anyExitCode: true);
            if (output is null) { error = "apt list timed out"; return null; }
            foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                // pkg/jammy-updates,jammy-security 1.2.3 amd64 [upgradable from: 1.2.2]
                var slash = line.IndexOf('/');
                if (slash <= 0 || !line.Contains("upgradable", StringComparison.Ordinal)) continue;
                var name = line[..slash];
                var parts = line[(slash + 1)..].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                var origin = parts.ElementAtOrDefault(0) ?? "";
                var newVersion = parts.ElementAtOrDefault(1);
                var from = line.Contains("from: ", StringComparison.Ordinal) ? line[(line.IndexOf("from: ", StringComparison.Ordinal) + 6)..].TrimEnd(']') : null;
                items.Add(PendingItem(name, from, newVersion, origin.Contains("security", StringComparison.OrdinalIgnoreCase)));
            }
            return items;
        }
        if (Shell.Has("dnf") || Shell.Has("yum"))
        {
            var tool = Shell.Has("dnf") ? "dnf" : "yum";
            var security = new HashSet<string>(StringComparer.Ordinal);
            var sec = Shell.Run(tool, "-q -C updateinfo list --security", timeoutSeconds: 120);
            foreach (var line in (sec?.Stdout ?? "").Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (f.Length >= 3) security.Add(f[2]);
            }
            var result = Shell.Run(tool, "-q -C check-update", timeoutSeconds: 180);
            if (result is null) { error = $"{tool} check-update timed out"; return null; }
            if (result.ExitCode is not (0 or 100)) { error = $"{tool} check-update failed: {result.Stderr.Trim()}"; return null; }
            foreach (var line in result.Stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                if (line.StartsWith(' ') || line.StartsWith("Obsoleting", StringComparison.Ordinal) || line.StartsWith("Security:", StringComparison.Ordinal)) continue;
                var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (f.Length < 3) continue;
                var nameArch = f[0];
                var dot = nameArch.LastIndexOf('.');
                var name = dot > 0 ? nameArch[..dot] : nameArch;
                var isSec = security.Any(s => s.StartsWith(name + "-", StringComparison.Ordinal));
                items.Add(PendingItem(name, null, f[1], isSec));
            }
            return items;
        }
        if (Shell.Has("zypper"))
        {
            var output = Shell.Output("zypper", "--no-refresh -q lu", timeoutSeconds: 180, anyExitCode: true);
            if (output is null) { error = "zypper timed out"; return null; }
            foreach (var line in output.Split('\n'))
            {
                var f = line.Split('|').Select(s => s.Trim()).ToArray();
                if (f.Length >= 5 && f[0] == "v") items.Add(PendingItem(f[2], f[3], f[4], false));
            }
            return items;
        }
        if (Shell.Has("checkupdates"))
        {
            var output = Shell.Output("checkupdates", "--nosync", timeoutSeconds: 120, anyExitCode: true) ?? "";
            foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (f.Length >= 4) items.Add(PendingItem(f[0], f[1], f[3], false));
            }
            return items;
        }
        error = "No supported package manager";
        return null;
    }

    private static Dictionary<string, object?> PendingItem(string name, string? from, string? to, bool security) => new()
    {
        ["title"] = string.IsNullOrEmpty(from) ? $"{name} {to}".Trim() : $"{name} {from} → {to}",
        ["package"] = name,
        ["currentVersion"] = from,
        ["newVersion"] = to,
        ["kb"] = null,
        ["severity"] = security ? "security" : null,
        ["category"] = security ? "Security" : "Update"
    };

    private static List<Dictionary<string, object?>> CollectPhysicalDisks()
    {
        var list = new List<Dictionary<string, object?>>();
        var json = Shell.Output("lsblk", "-J -b -d -o NAME,MODEL,SIZE,TRAN,ROTA,TYPE,SERIAL", timeoutSeconds: 15);
        if (json is null) return list;
        try
        {
            using var doc = JsonDocument.Parse(json);
            foreach (var dev in doc.RootElement.GetProperty("blockdevices").EnumerateArray())
            {
                if (Str(dev, "type") != "disk") continue;
                var name = Str(dev, "name") ?? "";
                if (name.StartsWith("loop", StringComparison.Ordinal) || name.StartsWith("zram", StringComparison.Ordinal)) continue;
                long? size = dev.TryGetProperty("size", out var s) ? (s.ValueKind == JsonValueKind.Number ? s.GetInt64() : ParseLong(s.GetString())) : null;
                var rota = dev.TryGetProperty("rota", out var r) && (r.ValueKind == JsonValueKind.True || (r.ValueKind == JsonValueKind.String && r.GetString() == "1"));
                list.Add(new Dictionary<string, object?>
                {
                    ["model"] = Clean(Str(dev, "model")) ?? name,
                    ["sizeGB"] = size is null ? null : BytesToGb(size.Value),
                    ["interface"] = Str(dev, "tran")?.ToUpperInvariant() ?? (name.StartsWith("nvme", StringComparison.Ordinal) ? "NVME" : null),
                    ["mediaType"] = rota ? "HDD" : "SSD",
                    ["serialNumber"] = Clean(Str(dev, "serial")),
                    ["status"] = "OK"
                });
            }
        }
        catch { /* old lsblk without -J */ }
        return list;
    }

    private static List<Dictionary<string, object?>> CollectGpus()
    {
        var list = new List<Dictionary<string, object?>>();
        var output = Shell.Output("lspci", "-mm", timeoutSeconds: 10);
        if (output is null) return list;
        foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            if (!line.Contains("VGA", StringComparison.Ordinal) && !line.Contains("3D controller", StringComparison.Ordinal) && !line.Contains("Display controller", StringComparison.Ordinal))
                continue;
            var quoted = line.Split('"').Where((_, i) => i % 2 == 1).ToArray();
            var name = quoted.Length >= 3 ? $"{quoted[1]} {quoted[2]}" : line;
            list.Add(new Dictionary<string, object?> { ["name"] = name.Trim() });
        }
        return list;
    }

    private static List<Dictionary<string, object?>> CollectRamModules(out int? slots)
    {
        slots = null;
        var modules = new List<Dictionary<string, object?>>();
        var output = Shell.Output("dmidecode", "-t 17", timeoutSeconds: 15);
        if (output is null) return modules;
        var blocks = output.Split("Memory Device", StringSplitOptions.RemoveEmptyEntries).Skip(1).ToList();
        slots = blocks.Count > 0 ? blocks.Count : null;
        foreach (var block in blocks)
        {
            var fields = block.Split('\n')
                .Select(l => l.Trim())
                .Where(l => l.Contains(':'))
                .Select(l => l.Split(':', 2))
                .GroupBy(p => p[0].Trim())
                .ToDictionary(g => g.Key, g => g.First()[1].Trim(), StringComparer.Ordinal);
            var sizeText = fields.GetValueOrDefault("Size") ?? "";
            if (sizeText.StartsWith("No Module", StringComparison.OrdinalIgnoreCase)) continue;
            var parts = sizeText.Split(' ');
            var amount = ParseDouble(parts.ElementAtOrDefault(0));
            if (amount is null) continue;
            var gb = parts.ElementAtOrDefault(1)?.ToUpperInvariant() switch
            {
                "MB" => amount / 1024d,
                "TB" => amount * 1024d,
                _ => amount
            };
            modules.Add(new Dictionary<string, object?>
            {
                ["capacityGB"] = Math.Round(gb!.Value, 1),
                ["speedMHz"] = ParseLong(fields.GetValueOrDefault("Speed")?.Split(' ')[0]),
                ["manufacturer"] = Clean(fields.GetValueOrDefault("Manufacturer")),
                ["partNumber"] = Clean(fields.GetValueOrDefault("Part Number")),
                ["bank"] = fields.GetValueOrDefault("Bank Locator"),
                ["locator"] = fields.GetValueOrDefault("Locator"),
                ["memoryTypeName"] = fields.GetValueOrDefault("Type")
            });
        }
        return modules;
    }

    private static List<Dictionary<string, object?>> CollectEncryptedVolumes()
    {
        var volumes = new List<Dictionary<string, object?>>();
        var json = Shell.Output("lsblk", "-J -o NAME,TYPE,FSTYPE,MOUNTPOINT", timeoutSeconds: 15);
        if (json is null) return volumes;
        try
        {
            using var doc = JsonDocument.Parse(json);
            void Walk(JsonElement dev, bool underCrypt)
            {
                var type = Str(dev, "type");
                var crypt = underCrypt || type == "crypt";
                var mount = Str(dev, "mountpoint");
                if (!string.IsNullOrEmpty(mount) && mount != "[SWAP]" && (mount == "/" || mount.StartsWith("/home", StringComparison.Ordinal)
                        || mount.StartsWith("/var", StringComparison.Ordinal) || mount.StartsWith("/srv", StringComparison.Ordinal) || mount.StartsWith("/data", StringComparison.Ordinal)))
                {
                    volumes.Add(new Dictionary<string, object?>
                    {
                        ["mountPoint"] = mount,
                        ["deviceId"] = Str(dev, "name"),
                        ["protection"] = crypt ? "On" : "Off",
                        ["encryption"] = crypt ? "LUKS" : "-"
                    });
                }
                if (dev.TryGetProperty("children", out var children))
                    foreach (var child in children.EnumerateArray()) Walk(child, crypt);
            }
            foreach (var dev in doc.RootElement.GetProperty("blockdevices").EnumerateArray()) Walk(dev, false);
        }
        catch { /* ignore */ }
        return volumes.GroupBy(v => v["mountPoint"] as string).Select(g => g.First()).ToList();
    }

    private static Dictionary<string, object?>? DetectAntivirus()
    {
        var candidates = new (string unit, string product)[]
        {
            ("mdatp", "Microsoft Defender for Endpoint"),
            ("bdsec", "Bitdefender GravityZone"),
            ("falcon-sensor", "CrowdStrike Falcon"),
            ("sentinelone", "SentinelOne"),
            ("clamav-daemon", "ClamAV"),
            ("clamd@scan", "ClamAV"),
            ("eset_rtp", "ESET"),
            ("wazuh-agent", "Wazuh")
        };
        foreach (var (unit, product) in candidates)
        {
            var state = Shell.Output("systemctl", $"is-active {unit}", timeoutSeconds: 5, anyExitCode: true)?.Trim();
            if (state is "active" or "activating")
                return new Dictionary<string, object?> { ["name"] = product, ["enabled"] = true, ["realTimeProtection"] = true };
        }
        return null;
    }

    private static Dictionary<string, string> ParseUnitFileStates()
    {
        var dict = new Dictionary<string, string>(StringComparer.Ordinal);
        var output = Shell.Output("systemctl", "list-unit-files --type=service --no-legend --no-pager", timeoutSeconds: 20) ?? "";
        foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (f.Length >= 2) dict[f[0]] = f[1];
        }
        return dict;
    }

    protected override string? DefaultGatewayFor(string interfaceName)
    {
        // /proc/net/route: Iface Destination Gateway … (hex, little-endian)
        foreach (var line in (Shell.ReadFile("/proc/net/route") ?? "").Split('\n').Skip(1))
        {
            var f = line.Split('\t', StringSplitOptions.RemoveEmptyEntries);
            if (f.Length < 3 || f[0] != interfaceName || f[1] != "00000000") continue;
            if (!uint.TryParse(f[2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var gw) || gw == 0) continue;
            var bytes = BitConverter.GetBytes(gw);
            return string.Join('.', bytes);
        }
        return null;
    }

    private static string? Str(JsonElement el, string prop) =>
        el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
