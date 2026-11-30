using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace VeritasAgent.Platform;

/// <summary>macOS inventory from sysctl, sw_vers, ioreg, system_profiler and softwareupdate.</summary>
internal sealed partial class MacInventoryCollector : UnixInventoryCollectorBase
{
    private const int SoftwareLimit = 2000;

    public MacInventoryCollector(IMachineIdentity identity) : base(identity) { }

    protected override void CollectOs(Dictionary<string, object?> inv, bool full)
    {
        var product = Shell.Output("sw_vers", "-productName")?.Trim() ?? "macOS";
        var version = Shell.Output("sw_vers", "-productVersion")?.Trim();
        var build = Shell.Output("sw_vers", "-buildVersion")?.Trim();
        var name = $"{product} {version} {MarketingName(version)}".Replace("  ", " ").Trim();
        inv["os"] = new Dictionary<string, object?>
        {
            ["name"] = name,
            ["family"] = "macos",
            ["version"] = version,
            ["build"] = build,
            ["kernel"] = Sysctl("kern.osrelease"),
            ["arch"] = AgentInfo.Arch,
            ["lastBoot"] = BootTimeUtc()?.ToString("o")
        };
        inv["systeme"] = name;
    }

    protected override void CollectDomain(Dictionary<string, object?> inv, bool full)
    {
        // Active Directory binding (dsconfigad) — Jamf/Intune-managed Macs are usually not bound.
        var ad = Shell.Output("dsconfigad", "-show", timeoutSeconds: 10);
        string? domain = null;
        if (ad is not null)
        {
            var line = ad.Split('\n').FirstOrDefault(l => l.TrimStart().StartsWith("Active Directory Domain", StringComparison.Ordinal));
            if (line is not null) domain = line[(line.IndexOf('=') + 1)..].Trim();
        }
        var joined = !string.IsNullOrWhiteSpace(domain);
        inv["domain"] = new Dictionary<string, object?>
        {
            ["joined"] = joined,
            ["name"] = joined ? domain : null,
            ["workgroup"] = null,
            ["mdmEnrolled"] = MdmEnrolled()
        };
        if (joined) inv["domaine"] = domain;
    }

    protected override void CollectSession(Dictionary<string, object?> inv, bool full)
    {
        // Owner of /dev/console = user at the login window session.
        var console = Shell.Output("stat", "-f %Su /dev/console", timeoutSeconds: 5)?.Trim();
        base.CollectSession(inv, full);
        if (!string.IsNullOrWhiteSpace(console) && console != "root")
        {
            inv["loggedUser"] = console;
            if (inv["session"] is Dictionary<string, object?> session) session["user"] = console;
        }
    }

    protected override void CollectChassis(Dictionary<string, object?> inv, bool full)
    {
        var ioreg = Shell.Output("ioreg", "-rd1 -c IOPlatformExpertDevice") ?? "";
        var serial = IoregValue(ioreg, "IOPlatformSerialNumber");
        var modelId = Sysctl("hw.model"); // MacBookPro18,3 / Mac14,2
        string? marketing = null;
        if (full)
        {
            var hw = SystemProfilerJson("SPHardwareDataType", 30);
            var item = hw?.RootElement.GetProperty("SPHardwareDataType").EnumerateArray().FirstOrDefault();
            if (item is { ValueKind: JsonValueKind.Object } el)
            {
                marketing = Str(el, "machine_name");
                serial ??= Str(el, "serial_number");
            }
        }
        var model = marketing is null ? modelId : $"{marketing} ({modelId})";
        var types = (modelId ?? "").Contains("Book", StringComparison.OrdinalIgnoreCase) ? new[] { 10 } : Array.Empty<int>();
        ApplyChassis(inv, "Apple", model, serial, types);
        if (inv.ContainsKey("computerType") is false && modelId is not null)
        {
            var type = MapComputerType(types, marketing ?? modelId);
            if (type is not null) { inv["computerType"] = type; inv["type"] = type; }
        }
    }

