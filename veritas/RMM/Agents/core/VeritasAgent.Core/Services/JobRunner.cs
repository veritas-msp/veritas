using System.Diagnostics;
using System.Text;
using Microsoft.Extensions.Logging;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>What only the OS knows how to do: services, power, OS updates, packages, shells.</summary>
public interface IPlatformActions
{
    /// <summary>Shells this OS offers for scripts (powershell, cmd / bash, sh, zsh).</summary>
    IReadOnlyCollection<string> Shells { get; }

    /// <summary>File extension, content prefix and command line to run a script file.</summary>
    ScriptLaunch PrepareScript(string shell, string scriptPath);

    Task<JobResult> ListServicesAsync(CancellationToken ct);
    Task<JobResult> ControlServiceAsync(string name, string action, CancellationToken ct);
    Task<JobResult> PowerAsync(string action, int delaySeconds, string? message, CancellationToken ct);
    Task<JobResult> InstallUpdatesAsync(UpdateInstallRequest request, TimeSpan timeout, CancellationToken ct);
    Task<JobResult> SearchSoftwareAsync(string query, CancellationToken ct);
    /// <summary><paramref name="progress"/> receives the steps (prepare, download 45 %, install).</summary>
    Task<JobResult> InstallSoftwareAsync(string id, string? manager, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct);
    /// <summary><paramref name="id"/>: package id, or the display name from the inventory; <paramref name="version"/> picks one of several entries with that name.</summary>
    Task<JobResult> UninstallSoftwareAsync(string id, string? manager, string? version, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct);
}

public sealed record ScriptLaunch(string FileName, IReadOnlyList<string> Arguments);

/// <summary>
/// What updates.install should install. <see cref="Scope"/>: "security" or "all" (never feature
/// upgrades nor optional previews). When <see cref="UpdateIds"/> or <see cref="Kbs"/> are given,
/// only those updates are installed, whatever the scope.
/// </summary>
public sealed record UpdateInstallRequest(string Scope, string Reboot, IReadOnlyList<string> UpdateIds, IReadOnlyList<string> Kbs)
{
    public bool IsTargeted => UpdateIds.Count > 0 || Kbs.Count > 0;
}

public static class LocalJobCommand
{
    /// <summary>--run-job &lt;kind&gt; [payload-json]: prints the JobResult as JSON.</summary>
    public static async Task<int> RunAsync(JobRunner runner, string[] args)
    {
        var kind = args.ElementAtOrDefault(1) ?? "";
        var payloadJson = args.ElementAtOrDefault(2) ?? "{}";
        var job = new AgentJob
        {
            Id = "local-" + Guid.NewGuid().ToString("N")[..8],
            Kind = kind,
            Payload = System.Text.Json.JsonDocument.Parse(payloadJson).RootElement.Clone(),
            TimeoutSeconds = 600
        };
        // Steps on stderr, the result alone on stdout.
        var progress = new Progress<JobProgress>(p =>
            Console.Error.WriteLine($"[{p.Phase}]{(p.Percent is { } pct ? $" {pct:0}%" : "")}{(p.Detail is { } d ? $" {d}" : "")}"));
        var result = await runner.ExecuteLocalAsync(job, CancellationToken.None, progress);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(result, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
        return result.Status == "succeeded" ? 0 : 1;
    }
}

/// <summary>
/// Runs the jobs handed over by the command poll: a few at a time, each with its own timeout,
/// reporting start and result to the server. A job id is never run twice by the same process.
/// </summary>
public sealed class JobRunner
{
    private const int MaxParallelJobs = 3;
    private readonly AgentApiClient _api;
    private readonly IAgentConfigStore _store;
    private readonly IAgentPaths _paths;
    private readonly IPlatformActions _platform;
    private readonly ILogger<JobRunner> _logger;
    private readonly IOsUpdateScanner? _updateScanner;
    private readonly SemaphoreSlim _slots = new(MaxParallelJobs, MaxParallelJobs);
    private readonly HashSet<string> _seen = new(StringComparer.Ordinal);
    private readonly object _gate = new();
    private int _running;

