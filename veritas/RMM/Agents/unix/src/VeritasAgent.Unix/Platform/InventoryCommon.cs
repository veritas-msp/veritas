using System.Globalization;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace VeritasAgent.Platform;

/// <summary>
/// Shared pieces of the Linux and macOS collectors. Every key mirrors what the Windows agent
/// sends so the server, alerts and UI read all platforms the same way.
/// </summary>
internal abstract class UnixInventoryCollectorBase : IInventoryCollector
{
    private static readonly HashSet<string> LightCollectors = new(StringComparer.OrdinalIgnoreCase)
    {
        "os", "domain", "session", "network", "hardware", "chassis", "updates", "performance", "sensors", "security"
    };

    protected readonly IMachineIdentity Identity;

    protected UnixInventoryCollectorBase(IMachineIdentity identity)
    {
        Identity = identity;
    }

    public Dictionary<string, object?> Collect(IReadOnlyDictionary<string, bool> collectors, string mode)
    {
        var isFull = string.Equals(mode, "full", StringComparison.OrdinalIgnoreCase);
        var inventory = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase)
        {
            ["machineId"] = Identity.GetMachineId(),
            ["hostname"] = Identity.GetHostname(),
            ["inventoryMode"] = isFull ? "full" : "light",
            ["collectedAt"] = DateTime.UtcNow.ToString("o"),
            ["agentVersion"] = AgentInfo.Version,
            ["platform"] = AgentInfo.Platform,
            ["arch"] = AgentInfo.Arch
        };

        bool Include(string key)
        {
            var enabled = collectors.TryGetValue(key, out var on) ? on : key != "software";
            if (!enabled) return false;
            return isFull || LightCollectors.Contains(key);
        }

        void Try(string key, Action<Dictionary<string, object?>, bool> collect)
        {
            if (!Include(key)) return;
            try { collect(inventory, isFull); }
            catch { /* one collector must never abort the inventory */ }
        }