    protected override void CollectHardware(Dictionary<string, object?> inv, bool full)
    {
        var cpu = Sysctl("machdep.cpu.brand_string");
        var memBytes = ParseLong(Sysctl("hw.memsize"));
        var ramGb = memBytes is null ? (double?)null : Math.Round(memBytes.Value / 1024d / 1024d / 1024d, 1);
        var freq = ParseLong(Sysctl("hw.cpufrequency_max"));
        var hardware = new Dictionary<string, object?>
        {
            ["cpu"] = cpu,
            ["cores"] = ParseLong(Sysctl("hw.physicalcpu")) ?? Environment.ProcessorCount,
            ["logicalProcessors"] = ParseLong(Sysctl("hw.logicalcpu")) ?? Environment.ProcessorCount,
            ["performanceCores"] = ParseLong(Sysctl("hw.perflevel0.physicalcpu")),
            ["efficiencyCores"] = ParseLong(Sysctl("hw.perflevel1.physicalcpu")),
            ["maxClockMHz"] = freq is > 0 ? freq / 1_000_000 : null,
            ["ramGB"] = ramGb,
            ["disks"] = CollectMountedDisks(d =>
                d.Name == "/" || d.Name == "/System/Volumes/Data"
                || (d.Name.StartsWith("/Volumes/", StringComparison.Ordinal) && d.DriveFormat is "apfs" or "hfs" or "exfat" or "msdos" or "ntfs"))
        };
        if (full)
        {
            hardware["physicalDisks"] = CollectStorageDevices();
            hardware["gpus"] = CollectGpus();
            hardware["ramModules"] = Array.Empty<object>(); // soldered on Apple silicon
            hardware["ramSlotCount"] = 1;
        }
        inv["hardware"] = hardware;
        if (cpu is not null) inv["processeur"] = cpu;
        if (ramGb is not null) inv["memoire"] = $"{ramGb} GB";
    }

    protected override void CollectUpdates(Dictionary<string, object?> inv, bool full)
    {
        var updates = new Dictionary<string, object?> { ["packageManager"] = "softwareupdate" };
        if (full)
        {
            // Network round-trip to Apple: full sync only.
            var result = Shell.Run("softwareupdate", "--list --no-scan", timeoutSeconds: 60);
            if (result is null || (result.ExitCode != 0 && !result.Stdout.Contains("Label", StringComparison.Ordinal)))
                result = Shell.Run("softwareupdate", "--list", timeoutSeconds: 240);
            if (result is not null)
            {
                var items = new List<Dictionary<string, object?>>();
                var text = result.Stdout + "\n" + result.Stderr;
                var restart = false;
                foreach (Match m in SoftwareUpdateRegex().Matches(text))
                {
                    var label = m.Groups["label"].Value.Trim();
                    var details = m.Groups["details"].Value;
                    var needsRestart = details.Contains("restart", StringComparison.OrdinalIgnoreCase);
                    restart |= needsRestart;
                    var title = TitleRegex().Match(details) is { Success: true } t ? t.Groups[1].Value.Trim() : label;
                    var version = VersionRegex().Match(details) is { Success: true } v ? v.Groups[1].Value.Trim() : null;
                    var isSecurity = label.Contains("Security", StringComparison.OrdinalIgnoreCase)
                                     || label.Contains("Rapid Security", StringComparison.OrdinalIgnoreCase)
                                     || title.StartsWith("macOS", StringComparison.Ordinal);
                    items.Add(new Dictionary<string, object?>
                    {
                        ["title"] = version is null ? title : $"{title} {version}",
                        ["label"] = label,
                        ["kb"] = null,
                        ["severity"] = isSecurity ? "security" : null,
                        ["category"] = title.StartsWith("macOS", StringComparison.Ordinal) ? "OS" : "Application",
                        ["rebootLikely"] = needsRestart
                    });
                }
                updates["pending"] = items.Count > 0;
                updates["pendingItems"] = items;
                updates["pendingCount"] = items.Count;
                updates["driverItems"] = Array.Empty<object>();
                updates["driverCount"] = 0;
                updates["rebootRequired"] = false;
                updates["restartAfterUpdates"] = restart;
                updates["lastScanAt"] = DateTime.UtcNow.ToString("o");
            }
            else
            {
                updates["scanError"] = "softwareupdate timed out";
            }
        }
        inv["updates"] = updates;
    }