    public JobRunner(AgentApiClient api, IAgentConfigStore store, IAgentPaths paths, IPlatformActions platform, ILogger<JobRunner> logger,
        IEnumerable<IOsUpdateScanner>? updateScanners = null)
    {
        _api = api;
        _store = store;
        _paths = paths;
        _platform = platform;
        _logger = logger;
        _updateScanner = updateScanners?.FirstOrDefault();
    }

    /// <summary>Jobs currently running (the worker polls faster meanwhile).</summary>
    public int Running => Volatile.Read(ref _running);

    public DateTime LastJobAtUtc { get; private set; } = DateTime.MinValue;

    public void Enqueue(IEnumerable<AgentJob> jobs, CancellationToken stoppingToken)
    {
        foreach (var job in jobs)
        {
            lock (_gate)
            {
                if (string.IsNullOrEmpty(job.Id) || !_seen.Add(job.Id)) continue;
                if (_seen.Count > 2000) _seen.Clear();
            }
            LastJobAtUtc = DateTime.UtcNow;
            _ = Task.Run(() => RunOneAsync(job, stoppingToken), stoppingToken);
        }
    }

    private async Task RunOneAsync(AgentJob job, CancellationToken stoppingToken)
    {
        await _slots.WaitAsync(stoppingToken);
        Interlocked.Increment(ref _running);
        var config = _store.Load();
        var sw = Stopwatch.StartNew();
        try
        {
            if (string.IsNullOrWhiteSpace(config.AgentSecret)) return;
            try
            {
                await _api.StartJobAsync(config.ApiUrl, config.AgentSecret!, job.Id, stoppingToken);
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("409", StringComparison.Ordinal))
            {
                _logger.LogInformation("Job {Id} no longer runnable (cancelled?)", job.Id);
                return;
            }

            _logger.LogInformation("Running job {Id} ({Kind})", job.Id, job.Kind);
            var timeout = TimeSpan.FromSeconds(Math.Clamp(job.TimeoutSeconds, 10, 4 * 3600));
            JobResult result;
            // Installs and uninstalls take minutes: the console follows their steps.
            await using var progress = job.Kind is "software.install" or "software.uninstall"
                ? new JobProgressReporter((p, token) => _api.ReportJobProgressAsync(config.ApiUrl, config.AgentSecret!, job.Id, p, token))
                : null;
            try
            {
                result = await ExecuteAsync(job, timeout, progress, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                result = JobResult.Fail("Agent stopped while the job was running");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Job {Id} crashed", job.Id);
                result = JobResult.Fail(ex.Message);
            }

            _logger.LogInformation("Job {Id} {Status} in {Seconds:0.0}s", job.Id, result.Status, sw.Elapsed.TotalSeconds);
            // The pending list changed: the full sync the server asks for next must scan again.
            if (job.Kind == "updates.install") _updateScanner?.Invalidate();
            // No progress may land after the result.
            if (progress is not null) await progress.DisposeAsync();
            await ReportAsync(config, job, result);
        }
        finally
        {
            LastJobAtUtc = DateTime.UtcNow;
            Interlocked.Decrement(ref _running);
            _slots.Release();
        }
    }

    private async Task ReportAsync(AgentConfig config, AgentJob job, JobResult result)
    {
        // The result matters (an admin is waiting for it): retry for a few minutes.
        for (var attempt = 0; attempt < 8; attempt++)
        {
            try
            {
                await _api.PostJobResultAsync(config.ApiUrl, config.AgentSecret!, job.Id, result, CancellationToken.None);
                return;
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("409", StringComparison.Ordinal))
            {
                return; // server already closed it
            }
            catch (Exception ex)
            {
                _logger.LogWarning("Posting result of job {Id} failed ({Message}), retrying", job.Id, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(Math.Min(60, 5 * Math.Pow(2, attempt))));
            }
        }
    }

    /// <summary>Runs a job in-process without the server (veritas-agent --run-job, support / tests).</summary>
    public Task<JobResult> ExecuteLocalAsync(AgentJob job, CancellationToken ct, IProgress<JobProgress>? progress = null) =>
        ExecuteAsync(job, TimeSpan.FromSeconds(Math.Clamp(job.TimeoutSeconds, 10, 4 * 3600)), progress, ct);

    private Task<JobResult> ExecuteAsync(AgentJob job, TimeSpan timeout, IProgress<JobProgress>? progress, CancellationToken ct) => job.Kind switch
    {
        "script" => RunScriptAsync(job, timeout, ct),
        "processes.list" => Task.FromResult(ListProcesses()),
        "process.kill" => Task.FromResult(KillProcess(job.GetInt("pid") ?? 0, job.GetString("name"))),
        "services.list" => _platform.ListServicesAsync(ct),
        "service.control" => _platform.ControlServiceAsync(job.GetString("name") ?? "", job.GetString("action") ?? "", ct),
        "power" => _platform.PowerAsync(job.GetString("action") ?? "", job.GetInt("delaySeconds") ?? 60, job.GetString("message"), ct),
        "updates.install" => _platform.InstallUpdatesAsync(
            new UpdateInstallRequest(job.GetString("scope") ?? "security", job.GetString("reboot") ?? "never", job.GetStringList("updateIds"), job.GetStringList("kbs")),
            timeout, ct),
        "software.search" => _platform.SearchSoftwareAsync(job.GetString("query") ?? "", ct),
        "software.install" => _platform.InstallSoftwareAsync(job.GetString("id") ?? "", job.GetString("manager"), timeout, progress, ct),
        "software.uninstall" => _platform.UninstallSoftwareAsync(
            job.GetString("id") ?? "", job.GetString("manager"), job.GetString("version"), timeout, progress, ct),
        _ => Task.FromResult(JobResult.Fail($"This agent ({AgentInfo.Version}) does not know the action '{job.Kind}'. Update the agent."))
    };

    private async Task<JobResult> RunScriptAsync(AgentJob job, TimeSpan timeout, CancellationToken ct)
    {
        var shell = (job.GetString("shell") ?? "").ToLowerInvariant();
        var body = job.GetString("body") ?? "";
        if (!_platform.Shells.Contains(shell))
            return JobResult.Fail($"Shell '{shell}' is not available on {AgentInfo.Platform}");

        var dir = Path.Combine(_paths.DataDirectory, "jobs", job.Id);
        Directory.CreateDirectory(dir);
        try
        {
            var (extension, prefix, encoding) = shell switch
            {
                // UTF-8 output whatever the console code page; BOM so Windows PowerShell 5.1 reads accents.
                "powershell" => (".ps1",
                    "$ProgressPreference = 'SilentlyContinue'\r\n[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n$OutputEncoding = [System.Text.Encoding]::UTF8\r\n",
                    (Encoding)new UTF8Encoding(true)),
                "cmd" => (".cmd", "@echo off\r\nchcp 65001 >nul\r\n", new UTF8Encoding(false)),
                _ => (".sh", "", new UTF8Encoding(false))
            };
            var path = Path.Combine(dir, "script" + extension);
            var text = shell is "powershell" or "cmd" ? body.Replace("\r\n", "\n").Replace("\n", "\r\n") : body.Replace("\r\n", "\n");
            await File.WriteAllTextAsync(path, prefix + text, encoding, ct);
            if (!OperatingSystem.IsWindows())
            {
                try { File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute); } catch { /* ignore */ }
            }

            var launch = _platform.PrepareScript(shell, path);
            var outcome = await ProcessRunner.RunAsync(launch.FileName, launch.Arguments, timeout, ct, workingDirectory: dir);
            if (outcome.TimedOut)
                return JobResult.Fail($"Timed out after {(int)timeout.TotalSeconds}s", outcome.Output, outcome.ExitCode);
            if (outcome.StartError is not null)
                return JobResult.Fail(outcome.StartError);
            return outcome.ExitCode == 0
                ? JobResult.Ok(outcome.Output, exitCode: 0)
                : JobResult.Fail($"Exit code {outcome.ExitCode}", outcome.Output, outcome.ExitCode);
        }
        finally
        {
            try { Directory.Delete(dir, recursive: true); } catch { /* best-effort */ }
        }
    }

