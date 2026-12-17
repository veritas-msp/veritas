using System.Text;
using VeritasAgent.Models;
using VeritasAgent.Services;

namespace VeritasAgent.Platform;

/// <summary>
/// Remote actions on Linux (systemd + apt/dnf/zypper/pacman, snap) and macOS (launchd,
/// softwareupdate, Homebrew run as the user who owns it).
/// </summary>
internal sealed class UnixPlatformActions : IPlatformActions
{
    private static readonly Dictionary<string, string> AptEnv = new()
    {
        ["DEBIAN_FRONTEND"] = "noninteractive",
        ["NEEDRESTART_MODE"] = "a",
        ["LC_ALL"] = "C",
        ["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"
    };

    private static readonly string[] AptKeepConfig = ["-o", "Dpkg::Options::=--force-confdef", "-o", "Dpkg::Options::=--force-confold"];

    public IReadOnlyCollection<string> Shells { get; } = OperatingSystem.IsMacOS()
        ? ["zsh", "bash", "sh"]
        : File.Exists("/bin/zsh") || File.Exists("/usr/bin/zsh") ? ["bash", "sh", "zsh"] : ["bash", "sh"];

    public ScriptLaunch PrepareScript(string shell, string scriptPath)
    {
        var exe = Shell.Which(shell) ?? $"/bin/{shell}";
        return new ScriptLaunch(exe, [scriptPath]);
    }

    private static Task<ProcessOutcome> Run(string tool, IEnumerable<string> args, TimeSpan timeout, CancellationToken ct, IDictionary<string, string>? env = null)
    {
        var exe = Shell.Which(tool);
        if (exe is null) return Task.FromResult(new ProcessOutcome { StartError = $"{tool} not found" });
        return ProcessRunner.RunAsync(exe, args, timeout, ct, environment: env ?? AptEnv);
    }

    /// <summary>
    /// apt-get, repairing an interrupted dpkg first if needed (a reboot or a killed upgrade
    /// leaves "dpkg was interrupted" and every later apt command fails until someone fixes it).
    /// </summary>
    private static async Task<ProcessOutcome> AptGet(IEnumerable<string> args, TimeSpan timeout, CancellationToken ct)
    {
        var list = args.ToList();
        var outcome = await Run("apt-get", list, timeout, ct);
        if (outcome.ExitCode != 0 && outcome.Output.Contains("dpkg was interrupted", StringComparison.Ordinal))
        {
            var repair = await Run("dpkg", ["--configure", "-a", .. AptKeepConfig.Where(a => a != "-o").Select(a => a.Replace("Dpkg::Options::=", ""))], timeout, ct);
            var retry = await Run("apt-get", list, timeout, ct);
            return new ProcessOutcome
            {
                ExitCode = retry.ExitCode,
                TimedOut = retry.TimedOut,
                StartError = retry.StartError,
                Output = $"dpkg was interrupted: ran 'dpkg --configure -a' (exit {repair.ExitCode}) then retried.\n{repair.Output}\n{retry.Output}"
            };
        }
        return outcome;
    }

    // ---------- services ----------

    public async Task<JobResult> ListServicesAsync(CancellationToken ct)
    {
        if (OperatingSystem.IsMacOS())
        {
            var outcome = await Run("launchctl", ["list"], TimeSpan.FromSeconds(30), ct);
            if (outcome.ExitCode != 0) return JobResult.FromProcess(outcome, "launchctl list");
            var list = new List<Dictionary<string, object?>>();
            foreach (var line in outcome.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1))
            {
                var f = line.Split('\t');
                if (f.Length < 3) continue;
                var label = f[2].Trim();
                var running = f[0].Trim() != "-";
                list.Add(new Dictionary<string, object?>
                {
                    ["name"] = label,
                    ["displayName"] = label,
                    ["status"] = running ? "running" : "stopped",
                    ["startType"] = null,
                    ["lastExitCode"] = f[1].Trim(),
                    ["system"] = label.StartsWith("com.apple.", StringComparison.Ordinal)
                });
            }
            return JobResult.Ok(result: new Dictionary<string, object?>
            {
                ["services"] = list.OrderBy(s => (bool)s["system"]! ? 1 : 0).ThenBy(s => s["name"] as string).ToList()
            });
        }

        var units = await Run("systemctl", ["list-units", "--type=service", "--all", "--no-legend", "--no-pager", "--plain"], TimeSpan.FromSeconds(30), ct);
        if (units.ExitCode != 0) return JobResult.FromProcess(units, "systemctl list-units");
        var files = await Run("systemctl", ["list-unit-files", "--type=service", "--no-legend", "--no-pager"], TimeSpan.FromSeconds(30), ct);
        var startTypes = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var line in files.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (f.Length >= 2) startTypes[f[0]] = f[1];
        }
        var services = new List<Dictionary<string, object?>>();
        foreach (var line in units.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var parts = line.Split(' ', 5, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 4) continue;
            var unit = parts[0].TrimStart('●', ' ');
            if (!unit.EndsWith(".service", StringComparison.Ordinal) || parts[1] == "not-found") continue;
            var state = parts[3];
            services.Add(new Dictionary<string, object?>
            {
                ["name"] = unit[..^".service".Length],
                ["displayName"] = parts.Length > 4 ? parts[4].Trim() : unit,
                ["status"] = state == "running" ? "running" : parts[2] == "failed" ? "failed" : state == "exited" ? "exited" : "stopped",
                ["startType"] = startTypes.TryGetValue(unit, out var st) ? (st == "enabled" ? "auto" : st == "disabled" ? "disabled" : st) : null
            });
        }
        return JobResult.Ok(result: new Dictionary<string, object?>
        {
            ["services"] = services.OrderBy(s => s["name"] as string, StringComparer.OrdinalIgnoreCase).ToList()
        });
    }

    public async Task<JobResult> ControlServiceAsync(string name, string action, CancellationToken ct)
    {
        if ((name is "veritas-agent" or UnixPaths.LaunchdLabel) && action != "start")
            return JobResult.Fail("The Veritas agent cannot stop itself remotely");
        if (OperatingSystem.IsMacOS())
        {
            var target = $"system/{name}";
            var args = action switch
            {
                "stop" => new[] { "kill", "SIGTERM", target },
                "restart" => new[] { "kickstart", "-k", target },
                _ => new[] { "kickstart", target }
            };
            return JobResult.FromProcess(await Run("launchctl", args, TimeSpan.FromSeconds(60), ct), $"launchctl {args[0]}");
        }
        var outcome = await Run("systemctl", [action, name], TimeSpan.FromSeconds(90), ct);
        var result = JobResult.FromProcess(outcome, $"systemctl {action} {name}");
        var status = await Run("systemctl", ["is-active", name], TimeSpan.FromSeconds(10), ct);
        result.Output = $"{outcome.Output}{name}: {status.Output.Trim()}".Trim();
        return result;
    }

    // ---------- power ----------

    public async Task<JobResult> PowerAsync(string action, int delaySeconds, string? message, CancellationToken ct)
    {
        // shutdown counts in minutes.
        var minutes = (int)Math.Ceiling(Math.Clamp(delaySeconds, 0, 3600) / 60d);
        var when = minutes == 0 ? "now" : $"+{minutes}";
        var flag = action == "shutdown" ? "-h" : "-r";
        var text = string.IsNullOrWhiteSpace(message)
            ? (action == "shutdown" ? "Arrêt demandé par votre support informatique." : "Redémarrage demandé par votre support informatique.")
            : message;
        var args = OperatingSystem.IsMacOS() ? new List<string> { flag, when } : new List<string> { flag, when, text };
        if (minutes == 0)
        {
            // Let the result reach the server before the machine goes down.
            _ = Task.Run(async () =>
            {
                await Task.Delay(TimeSpan.FromSeconds(5));
                await Run("shutdown", args, TimeSpan.FromSeconds(30), CancellationToken.None);
            });
            return JobResult.Ok(action == "shutdown" ? "Shutting down now" : "Rebooting now");
        }
        var outcome = await Run("shutdown", args, TimeSpan.FromSeconds(30), ct);
        var result = JobResult.FromProcess(outcome, "shutdown");
        if (result.Status == "succeeded") result.Output = $"{(action == "shutdown" ? "Shutdown" : "Reboot")} in {minutes} min. {outcome.Output}".Trim();
        return result;
    }

    // ---------- OS updates ----------

    public async Task<JobResult> InstallUpdatesAsync(UpdateInstallRequest request, TimeSpan timeout, CancellationToken ct)
    {
        // Never install everything when specific updates were asked for.
        if (request.IsTargeted)
            return JobResult.Fail("Installing specific updates is only available on Windows for now");
        var scope = request.Scope;
        var reboot = request.Reboot;
        var log = new StringBuilder();
        JobResult result;
        if (OperatingSystem.IsMacOS())
        {
            // Recommended = security + system updates Apple flags as recommended. -R restarts when required.
            var args = new List<string> { "--install", scope == "all" ? "--all" : "--recommended", "--agree-to-license", "--verbose" };
            if (reboot == "if_required") args.Add("--restart");
            var outcome = await Run("softwareupdate", args, timeout, ct);
            result = JobResult.FromProcess(outcome, "softwareupdate");
            if (result.Status == "failed" && outcome.Output.Contains("authorization", StringComparison.OrdinalIgnoreCase))
                result.Error += " — on Apple silicon, macOS upgrades need a user's approval (use your MDM to push OS updates).";
            return result;
        }

        if (Shell.Has("apt-get"))
        {
            log.AppendLine("$ apt-get update");
            var update = await Run("apt-get", ["update", "-q"], TimeSpan.FromMinutes(10), ct);
            log.Append(update.Output);
            ProcessOutcome install;
            if (scope == "security")
            {
                var list = await Run("apt", ["list", "--upgradable"], TimeSpan.FromMinutes(2), ct);
                var packages = list.Output.Split('\n')
                    .Where(l => l.Contains('/') && l.Contains("-security", StringComparison.Ordinal))
                    .Select(l => l[..l.IndexOf('/')])
                    .Distinct()
                    .ToList();
                if (packages.Count == 0)
                    return JobResult.Ok(log + "No pending security update.", new Dictionary<string, object?> { ["installed"] = 0 });
                log.AppendLine($"$ apt-get install --only-upgrade ({packages.Count} security package(s))");
                install = await AptGet(["install", "-y", "-q", "--only-upgrade", .. AptKeepConfig, .. packages], timeout, ct);
            }
            else
            {
                log.AppendLine("$ apt-get upgrade --with-new-pkgs");
                install = await AptGet(["upgrade", "-y", "-q", "--with-new-pkgs", .. AptKeepConfig], timeout, ct);
            }
            log.Append(install.Output);
            result = JobResult.FromProcess(install, "apt-get");
        }
        else if (Shell.Has("dnf") || Shell.Has("yum"))
        {
            var tool = Shell.Has("dnf") ? "dnf" : "yum";
            var args = scope == "security" ? new[] { "-y", "upgrade", "--security" } : new[] { "-y", "upgrade" };
            log.AppendLine($"$ {tool} {string.Join(' ', args)}");
            var outcome = await Run(tool, args, timeout, ct);
            log.Append(outcome.Output);
            result = JobResult.FromProcess(outcome, tool);
        }
        else if (Shell.Has("zypper"))
        {
            var args = scope == "security" ? new[] { "-n", "patch", "--category", "security" } : new[] { "-n", "update" };
            var outcome = await Run("zypper", args, timeout, ct);
            log.Append(outcome.Output);
            // 102/103: done, reboot / package manager restart needed.
            result = JobResult.FromProcess(outcome, "zypper", 102, 103);
        }
        else if (Shell.Has("pacman"))
        {
            if (scope == "security")
                return JobResult.Fail("Arch Linux has no security-only channel: use « all updates ».");
            var outcome = await Run("pacman", ["-Syu", "--noconfirm"], timeout, ct);
            log.Append(outcome.Output);
            result = JobResult.FromProcess(outcome, "pacman");
        }
        else
        {
            return JobResult.Fail("No supported package manager (apt, dnf, yum, zypper, pacman)");
        }

        var rebootRequired = File.Exists("/var/run/reboot-required") || File.Exists("/run/reboot-required");
        if (!rebootRequired && Shell.Has("needs-restarting"))
            rebootRequired = (await Run("needs-restarting", ["-r"], TimeSpan.FromSeconds(60), ct)).ExitCode == 1;
        log.AppendLine(rebootRequired ? "A reboot is required to finish." : "No reboot required.");
        if (rebootRequired && reboot == "if_required" && result.Status == "succeeded")
        {
            await Run("shutdown", ["-r", "+5", "Redémarrage dans 5 minutes pour terminer les mises à jour (support informatique)."], TimeSpan.FromSeconds(30), ct);
            log.AppendLine("Reboot scheduled in 5 minutes.");
        }
        result.Output = log.ToString();
        result.Result = new Dictionary<string, object?> { ["rebootRequired"] = rebootRequired };
        return result;
    }

    // ---------- software ----------

    private static string? DetectManager(string? requested)
    {
        if (!string.IsNullOrEmpty(requested) && requested is "apt" or "dnf" or "yum" or "zypper" or "pacman" or "snap" or "brew")
            return requested;
        if (OperatingSystem.IsMacOS()) return BrewPath() is null ? null : "brew";
        return Shell.Has("apt-get") ? "apt" : Shell.Has("dnf") ? "dnf" : Shell.Has("yum") ? "yum"
            : Shell.Has("zypper") ? "zypper" : Shell.Has("pacman") ? "pacman" : null;
    }

    private static string? BrewPath() =>
        new[] { "/opt/homebrew/bin/brew", "/usr/local/bin/brew" }.FirstOrDefault(File.Exists);

    /// <summary>Homebrew refuses to run as root: run it as the account that owns the installation.</summary>
    private static async Task<ProcessOutcome> RunBrew(IEnumerable<string> args, TimeSpan timeout, CancellationToken ct)
    {
        var brew = BrewPath();
        if (brew is null) return new ProcessOutcome { StartError = "Homebrew is not installed on this Mac" };
        var owner = Shell.Output("stat", $"-f %Su \"{brew}\"", 5)?.Trim();
        if (string.IsNullOrEmpty(owner) || owner == "root") return new ProcessOutcome { StartError = "Cannot find the Homebrew owner" };
        var env = new Dictionary<string, string>
        {
            ["HOMEBREW_NO_AUTO_UPDATE"] = "1",
            ["HOMEBREW_NO_ANALYTICS"] = "1",
            ["NONINTERACTIVE"] = "1"
        };
        return await ProcessRunner.RunAsync("/usr/bin/sudo", ["-u", owner, "-H", "--", brew, .. args], timeout, ct, environment: env);
    }

    public async Task<JobResult> SearchSoftwareAsync(string query, CancellationToken ct)
    {
        var manager = DetectManager(null);
        var items = new List<Dictionary<string, object?>>();
        switch (manager)
        {
            case "brew":
            {
                var outcome = await RunBrew(["search", query], TimeSpan.FromSeconds(90), ct);
                if (outcome.StartError is not null) return JobResult.Fail(outcome.StartError);
                var kind = "formula";
                foreach (var line in outcome.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries))
                {
                    if (line.StartsWith("==> Formulae", StringComparison.Ordinal)) { kind = "formula"; continue; }
                    if (line.StartsWith("==> Casks", StringComparison.Ordinal)) { kind = "cask"; continue; }
                    if (line.StartsWith("==>", StringComparison.Ordinal)) continue;
                    items.Add(Package(line.Trim(), line.Trim(), null, kind == "cask" ? "Homebrew (app)" : "Homebrew", "brew"));
                }
                break;
            }
            case "apt":
            {
                var outcome = await Run("apt-cache", ["search", "--names-only", query], TimeSpan.FromSeconds(60), ct);
                foreach (var line in outcome.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Take(60))
                {
                    var dash = line.IndexOf(" - ", StringComparison.Ordinal);
                    if (dash <= 0) continue;
                    items.Add(Package(line[..dash], line[..dash], null, line[(dash + 3)..], "apt"));
                }
                break;
            }
            case "dnf" or "yum":
            {
                var outcome = await Run(manager, ["-q", "search", query], TimeSpan.FromSeconds(120), ct);
                foreach (var line in outcome.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Take(60))
                {
                    var sep = line.IndexOf(" : ", StringComparison.Ordinal);
                    if (sep <= 0 || line.StartsWith('=')) continue;
                    var nameArch = line[..sep].Trim();
                    var dot = nameArch.LastIndexOf('.');
                    var name = dot > 0 ? nameArch[..dot] : nameArch;
                    items.Add(Package(name, name, null, line[(sep + 3)..], manager));
                }
                break;
            }
            case "zypper":
            {
                var outcome = await Run("zypper", ["-q", "search", query], TimeSpan.FromSeconds(120), ct);
                foreach (var line in outcome.Output.Split('\n'))
                {
                    var f = line.Split('|').Select(x => x.Trim()).ToArray();
                    if (f.Length >= 3 && f[1].Length > 0 && f[1] != "Name") items.Add(Package(f[1], f[1], null, f.ElementAtOrDefault(2), "zypper"));
                }
                break;
            }
            case "pacman":
            {
                var outcome = await Run("pacman", ["-Ss", query], TimeSpan.FromSeconds(60), ct);
                var lines = outcome.Output.Split('\n');
                for (var i = 0; i < lines.Length; i++)
                {
                    if (lines[i].StartsWith(' ') || !lines[i].Contains('/')) continue;
                    var head = lines[i].Split(' ');
                    var name = head[0][(head[0].IndexOf('/') + 1)..];
                    items.Add(Package(name, name, head.ElementAtOrDefault(1), i + 1 < lines.Length ? lines[i + 1].Trim() : null, "pacman"));
                }
                break;
            }
            default:
                return JobResult.Fail("No supported package manager on this machine");
        }

        if (!OperatingSystem.IsMacOS() && Shell.Has("snap"))
        {
            var snap = await Run("snap", ["find", query], TimeSpan.FromSeconds(60), ct);
            foreach (var line in snap.Output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Skip(1).Take(15))
            {
                var f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (f.Length >= 2) items.Add(Package(f[0], f[0], f[1], "snap", "snap"));
            }
        }
        return JobResult.Ok(result: new Dictionary<string, object?> { ["packages"] = items.Take(80).ToList(), ["manager"] = manager });
    }

    private static Dictionary<string, object?> Package(string name, string id, string? version, string? source, string manager) => new()
    {
        ["name"] = name,
        ["id"] = id,
        ["version"] = version,
        ["source"] = source,
        ["manager"] = manager
    };

    public async Task<JobResult> InstallSoftwareAsync(string id, string? manager, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct)
    {
        // Package managers give no machine-readable progress here: one step, no percentage.
        progress?.Report(new JobProgress("install"));
        var m = DetectManager(manager);
        ProcessOutcome outcome = m switch
        {
            "brew" => await RunBrew(["install", id], timeout, ct),
            "apt" => await AptGet(["install", "-y", "-q", .. AptKeepConfig, id], timeout, ct),
            "dnf" or "yum" => await Run(m, ["-y", "install", id], timeout, ct),
            "zypper" => await Run("zypper", ["-n", "install", id], timeout, ct),
            "pacman" => await Run("pacman", ["-S", "--noconfirm", "--needed", id], timeout, ct),
            "snap" => await Run("snap", ["install", id], timeout, ct),
            _ => new ProcessOutcome { StartError = "No supported package manager on this machine" }
        };
        return JobResult.FromProcess(outcome, $"{m} install {id}");
    }

    public async Task<JobResult> UninstallSoftwareAsync(string id, string? manager, string? version, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct)
    {
        progress?.Report(new JobProgress("uninstall"));
        var m = DetectManager(manager);
        if (OperatingSystem.IsMacOS())
        {
            if (m == "brew")
            {
                var brew = await RunBrew(["uninstall", id], timeout, ct);
                if (brew.ExitCode == 0) return JobResult.Ok(brew.Output);
            }
            // An app name, never a path: nothing outside /Applications is deleted.
            if (id.Contains('/') || id.Contains("..", StringComparison.Ordinal))
                return JobResult.Fail($"'{id}' is not an application name");
            // App bundle from the inventory ("Google Chrome" → /Applications/Google Chrome.app).
            var app = Path.Combine("/Applications", id.EndsWith(".app", StringComparison.Ordinal) ? id : id + ".app");
            if (Directory.Exists(app))
            {
                Directory.Delete(app, recursive: true);
                return JobResult.Ok($"{app} removed");
            }
            return JobResult.Fail($"'{id}' is neither a Homebrew package nor an app in /Applications");
        }
        ProcessOutcome outcome = m switch
        {
            "apt" => await AptGet(["remove", "-y", "-q", id], timeout, ct),
            "dnf" or "yum" => await Run(m, ["-y", "remove", id], timeout, ct),
            "zypper" => await Run("zypper", ["-n", "remove", id], timeout, ct),
            "pacman" => await Run("pacman", ["-R", "--noconfirm", id], timeout, ct),
            "snap" => await Run("snap", ["remove", id], timeout, ct),
            _ => new ProcessOutcome { StartError = "No supported package manager on this machine" }
        };
        return JobResult.FromProcess(outcome, $"{m} remove {id}");
    }
}