    protected override void CollectPerformance(Dictionary<string, object?> inv, bool full)
    {
        double? cpu = null;
        // Two samples one second apart; the first one is the average since boot.
        var top = Shell.Output("top", "-l 2 -n 0 -s 1", timeoutSeconds: 10);
        if (top is not null)
        {
            var last = top.Split('\n').LastOrDefault(l => l.StartsWith("CPU usage:", StringComparison.Ordinal));
            if (last is not null && IdleRegex().Match(last) is { Success: true } m && ParseDouble(m.Groups[1].Value) is double idle)
                cpu = Math.Round(Math.Clamp(100 - idle, 0, 100), 1);
        }

        double? ramTotal = null, ramUsed = null, ramFree = null, ramPct = null;
        var memBytes = ParseLong(Sysctl("hw.memsize"));
        var vmStat = Shell.Output("vm_stat", timeoutSeconds: 5);
        if (memBytes is > 0 && vmStat is not null)
        {
            var pageSize = PageSizeRegex().Match(vmStat) is { Success: true } ps && long.TryParse(ps.Groups[1].Value, out var p) ? p : 4096;
            long Pages(string key)
            {
                var line = vmStat.Split('\n').FirstOrDefault(l => l.StartsWith(key, StringComparison.Ordinal));
                return line is null ? 0 : ParseLong(line[(line.IndexOf(':') + 1)..].Trim().TrimEnd('.')) ?? 0;
            }
            // Activity Monitor's "Memory used" = app (active+inactive−purgeable−file-backed) + wired + compressed;
            // active + wired + compressed is a close, stable approximation.
            var used = (Pages("Pages active") + Pages("Pages wired down") + Pages("Pages occupied by compressor")) * pageSize;
            ramTotal = Math.Round(memBytes.Value / 1024d / 1024d / 1024d, 1);
            ramUsed = Math.Round(used / 1024d / 1024d / 1024d, 1);
            ramFree = Math.Round(Math.Max(0, memBytes.Value - used) / 1024d / 1024d / 1024d, 1);
            ramPct = Math.Round(Math.Clamp(used * 100d / memBytes.Value, 0, 100), 1);
        }

        var boot = BootTimeUtc();
        var load = Sysctl("vm.loadavg")?.Trim('{', '}', ' ').Split(' ', StringSplitOptions.RemoveEmptyEntries);
        inv["performance"] = new Dictionary<string, object?>
        {
            ["cpuUsagePct"] = cpu,
            ["ramUsagePct"] = ramPct,
            ["ramTotalGB"] = ramTotal,
            ["ramUsedGB"] = ramUsed,
            ["ramFreeGB"] = ramFree,
            ["uptimeSeconds"] = boot is null ? null : (int)Math.Max(0, (DateTime.UtcNow - boot.Value).TotalSeconds),
            ["processCount"] = SafeProcessCount(),
            ["loadAverage1"] = load is { Length: >= 3 } ? ParseDouble(load[0]) : null,
            ["loadAverage5"] = load is { Length: >= 3 } ? ParseDouble(load[1]) : null,
            ["loadAverage15"] = load is { Length: >= 3 } ? ParseDouble(load[2]) : null
        };
    }