    /// <summary>Processes with CPU % sampled over one second, memory and start time.</summary>
    private static JobResult ListProcesses()
    {
        var first = new Dictionary<int, TimeSpan>();
        foreach (var p in Process.GetProcesses())
        {
            try { first[p.Id] = p.TotalProcessorTime; } catch { /* access denied / exited */ }
            finally { p.Dispose(); }
        }
        var sampleStart = Stopwatch.GetTimestamp();
        Thread.Sleep(1000);
        var elapsedMs = Stopwatch.GetElapsedTime(sampleStart).TotalMilliseconds;
        var cores = Environment.ProcessorCount;

        var list = new List<Dictionary<string, object?>>();
        foreach (var p in Process.GetProcesses())
        {
            try
            {
                double? cpu = null;
                try
                {
                    if (first.TryGetValue(p.Id, out var before))
                        cpu = Math.Round(Math.Max(0, (p.TotalProcessorTime - before).TotalMilliseconds) / elapsedMs / cores * 100, 1);
                }
                catch { /* ignore */ }
                long? memory = null;
                try { memory = p.WorkingSet64; } catch { /* ignore */ }
                string? started = null;
                try { started = p.StartTime.ToUniversalTime().ToString("o"); } catch { /* ignore */ }
                list.Add(new Dictionary<string, object?>
                {
                    ["pid"] = p.Id,
                    ["name"] = p.ProcessName,
                    ["cpuPct"] = cpu,
                    ["memoryMB"] = memory is null ? null : Math.Round(memory.Value / 1024d / 1024d, 1),
                    ["startedAt"] = started,
                    ["threads"] = SafeThreads(p)
                });
            }
            catch
            {
                // exited meanwhile
            }
            finally
            {
                p.Dispose();
            }
        }
        var sorted = list
            .OrderByDescending(x => x["cpuPct"] as double? ?? 0)
            .ThenByDescending(x => x["memoryMB"] as double? ?? 0)
            .ToList();
        return JobResult.Ok(result: new Dictionary<string, object?> { ["processes"] = sorted, ["cores"] = cores });
    }

    private static int? SafeThreads(Process p)
    {
        try { return p.Threads.Count; } catch { return null; }
    }

    private static JobResult KillProcess(int pid, string? expectedName)
    {
        if (pid <= 0) return JobResult.Fail("Invalid pid");
        if (pid == Environment.ProcessId) return JobResult.Fail("Refusing to kill the Veritas agent itself");
        try
        {
            using var p = Process.GetProcessById(pid);
            // Guard against pid reuse between the listing and the click.
            if (!string.IsNullOrEmpty(expectedName) && !string.Equals(p.ProcessName, expectedName, StringComparison.OrdinalIgnoreCase))
                return JobResult.Fail($"Process {pid} is now '{p.ProcessName}', not '{expectedName}': nothing killed");
            p.Kill(entireProcessTree: true);
            p.WaitForExit(10_000);
            return JobResult.Ok($"Process {p.ProcessName} ({pid}) killed");
        }
        catch (ArgumentException)
        {
            return JobResult.Fail($"No process with pid {pid} (already exited?)");
        }
        catch (Exception ex)
        {
            return JobResult.Fail($"Could not kill {pid}: {ex.Message}");
        }
    }
}