        Try("os", CollectOs);
        Try("domain", CollectDomain);
        Try("session", CollectSession);
        Try("network", CollectNetwork);
        Try("chassis", CollectChassis);
        Try("hardware", CollectHardware);
        Try("updates", CollectUpdates);
        Try("performance", CollectPerformance);
        Try("sensors", CollectSensors);
        Try("security", CollectSecurity);
        Try("printers", (inv, _) => CollectPrinters(inv));
        Try("services", (inv, _) => CollectServices(inv));
        Try("peripherals", (inv, _) => CollectPeripherals(inv));
        Try("software", (inv, _) => CollectSoftware(inv));
        return inventory;
    }

    protected abstract void CollectOs(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectDomain(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectChassis(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectHardware(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectUpdates(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectPerformance(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectSensors(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectSecurity(Dictionary<string, object?> inv, bool full);
    protected abstract void CollectServices(Dictionary<string, object?> inv);
    protected abstract void CollectPeripherals(Dictionary<string, object?> inv);
    protected abstract void CollectSoftware(Dictionary<string, object?> inv);

    protected virtual void CollectSession(Dictionary<string, object?> inv, bool full)
    {
        var who = Shell.Output("who") ?? "";
        var users = who.Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault())
            .Where(u => !string.IsNullOrEmpty(u))
            .Distinct()
            .ToList();
        // Prefer the console / graphical session user.
        var console = who.Split('\n').FirstOrDefault(l => l.Contains(" console ") || l.Contains(" :0") || l.Contains(" tty7") || l.Contains(" seat0"));
        var user = console?.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? users.FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(user)) inv["loggedUser"] = user;
        inv["session"] = new Dictionary<string, object?> { ["user"] = user, ["users"] = users };
    }

    protected virtual void CollectNetwork(Dictionary<string, object?> inv, bool full)
    {
        var dns = ReadResolvConfServers();
        var adapters = new List<Dictionary<string, object?>>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            if (nic.OperationalStatus != OperationalStatus.Up) continue;
            var name = nic.Name;
            if (name.StartsWith("docker", StringComparison.Ordinal) || name.StartsWith("veth", StringComparison.Ordinal)
                || name.StartsWith("br-", StringComparison.Ordinal) || name.StartsWith("virbr", StringComparison.Ordinal)
                || name.StartsWith("utun", StringComparison.Ordinal) || name.StartsWith("awdl", StringComparison.Ordinal)
                || name.StartsWith("llw", StringComparison.Ordinal) || name.StartsWith("anpi", StringComparison.Ordinal))
                continue;
            IPInterfaceProperties props;
            try { props = nic.GetIPProperties(); } catch { continue; }
            var ipv4 = props.UnicastAddresses
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
                .Select(a => a.Address.ToString())
                .ToList();
            if (ipv4.Count == 0) continue;
            string? gateway = null;
            try
            {
                gateway = props.GatewayAddresses
                    .Select(g => g.Address)
                    .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !a.Equals(System.Net.IPAddress.Any))
                    ?.ToString();
            }
            catch { /* not supported on every platform */ }
            gateway ??= DefaultGatewayFor(name);

            adapters.Add(new Dictionary<string, object?>
            {
                ["description"] = name,
                ["ip"] = string.Join(", ", ipv4),
                ["mac"] = FormatMac(nic.GetPhysicalAddress()),
                ["gateway"] = gateway ?? "",
                ["dhcp"] = null,
                ["dns"] = string.Join(", ", dns),
                ["speedMbps"] = SafeSpeed(nic)
            });
        }

        var primary = adapters.FirstOrDefault(a => !string.IsNullOrEmpty(a["gateway"] as string)) ?? adapters.FirstOrDefault();
        if (primary is null) return;
        var ip = ((primary["ip"] as string) ?? "").Split(',')[0].Trim();
        var network = new Dictionary<string, object?>
        {
            ["ip"] = ip,
            ["mac"] = primary["mac"],
            ["dns"] = primary["dns"],
            ["gateway"] = primary["gateway"],
            ["dhcp"] = null,
            ["interface"] = primary["description"]
        };
        if (full) network["adapters"] = adapters;
        inv["network"] = network;
        inv["ip"] = ip;
        inv["mac"] = primary["mac"];
    }

    protected virtual string? DefaultGatewayFor(string interfaceName) => null;

    protected virtual void CollectPrinters(Dictionary<string, object?> inv)
    {
        var output = Shell.Output("lpstat", "-p -d", anyExitCode: true);
        if (output is null) return;
        string? defaultPrinter = null;
        var printers = new List<Dictionary<string, object?>>();
        foreach (var line in output.Split('\n'))
        {
            if (line.StartsWith("system default destination:", StringComparison.Ordinal))
                defaultPrinter = line[(line.IndexOf(':') + 1)..].Trim();
            else if (line.StartsWith("printer ", StringComparison.Ordinal))
            {
                var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length >= 2)
                    printers.Add(new Dictionary<string, object?>
                    {
                        ["name"] = parts[1],
                        ["status"] = line.Contains("disabled") ? "disabled" : line.Contains("idle") ? "idle" : "busy"
                    });
            }
        }
        foreach (var p in printers) p["default"] = string.Equals(p["name"] as string, defaultPrinter, StringComparison.Ordinal);
        inv["printers"] = printers;
    }

    // ---------- helpers ----------

    protected static List<string> ReadResolvConfServers()
    {
        var text = Shell.ReadFile("/etc/resolv.conf") ?? "";
        return text.Split('\n')
            .Select(l => l.Trim())
            .Where(l => l.StartsWith("nameserver", StringComparison.Ordinal))
            .Select(l => l["nameserver".Length..].Trim())
            .Where(s => s.Length > 0)
            .Distinct()
            .ToList();
    }

    protected static List<Dictionary<string, object?>> CollectMountedDisks(Func<DriveInfo, bool> keep)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var disks = new List<Dictionary<string, object?>>();
        foreach (var drive in DriveInfo.GetDrives())
        {
            try
            {
                if (!drive.IsReady || drive.TotalSize <= 0) continue;
                if (!keep(drive)) continue;
                // Same filesystem mounted twice (bind mounts, snaps): keep one.
                var key = $"{drive.TotalSize}|{drive.AvailableFreeSpace}|{drive.DriveFormat}";
                if (!seen.Add(key)) continue;
                disks.Add(new Dictionary<string, object?>
                {
                    ["drive"] = drive.Name,
                    ["device"] = drive.Name,
                    ["sizeGB"] = BytesToGb(drive.TotalSize),
                    ["freeGB"] = BytesToGb(drive.AvailableFreeSpace),
                    ["fileSystem"] = drive.DriveFormat,
                    ["volumeName"] = string.IsNullOrWhiteSpace(drive.VolumeLabel) || drive.VolumeLabel == drive.Name ? null : drive.VolumeLabel
                });
            }
            catch
            {
                // stale NFS mount etc.
            }
        }
        return disks.OrderBy(d => d["drive"] as string, StringComparer.Ordinal).ToList();
    }

    protected static string? MapComputerType(int[] chassisTypes, string? model)
    {
        foreach (var code in chassisTypes)
        {
            var mapped = code switch
            {
                3 or 4 or 5 or 6 or 7 or 15 or 16 => "desktop",
                8 or 9 or 10 or 14 or 31 or 32 => "laptop",
                11 or 30 => "tablet",
                13 => "all-in-one",
                24 or 35 or 36 => "mini-pc",
                _ => null
            };
            if (mapped is not null) return mapped;
        }
        if (string.IsNullOrWhiteSpace(model)) return null;
        var hint = model.ToLowerInvariant();
        if (hint.Contains("book") || hint.Contains("laptop") || hint.Contains("notebook") || hint.Contains("thinkpad")) return "laptop";
        if (hint.Contains("imac")) return "all-in-one";
        if (hint.Contains("macmini") || hint.Contains("mac mini") || hint.Contains("nuc")) return "mini-pc";
        if (hint.Contains("macpro") || hint.Contains("mac pro") || hint.Contains("macstudio") || hint.Contains("mac studio")) return "desktop";
        return null;
    }

    protected static void ApplyChassis(Dictionary<string, object?> inv, string? manufacturer, string? model, string? serial, int[] chassisTypes)
    {
        manufacturer = Clean(manufacturer);
        model = Clean(model);
        serial = Clean(serial);
        if (manufacturer is null && model is null && serial is null && chassisTypes.Length == 0) return;
        inv["chassis"] = new Dictionary<string, object?>
        {
            ["manufacturer"] = manufacturer,
            ["model"] = model,
            ["serialNumber"] = serial,
            ["chassisTypes"] = chassisTypes
        };
        if (manufacturer is not null)
        {
            inv["fabricant"] = manufacturer;
            inv["marque"] = manufacturer;
            inv["manufacturer"] = manufacturer;
        }
        if (model is not null)
        {
            inv["modele"] = model;
            inv["model"] = model;
        }
        if (serial is not null)
        {
            inv["numeroSerie"] = serial;
            inv["serial"] = serial;
        }
        var type = MapComputerType(chassisTypes, model);
        if (type is not null)
        {
            inv["computerType"] = type;
            inv["type"] = type;
        }
    }

    /// <summary>Drops SMBIOS placeholders ("To Be Filled By O.E.M.", "Default string", "0123456789"…).</summary>
    protected static string? Clean(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var v = value.Trim().Trim('\0').Trim();
        var lower = v.ToLowerInvariant();
        if (lower is "" or "none" or "n/a" or "na" or "default string" or "not specified" or "not applicable"
            or "system serial number" or "system product name" or "system manufacturer" or "0123456789" or "unknown"
            || lower.Contains("to be filled") || lower.Contains("o.e.m"))
            return null;
        return v;
    }

    protected static double? BytesToGb(long bytes) => bytes <= 0 ? null : Math.Round(bytes / 1024d / 1024d / 1024d, 1);

    protected static double? ParseDouble(string? value) =>
        double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : null;

    protected static long? ParseLong(string? value) =>
        long.TryParse(value?.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var l) ? l : null;

    private static string? FormatMac(PhysicalAddress address)
    {
        var bytes = address.GetAddressBytes();
        if (bytes.Length == 0 || bytes.All(b => b == 0)) return null;
        return string.Join(':', bytes.Select(b => b.ToString("X2")));
    }

    private static long? SafeSpeed(NetworkInterface nic)
    {
        try
        {
            var speed = nic.Speed;
            return speed > 0 ? speed / 1_000_000 : null;
        }
        catch
        {
            return null;
        }
    }
}