    protected override void CollectSensors(Dictionary<string, object?> inv, bool full)
    {
        var sensors = new List<Dictionary<string, object?>>();
        var batt = Shell.Output("pmset", "-g batt", timeoutSeconds: 5);
        if (batt is not null && BatteryRegex().Match(batt) is { Success: true } m)
        {
            sensors.Add(new Dictionary<string, object?>
            {
                ["name"] = "Battery",
                ["type"] = "battery",
                ["value"] = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture),
                ["unit"] = "%",
                ["status"] = m.Groups[2].Value.Trim()
            });
        }
        if (full && Shell.Output("ioreg", "-rn AppleSmartBattery", timeoutSeconds: 10) is { } smart)
        {
            var cycles = IoregNumber(smart, "CycleCount");
            var design = IoregNumber(smart, "DesignCapacity");
            var max = IoregNumber(smart, "AppleRawMaxCapacity") ?? IoregNumber(smart, "MaxCapacity");
            if (cycles is not null)
                sensors.Add(new Dictionary<string, object?> { ["name"] = "Battery cycles", ["type"] = "battery-cycles", ["value"] = cycles, ["unit"] = "" });
            if (design is > 0 && max is > 100)
                sensors.Add(new Dictionary<string, object?>
                {
                    ["name"] = "Battery health", ["type"] = "battery-health",
                    ["value"] = Math.Round(max.Value * 100d / design.Value, 0), ["unit"] = "%"
                });
        }
        inv["sensors"] = sensors;
    }

    protected override void CollectSecurity(Dictionary<string, object?> inv, bool full)
    {
        var fw = Shell.Output("socketfilterfw", "--getglobalstate", timeoutSeconds: 5);
        bool? firewall = fw is null ? null : fw.Contains("enabled", StringComparison.OrdinalIgnoreCase) || fw.Contains("State = 1", StringComparison.Ordinal);
        var fileVault = Shell.Output("fdesetup", "status", timeoutSeconds: 10);
        var fvOn = fileVault?.Contains("FileVault is On", StringComparison.OrdinalIgnoreCase) == true;
        var sip = Shell.Output("csrutil", "status", timeoutSeconds: 5);
        var gatekeeper = Shell.Output("spctl", "--status", timeoutSeconds: 5, anyExitCode: true);

        inv["security"] = new Dictionary<string, object?>
        {
            ["firewall"] = firewall,
            ["firewallProduct"] = "macOS Application Firewall",
            ["bitlocker"] = fvOn,
            ["bitLocker"] = new List<Dictionary<string, object?>>
            {
                new()
                {
                    ["mountPoint"] = "/",
                    ["protection"] = fileVault is null ? "Unknown" : fvOn ? "On" : "Off",
                    ["encryption"] = fvOn ? "FileVault" : "-"
                }
            },
            ["diskEncryption"] = fvOn ? "FileVault" : null,
            ["fileVault"] = fileVault is null ? null : fvOn,
            ["sip"] = sip is null ? null : sip.Contains("enabled", StringComparison.OrdinalIgnoreCase),
            ["gatekeeper"] = gatekeeper is null ? null : gatekeeper.Contains("enabled", StringComparison.OrdinalIgnoreCase),
            ["defenderRealtime"] = null
        };
    }

    protected override void CollectServices(Dictionary<string, object?> inv)
    {
        // Third-party launch daemons are what an MSP cares about (security agents, backup, VPN).
        var output = Shell.Output("launchctl", "list", timeoutSeconds: 10);
        if (output is null) return;
        var services = new List<Dictionary<string, object?>>();
        foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1))
        {
            var f = line.Split('\t');
            if (f.Length < 3) continue;
            var label = f[2].Trim();
            if (label.StartsWith("com.apple.", StringComparison.Ordinal) || label.StartsWith("application.", StringComparison.Ordinal)) continue;
            var running = f[0].Trim() != "-";
            services.Add(new Dictionary<string, object?>
            {
                ["name"] = label,
                ["displayName"] = label,
                ["state"] = running ? "Running" : "Stopped",
                ["status"] = running ? "running" : "stopped",
                ["lastExitCode"] = f[1].Trim()
            });
            if (services.Count >= 150) break;
        }
        inv["services"] = services;
    }

    protected override void CollectPeripherals(Dictionary<string, object?> inv)
    {
        var monitors = new List<Dictionary<string, object?>>();
        var displays = SystemProfilerJson("SPDisplaysDataType", 30);
        if (displays is not null)
        {
            foreach (var gpu in displays.RootElement.GetProperty("SPDisplaysDataType").EnumerateArray())
            {
                if (!gpu.TryGetProperty("spdisplays_ndrvs", out var list)) continue;
                foreach (var screen in list.EnumerateArray())
                    monitors.Add(new Dictionary<string, object?>
                    {
                        ["name"] = Str(screen, "_name"),
                        ["resolution"] = Str(screen, "_spdisplays_resolution") ?? Str(screen, "spdisplays_resolution")
                    });
            }
        }
        inv["peripherals"] = new Dictionary<string, object?> { ["monitors"] = monitors, ["usb"] = Array.Empty<object>() };
    }

    protected override void CollectSoftware(Dictionary<string, object?> inv)
    {
        var apps = new List<Dictionary<string, object?>>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var doc = SystemProfilerJson("SPApplicationsDataType", 180);
        if (doc is not null)
        {
            foreach (var app in doc.RootElement.GetProperty("SPApplicationsDataType").EnumerateArray())
            {
                if (apps.Count >= SoftwareLimit) break;
                var name = Str(app, "_name");
                var path = Str(app, "path") ?? "";
                if (string.IsNullOrWhiteSpace(name)) continue;
                // Skip OS-bundled apps and helper apps nested inside other bundles.
                if (path.StartsWith("/System/", StringComparison.Ordinal) || path.Contains(".app/", StringComparison.Ordinal)) continue;
                var version = Str(app, "version");
                if (!seen.Add($"{name}|{version}")) continue;
                var signer = app.TryGetProperty("signed_by", out var s) && s.ValueKind == JsonValueKind.Array
                    ? s.EnumerateArray().Select(x => x.GetString()).FirstOrDefault()
                    : null;
                apps.Add(new Dictionary<string, object?>
                {
                    ["name"] = name,
                    ["version"] = version,
                    ["publisher"] = CleanSigner(signer) ?? Str(app, "obtained_from"),
                    ["installDate"] = Str(app, "lastModified"),
                    ["source"] = Str(app, "obtained_from") == "mac_app_store" ? "app-store" : "app",
                    ["path"] = path
                });
            }
        }

        if (Shell.Has("brew") && Shell.Output("brew", "list --versions", timeoutSeconds: 60) is { } brew)
        {
            foreach (var line in brew.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                var f = line.Split(' ', 2);
                if (apps.Count < SoftwareLimit && seen.Add($"{f[0]}|brew"))
                    apps.Add(new Dictionary<string, object?> { ["name"] = f[0], ["version"] = f.ElementAtOrDefault(1), ["source"] = "homebrew" });
            }
        }

        inv["software"] = apps.OrderBy(a => a["name"] as string, StringComparer.OrdinalIgnoreCase).ToList();
        inv["softwareCount"] = apps.Count;
    }

    // ---------- helpers ----------

    private static string? Sysctl(string key) => Shell.Output("sysctl", $"-n {key}", timeoutSeconds: 5)?.Trim() is { Length: > 0 } v ? v : null;

    private static DateTime? BootTimeUtc()
    {
        var raw = Sysctl("kern.boottime"); // { sec = 1700000000, usec = 0 } ...
        return raw is not null && BootSecRegex().Match(raw) is { Success: true } m && long.TryParse(m.Groups[1].Value, out var sec)
            ? DateTimeOffset.FromUnixTimeSeconds(sec).UtcDateTime
            : null;
    }

    private static bool? MdmEnrolled()
    {
        var output = Shell.Output("profiles", "status -type enrollment", timeoutSeconds: 10);
        if (output is null) return null;
        return output.Contains("MDM enrollment: Yes", StringComparison.OrdinalIgnoreCase);
    }

    private static JsonDocument? SystemProfilerJson(string dataType, int timeoutSeconds)
    {
        var json = Shell.Output("system_profiler", $"{dataType} -json -detailLevel mini", timeoutSeconds);
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonDocument.Parse(json); } catch { return null; }
    }

    private static List<Dictionary<string, object?>> CollectStorageDevices()
    {
        var list = new List<Dictionary<string, object?>>();
        var doc = SystemProfilerJson("SPStorageDataType", 30);
        if (doc is null) return list;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var vol in doc.RootElement.GetProperty("SPStorageDataType").EnumerateArray())
        {
            if (!vol.TryGetProperty("physical_drive", out var drive)) continue;
            var name = Str(drive, "device_name") ?? "Disk";
            if (!seen.Add(name)) continue;
            list.Add(new Dictionary<string, object?>
            {
                ["model"] = name,
                ["sizeGB"] = vol.TryGetProperty("size_in_bytes", out var size) && size.TryGetInt64(out var bytes) ? BytesToGb(bytes) : null,
                ["interface"] = Str(drive, "protocol"),
                ["mediaType"] = Str(drive, "medium_type")?.ToUpperInvariant() == "SSD" ? "SSD" : Str(drive, "medium_type"),
                ["status"] = Str(drive, "smart_status") ?? "OK"
            });
        }
        return list;
    }

    private static List<Dictionary<string, object?>> CollectGpus()
    {
        var list = new List<Dictionary<string, object?>>();
        var doc = SystemProfilerJson("SPDisplaysDataType", 30);
        if (doc is null) return list;
        foreach (var gpu in doc.RootElement.GetProperty("SPDisplaysDataType").EnumerateArray())
        {
            list.Add(new Dictionary<string, object?>
            {
                ["name"] = Str(gpu, "sppci_model") ?? Str(gpu, "_name"),
                ["cores"] = Str(gpu, "sppci_cores"),
                ["ramMB"] = null
            });
        }
        return list;
    }

    private static string? IoregValue(string ioreg, string key)
    {
        var m = Regex.Match(ioreg, $"\"{Regex.Escape(key)}\"\\s*=\\s*\"([^\"]*)\"");
        return m.Success ? m.Groups[1].Value : null;
    }

    private static long? IoregNumber(string ioreg, string key)
    {
        var m = Regex.Match(ioreg, $"\"{Regex.Escape(key)}\"\\s*=\\s*(\\d+)");
        return m.Success && long.TryParse(m.Groups[1].Value, out var n) ? n : null;
    }

    private static string? CleanSigner(string? signer)
    {
        if (string.IsNullOrWhiteSpace(signer)) return null;
        // "Developer ID Application: Google LLC (EQHXZ8M8AV)" → "Google LLC"
        var s = signer;
        var colon = s.IndexOf(':');
        if (colon >= 0) s = s[(colon + 1)..];
        var paren = s.LastIndexOf('(');
        if (paren > 0) s = s[..paren];
        s = s.Trim();
        return s is "Apple Mac OS Application Signing" or "Software Signing" ? "Apple" : s;
    }

    private static int SafeProcessCount()
    {
        try { return System.Diagnostics.Process.GetProcesses().Length; } catch { return 0; }
    }

    private static string MarketingName(string? version)
    {
        var major = version?.Split('.')[0];
        return major switch
        {
            "26" => "Tahoe",
            "15" => "Sequoia",
            "14" => "Sonoma",
            "13" => "Ventura",
            "12" => "Monterey",
            "11" => "Big Sur",
            _ => ""
        };
    }

    private static string? Str(JsonElement el, string prop) =>
        el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    [GeneratedRegex(@"\*\s*Label:\s*(?<label>[^\n]+)\n(?<details>[^\n]*)")]
    private static partial Regex SoftwareUpdateRegex();

    [GeneratedRegex(@"Title:\s*([^,]+)")]
    private static partial Regex TitleRegex();

    [GeneratedRegex(@"Version:\s*([^,]+)")]
    private static partial Regex VersionRegex();

    [GeneratedRegex(@"([\d.]+)%\s*idle")]
    private static partial Regex IdleRegex();

    [GeneratedRegex(@"page size of (\d+) bytes")]
    private static partial Regex PageSizeRegex();

    [GeneratedRegex(@"(\d+)%;\s*([^;]+);")]
    private static partial Regex BatteryRegex();

    [GeneratedRegex(@"sec\s*=\s*(\d+)")]
    private static partial Regex BootSecRegex();
}
