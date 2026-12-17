using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using Microsoft.Win32;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>Remote actions on Windows: services, power, Windows Update, winget.</summary>
internal sealed class WindowsPlatformActions : IPlatformActions
{
    private static readonly string System32 = Environment.SystemDirectory;
    private readonly ILogger<WindowsPlatformActions> _logger;

    public WindowsPlatformActions(ILogger<WindowsPlatformActions> logger)
    {
        _logger = logger;
    }

    public IReadOnlyCollection<string> Shells { get; } = ["powershell", "cmd"];

    public ScriptLaunch PrepareScript(string shell, string scriptPath) => shell switch
    {
        "cmd" => new ScriptLaunch(Path.Combine(System32, "cmd.exe"), ["/d", "/c", scriptPath]),
        _ => new ScriptLaunch(Path.Combine(System32, @"WindowsPowerShell\v1.0\powershell.exe"),
            ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath])
    };

    // ---------- services ----------

    public Task<JobResult> ListServicesAsync(CancellationToken ct)
    {
        var list = new List<Dictionary<string, object?>>();
        foreach (var sc in ServiceController.GetServices())
        {
            using (sc)
            {
                try
                {
                    list.Add(new Dictionary<string, object?>
                    {
                        ["name"] = sc.ServiceName,
                        ["displayName"] = sc.DisplayName,
                        ["status"] = sc.Status switch
                        {
                            ServiceControllerStatus.Running => "running",
                            ServiceControllerStatus.Stopped => "stopped",
                            ServiceControllerStatus.Paused => "paused",
                            _ => sc.Status.ToString().ToLowerInvariant()
                        },
                        ["startType"] = sc.StartType switch
                        {
                            ServiceStartMode.Automatic => "auto",
                            ServiceStartMode.Manual => "manual",
                            ServiceStartMode.Disabled => "disabled",
                            _ => sc.StartType.ToString().ToLowerInvariant()
                        },
                        ["canStop"] = sc.CanStop
                    });
                }
                catch
                {
                    // service removed meanwhile
                }
            }
        }
        var sorted = list.OrderBy(s => s["displayName"] as string, StringComparer.OrdinalIgnoreCase).ToList();
        return Task.FromResult(JobResult.Ok(result: new Dictionary<string, object?> { ["services"] = sorted }));
    }

    public async Task<JobResult> ControlServiceAsync(string name, string action, CancellationToken ct)
    {
        if (string.Equals(name, AgentConstants.ServiceName, StringComparison.OrdinalIgnoreCase) && action != "start")
            return JobResult.Fail("The Veritas agent cannot stop itself remotely");
        try
        {
            using var sc = new ServiceController(name);
            var wait = TimeSpan.FromSeconds(60);
            _ = sc.Status; // throws if the service does not exist
            if (action is "stop" or "restart")
            {
                if (sc.Status != ServiceControllerStatus.Stopped)
                {
                    sc.Stop(stopDependentServices: true);
                    await Task.Run(() => sc.WaitForStatus(ServiceControllerStatus.Stopped, wait), ct);
                }
            }
            if (action is "start" or "restart")
            {
                sc.Refresh();
                if (sc.Status != ServiceControllerStatus.Running)
                {
                    sc.Start();
                    await Task.Run(() => sc.WaitForStatus(ServiceControllerStatus.Running, wait), ct);
                }
            }
            sc.Refresh();
            return JobResult.Ok($"{sc.DisplayName} ({name}) : {sc.Status}");
        }
        catch (InvalidOperationException ex)
        {
            return JobResult.Fail($"{name}: {ex.InnerException?.Message ?? ex.Message}");
        }
        catch (System.ServiceProcess.TimeoutException)
        {
            return JobResult.Fail($"{name}: no answer within 60 s");
        }
    }

    // ---------- power ----------

    public async Task<JobResult> PowerAsync(string action, int delaySeconds, string? message, CancellationToken ct)
    {
        var args = new List<string> { action == "shutdown" ? "/s" : "/r", "/t", Math.Clamp(delaySeconds, 0, 3600).ToString(), "/d", "p:0:0" };
        // Planned maintenance; the message is shown to the signed-in user.
        args.Add("/c");
        args.Add(string.IsNullOrWhiteSpace(message)
            ? (action == "shutdown" ? "Arrêt demandé par votre support informatique." : "Redémarrage demandé par votre support informatique.")
            : message);
        if (delaySeconds == 0) args.Add("/f");
        var outcome = await ProcessRunner.RunAsync(Path.Combine(System32, "shutdown.exe"), args, TimeSpan.FromSeconds(30), ct);
        var result = JobResult.FromProcess(outcome, "shutdown.exe");
        if (result.Status == "succeeded")
            result.Output = action == "shutdown" ? $"Shutdown in {delaySeconds}s" : $"Reboot in {delaySeconds}s";
        return result;
    }

    // ---------- Windows Update ----------

    public Task<JobResult> InstallUpdatesAsync(UpdateInstallRequest request, TimeSpan timeout, CancellationToken ct)
    {
        var tcs = new TaskCompletionSource<JobResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            try { tcs.TrySetResult(InstallUpdatesCore(request)); }
            catch (Exception ex) { tcs.TrySetResult(JobResult.Fail($"Windows Update: {ex.Message}")); }
        })
        { IsBackground = true, Name = "VeritasWuaInstall" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        return tcs.Task.WaitAsync(timeout, ct).ContinueWith(t =>
            t.IsCompletedSuccessfully ? t.Result : JobResult.Fail("Windows Update: still installing when the time limit was reached (it keeps going in the background)"),
            TaskScheduler.Default);
    }

    /// <summary>
    /// Security only or all pending software updates, never feature upgrades nor optional previews;
    /// or exactly the requested updates (update ids / KBs). Classifications are read by category id,
    /// so the filter works whatever the Windows language.
    /// </summary>
    private JobResult InstallUpdatesCore(UpdateInstallRequest request)
    {
        var log = new StringBuilder();
        var sessionType = Type.GetTypeFromProgID("Microsoft.Update.Session") ?? throw new InvalidOperationException("Windows Update Agent unavailable");
        dynamic session = Activator.CreateInstance(sessionType)!;
        try
        {
            session.ClientApplicationID = "Veritas Agent";
            dynamic searcher = session.CreateUpdateSearcher();
            dynamic search = searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'");
            dynamic found = search.Updates;
            var collectionType = Type.GetTypeFromProgID("Microsoft.Update.UpdateColl")!;
            dynamic toInstall = Activator.CreateInstance(collectionType)!;

            var wantedIds = new HashSet<string>(request.UpdateIds, StringComparer.OrdinalIgnoreCase);
            var wantedKbs = new HashSet<string>(request.Kbs.Select(WindowsUpdateClassification.NormalizeKb).OfType<string>(), StringComparer.OrdinalIgnoreCase);
            var matched = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var selected = new List<(string Title, string? Kb, string? UpdateId)>();

            int count = found.Count;
            for (var i = 0; i < count; i++)
            {
                dynamic u = found.Item(i);
                string title = u.Title ?? "";
                string? updateId = null;
                try { updateId = u.Identity.UpdateID; } catch { /* ignore */ }
                string? severity = null;
                try { severity = u.MsrcSeverity; } catch { /* ignore */ }
                bool optional = false;
                try { optional = u.BrowseOnly; } catch { /* ignore */ }
                object? categories = null;
                try { categories = u.Categories; } catch { /* ignore */ }
                var classification = WindowsUpdateClassification.Read(categories).Classification;
                var kb = WindowsUpdateClassification.ReadKb((object)u, title);

                if (request.IsTargeted)
                {
                    var byId = updateId is not null && wantedIds.Contains(updateId);
                    var byKb = kb is not null && wantedKbs.Contains(kb);
                    if (!byId && !byKb) continue;
                    if (byId) matched.Add(updateId!);
                    if (byKb) matched.Add(kb!);
                }
                else if (classification == "upgrade" || optional)
                {
                    log.AppendLine($"- {title} (skipped: {(classification == "upgrade" ? "feature update" : "optional update")})");
                    continue;
                }
                else if (request.Scope != "all" && !WindowsUpdateClassification.InSecurityScope(classification, severity))
                {
                    continue;
                }

                try { if (!(bool)u.EulaAccepted) u.AcceptEula(); } catch { /* ignore */ }
                toInstall.Add(u);
                selected.Add((title, kb, updateId));
                log.AppendLine($"+ {title}");
            }

            if (request.IsTargeted)
            {
                foreach (var missing in wantedIds.Concat(wantedKbs).Where(x => !matched.Contains(x)))
                    log.AppendLine($"? {missing}: not offered to this machine (already installed, hidden or not applicable)");
            }

            if (selected.Count == 0)
            {
                var none = request.IsTargeted ? "None of the requested updates is pending."
                    : request.Scope == "security" ? "No pending security update." : "No pending update.";
                log.Insert(0, none + Environment.NewLine);
                return request.IsTargeted
                    ? JobResult.Fail(none, log.ToString().TrimEnd())
                    : JobResult.Ok(log.ToString().TrimEnd(), new Dictionary<string, object?>
                    {
                        ["installed"] = 0,
                        ["failed"] = 0,
                        ["rebootRequired"] = false,
                        ["updates"] = new List<Dictionary<string, object?>>()
                    });
            }

            log.AppendLine($"Downloading {selected.Count} update(s)…");
            dynamic downloader = session.CreateUpdateDownloader();
            downloader.Updates = toInstall;
            downloader.Download();

            log.AppendLine("Installing…");
            dynamic installer = session.CreateUpdateInstaller();
            installer.Updates = toInstall;
            dynamic installResult = installer.Install();
            int resultCode = installResult.ResultCode; // 2 = succeeded, 3 = succeeded with errors, 4 = failed
            bool rebootRequired = installResult.RebootRequired;

            var installed = 0;
            var failed = 0;
            var perUpdate = new List<Dictionary<string, object?>>();
            for (var i = 0; i < selected.Count; i++)
            {
                dynamic r = installResult.GetUpdateResult(i);
                int code = r.ResultCode;
                var ok = code is 2 or 3;
                string? errorCode = null;
                if (!ok)
                {
                    try { errorCode = $"0x{(int)r.HResult:X8}"; } catch { /* ignore */ }
                }
                if (ok) installed++; else failed++;
                var (title, kb, updateId) = selected[i];
                log.AppendLine($"{(ok ? "OK  " : "FAIL")} {title}" + (ok ? "" : $" ({errorCode ?? "error"})"));
                perUpdate.Add(new Dictionary<string, object?>
                {
                    ["title"] = title,
                    ["kb"] = kb,
                    ["updateId"] = updateId,
                    ["result"] = ok ? (code == 3 ? "succeededWithErrors" : "succeeded") : "failed",
                    ["errorCode"] = errorCode
                });
            }
            log.AppendLine(rebootRequired ? "A reboot is required to finish." : "No reboot required.");

            if (rebootRequired && request.Reboot == "if_required")
            {
                ProcessRunner.RunAsync(Path.Combine(System32, "shutdown.exe"),
                    ["/r", "/t", "300", "/d", "p:2:17", "/c", "Redémarrage dans 5 minutes pour terminer les mises à jour Windows (support informatique)."],
                    TimeSpan.FromSeconds(30), CancellationToken.None).GetAwaiter().GetResult();
                log.AppendLine("Reboot scheduled in 5 minutes.");
            }

            var data = new Dictionary<string, object?>
            {
                ["installed"] = installed,
                ["failed"] = failed,
                ["rebootRequired"] = rebootRequired,
                ["updates"] = perUpdate
            };
            return failed == 0 && resultCode is 2 or 3
                ? JobResult.Ok(log.ToString(), data)
                : new JobResult { Status = installed > 0 ? "succeeded" : "failed", Output = log.ToString(), Result = data, Error = failed > 0 ? $"{failed} update(s) failed" : null };
        }
        finally
        {
            if (Marshal.IsComObject(session))
            {
                try { Marshal.FinalReleaseComObject(session); } catch { /* ignore */ }
            }
        }
    }

    // ---------- software (winget, registry fallback) ----------

    /// <summary>winget.exe as SYSTEM: not on PATH, it lives in the App Installer package folder.</summary>
    private static string? FindWinget()
    {
        // Interactive / non-SYSTEM context (diagnostics): the per-user execution alias.
        var alias = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\WindowsApps\winget.exe");
        try
        {
            var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "WindowsApps");
            var arch = RuntimeInformation.OSArchitecture == Architecture.Arm64 ? "arm64" : "x64";
            return Directory.EnumerateDirectories(root, $"Microsoft.DesktopAppInstaller_*_{arch}__8wekyb3d8bbwe")
                .Select(d => Path.Combine(d, "winget.exe"))
                .Where(File.Exists)
                .OrderByDescending(p => p, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault() ?? (File.Exists(alias) ? alias : null);
        }
        catch
        {
            return File.Exists(alias) ? alias : null;
        }
    }

    private static readonly string[] WingetCommon = ["--accept-source-agreements", "--disable-interactivity"];

    /// <summary>
    /// The community repository only: the Microsoft Store source (msstore) needs a signed-in user and
    /// cannot install as SYSTEM, so its results ended in "no package found" (0x8A150014).
    /// </summary>
    private static readonly string[] WingetSource = ["--source", "winget"];

    public async Task<JobResult> SearchSoftwareAsync(string query, CancellationToken ct)
    {
        var winget = FindWinget();
        if (winget is null) return JobResult.Fail(WingetMissing);
        var outcome = await ProcessRunner.RunAsync(winget, ["search", "--query", query, "--count", "40", .. WingetSource, .. WingetCommon],
            TimeSpan.FromSeconds(90), ct, environment: Utf8Env);
        if (outcome.TimedOut || outcome.StartError is not null)
            return JobResult.FromProcess(outcome, "winget search");
        // Columns read by position: the headers are translated (Nom, ID, Version, Correspondance, Source…).
        var items = ParseWingetTable(outcome.Output)
            .Select(r => new Dictionary<string, object?>
            {
                ["name"] = WingetCell(r, 0),
                ["id"] = WingetCell(r, 1),
                ["version"] = WingetCell(r, 2),
                ["source"] = "winget",
                ["manager"] = "winget"
            })
            // An id winget cut short to fit its table ("Microsoft.VisualStudio.2022.Build…") installs nothing.
            .Where(r => r["id"] is string id && !string.IsNullOrWhiteSpace(id) && !id.EndsWith('…'))
            .ToList();
        return JobResult.Ok(result: new Dictionary<string, object?> { ["packages"] = items, ["manager"] = "winget" });
    }

    public async Task<JobResult> InstallSoftwareAsync(string id, string? manager, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct)
    {
        var winget = FindWinget();
        if (winget is null) return Reasoned(JobResult.Fail(WingetMissing), "winget_missing");
        var watcher = new WingetProgressWatcher(progress, uninstall: false);
        string[] install = ["install", "--id", id, "--exact", "--silent", .. WingetSource, "--accept-package-agreements", .. WingetCommon];
        var outcome = await ProcessRunner.RunAsync(winget, [.. install, "--scope", "machine"], timeout, ct,
            environment: Utf8Env, onLine: watcher.OnLine);
        // Some packages only ship a per-user installer: install it as is rather than fail.
        if (outcome.ExitCode == WingetCodes.NoApplicableInstaller)
        {
            watcher.Restart();
            outcome = await ProcessRunner.RunAsync(winget, install, timeout, ct, environment: Utf8Env, onLine: watcher.OnLine);
        }
        return WingetCodes.ToJobResult(outcome, "winget install");
    }

    public async Task<JobResult> UninstallSoftwareAsync(string id, string? manager, string? version, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct)
    {
        var watcher = new WingetProgressWatcher(progress, uninstall: true);
        var winget = FindWinget();
        if (winget is not null)
        {
            // From a search: a winget id ("Mozilla.Firefox"). From the inventory: the name shown in
            // Programs and Features ("Mozilla Firefox (x64 fr)"), which winget matches with --name.
            var attempts = LooksLikeWingetId(id) ? new[] { "--id", "--name" } : ["--name"];
            foreach (var by in attempts)
            {
                var outcome = await ProcessRunner.RunAsync(winget,
                    ["uninstall", by, id, "--exact", "--silent", .. WingetCommon], timeout, ct,
                    environment: Utf8Env, onLine: watcher.OnLine);
                // Not known to winget (or several programs with this name): try the next way.
                if (outcome.ExitCode is WingetCodes.NoApplicationsFound or WingetCodes.MultipleApplicationsFound or WingetCodes.NoUninstallInfo)
                    continue;
                // winget found it and ran its uninstaller: its answer is the answer (running the
                // same uninstaller a second time from the registry would not do better).
                return WingetCodes.ToJobResult(outcome, "winget uninstall");
            }
        }
        // Not a winget package: the program's own uninstaller, as registered in Windows.
        return await UninstallFromRegistryAsync(id, version, timeout, ct);
    }

    /// <summary>winget ids are Publisher.Name, without spaces: "Mozilla.Firefox", "7zip.7zip".</summary>
    private static bool LooksLikeWingetId(string id) => !id.Contains(' ') && id.Contains('.') && !id.StartsWith('.') && !id.EndsWith('.');

    private const string UninstallKeyPath = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";

    /// <summary>
    /// Every "Programs and Features" entry named <paramref name="displayName"/>: both registry views
    /// of the machine, then every loaded user hive (per-user installs: Zoom, Teams, VS Code…).
    /// The entry of <paramref name="version"/> comes first when several share the name.
    /// </summary>
    private static List<UninstallEntry> FindUninstallEntries(string displayName, string? version)
    {
        var found = new List<UninstallEntry>();
        void Scan(RegistryKey? root, string where)
        {
            if (root is null) return;
            foreach (var sub in root.GetSubKeyNames())
            {
                try
                {
                    using var key = root.OpenSubKey(sub);
                    var name = (key?.GetValue("DisplayName") as string)?.Trim();
                    if (key is null || !string.Equals(name, displayName.Trim(), StringComparison.OrdinalIgnoreCase)) continue;
                    found.Add(new UninstallEntry(
                        name!,
                        sub,
                        where,
                        (key.GetValue("DisplayVersion") as string)?.Trim(),
                        key.GetValue("WindowsInstaller") is int wi && wi == 1,
                        (key.GetValue("QuietUninstallString") as string)?.Trim(),
                        (key.GetValue("UninstallString") as string)?.Trim(),
                        sub.EndsWith("_is1", StringComparison.OrdinalIgnoreCase) || key.GetValue("Inno Setup: App Path") is not null));
                }
                catch
                {
                    // unreadable entry: skip
                }
            }
        }

        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            try
            {
                using var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view);
                using var root = hklm.OpenSubKey(UninstallKeyPath);
                Scan(root, "machine");
            }
            catch { /* view unavailable */ }
        }
        try
        {
            foreach (var sid in Registry.Users.GetSubKeyNames())
            {
                if (!sid.StartsWith("S-1-5-21-", StringComparison.Ordinal) || sid.EndsWith("_Classes", StringComparison.Ordinal)) continue;
                using var root = Registry.Users.OpenSubKey($@"{sid}\{UninstallKeyPath}");
                Scan(root, "user");
            }
        }
        catch { /* best-effort */ }

        return found
            .OrderByDescending(e => !string.IsNullOrEmpty(version) && string.Equals(e.Version, version, StringComparison.OrdinalIgnoreCase))
            .ToList();
    }

    private sealed record UninstallEntry(
        string Name, string KeyName, string Scope, string? Version, bool IsMsi, string? QuietUninstall, string? Uninstall, bool IsInno);

    private static async Task<JobResult> UninstallFromRegistryAsync(string displayName, string? version, TimeSpan timeout, CancellationToken ct)
    {
        var entry = FindUninstallEntries(displayName, version).FirstOrDefault();
        if (entry is null)
            return Reasoned(JobResult.Fail($"'{displayName}' not found among installed programs (already uninstalled?)"), "not_installed");

        // MSI product: msiexec /x {GUID} /qn, the product code being the key name or in the uninstall string.
        var productCode = entry.IsMsi && entry.KeyName.StartsWith('{') ? entry.KeyName : MsiProductCode(entry.Uninstall);
        if (productCode is not null)
        {
            var msi = await ProcessRunner.RunAsync(Path.Combine(System32, "msiexec.exe"), ["/x", productCode, "/qn", "/norestart"], timeout, ct);
            var result = JobResult.FromProcess(msi, "msiexec /x", 3010, 1641);
            return msi.ExitCode switch
            {
                3010 or 1641 => Reasoned(result, "reboot_required", rebootRequired: true),
                1605 => Reasoned(result, "not_installed"),
                1618 => Reasoned(result, "install_in_progress"),
                _ => result
            };
        }

        // The vendor's silent command, else Inno Setup's switches (the only ones known for sure).
        var command = !string.IsNullOrWhiteSpace(entry.QuietUninstall) ? entry.QuietUninstall
            : entry.IsInno && !string.IsNullOrWhiteSpace(entry.Uninstall) ? $"{entry.Uninstall} /VERYSILENT /SUPPRESSMSGBOXES /NORESTART"
            : null;
        if (command is null)
        {
            return Reasoned(JobResult.Fail(
                $"{entry.Name} has no silent uninstaller: uninstall it with a script and the vendor's switches (/S, /quiet…)."),
                "no_silent_uninstaller");
        }
        // cmd /s /c "…": the registry string runs exactly as written (quoted path, switches).
        var outcome = await ProcessRunner.RunAsync(Path.Combine(System32, "cmd.exe"), [], timeout, ct,
            rawArguments: $"/d /s /c \"{command}\"");
        var uninstalled = JobResult.FromProcess(outcome, "uninstaller", 3010, 1641);
        return outcome.ExitCode is 3010 or 1641 ? Reasoned(uninstalled, "reboot_required", rebootRequired: true) : uninstalled;
    }

    /// <summary>{GUID} of "MsiExec.exe /X{GUID}" or "/I{GUID}" (many MSI entries lack WindowsInstaller=1).</summary>
    private static string? MsiProductCode(string? uninstall)
    {
        if (string.IsNullOrWhiteSpace(uninstall) || !uninstall.Contains("msiexec", StringComparison.OrdinalIgnoreCase)) return null;
        var m = System.Text.RegularExpressions.Regex.Match(uninstall, @"/[IX]\s*(\{[0-9A-Fa-f\-]{36}\})", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return m.Success ? m.Groups[1].Value : null;
    }

    /// <summary>Adds the reason the console translates (and the restart flag) to a result.</summary>
    private static JobResult Reasoned(JobResult result, string reason, bool rebootRequired = false)
    {
        result.Result = new Dictionary<string, object?> { ["reason"] = reason, ["rebootRequired"] = rebootRequired };
        return result;
    }

    private const string WingetMissing =
        "winget is not available on this machine (App Installer missing — Windows Server 2019 and earlier, LTSC). Install software with a script instead.";

    private static readonly Dictionary<string, string> Utf8Env = new() { ["DOTNET_SYSTEM_CONSOLE_ALLOW_ANSI_COLOR_REDIRECTION"] = "0" };

    /// <summary>Value of the n-th column of a parsed winget row (whatever the header language).</summary>
    private static string? WingetCell(Dictionary<string, string> row, int index)
    {
        if (!row.TryGetValue(WingetColumnKey(index), out var value)) return null;
        return string.IsNullOrWhiteSpace(value) ? null : value;
    }

    private static string WingetColumnKey(int index) => "#" + index;

    /// <summary>Parses winget's fixed-width table using the header columns (also keyed #0, #1…).</summary>
    internal static List<Dictionary<string, string>> ParseWingetTable(string output)
    {
        var rows = new List<Dictionary<string, string>>();
        var lines = output.Replace("\r", "").Split('\n')
            .Select(l => l.Contains('\b') ? l[(l.LastIndexOf('\b') + 1)..] : l) // progress spinner
            .ToList();
        var sep = lines.FindIndex(l => l.Trim().Length > 10 && l.Trim().All(c => c == '-'));
        if (sep < 1) return rows;
        var header = lines[sep - 1];
        var names = new List<(string name, int start)>();
        var i = 0;
        while (i < header.Length)
        {
            while (i < header.Length && header[i] == ' ') i++;
            var start = i;
            while (i < header.Length && header[i] != ' ') i++;
            if (i > start) names.Add((header[start..i], start));
        }
        foreach (var line in lines.Skip(sep + 1))
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (var c = 0; c < names.Count; c++)
            {
                var s = names[c].start;
                if (s >= line.Length) break;
                var e = c + 1 < names.Count ? Math.Min(names[c + 1].start, line.Length) : line.Length;
                row[names[c].name] = line[s..e].Trim();
                row[WingetColumnKey(c)] = row[names[c].name];
            }
            rows.Add(row);
        }
        return rows;
    }
}
