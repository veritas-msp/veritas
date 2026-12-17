using System.Diagnostics;
using System.Text;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>Runs a process with merged stdout/stderr, an output cap and a hard timeout (whole tree killed).</summary>
public static class ProcessRunner
{
    public const int MaxOutputChars = 256 * 1024;

    /// <param name="onLine">
    /// Called with each line as it arrives (a carriage return also ends a line: progress bars
    /// redrawn in place come one by one), possibly from two threads (stdout, stderr). Returns
    /// the line to keep in the output (cleaned or not), or null to leave it out.
    /// </param>
    /// <param name="rawArguments">
    /// The command line after the program name, passed verbatim instead of <paramref name="arguments"/>
    /// (cmd.exe /s /c "…" with a registry uninstall string: ArgumentList would escape its quotes).
    /// </param>
    public static async Task<ProcessOutcome> RunAsync(
        string fileName,
        IEnumerable<string> arguments,
        TimeSpan timeout,
        CancellationToken ct,
        string? workingDirectory = null,
        IDictionary<string, string>? environment = null,
        Func<string, string?>? onLine = null,
        string? rawArguments = null)
    {
        var psi = new ProcessStartInfo(fileName)
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
            WorkingDirectory = workingDirectory ?? Path.GetTempPath()
        };
        if (rawArguments is not null) psi.Arguments = rawArguments;
        else foreach (var arg in arguments) psi.ArgumentList.Add(arg);
        if (environment is not null)
            foreach (var (k, v) in environment) psi.Environment[k] = v;

        var output = new StringBuilder();
        var truncated = false;
        var gate = new object();
        void Append(string? line)
        {
            if (line is null) return;
            if (onLine is not null)
            {
                try { line = onLine(line); }
                catch { /* a watcher must never lose the output: keep the line as is */ }
                if (line is null) return;
            }
            lock (gate)
            {
                if (output.Length >= MaxOutputChars)
                {
                    truncated = true;
                    return;
                }
                output.AppendLine(line);
            }
        }

        Process process;
        try
        {
            process = new Process { StartInfo = psi, EnableRaisingEvents = true };
            process.OutputDataReceived += (_, e) => Append(e.Data);
            process.ErrorDataReceived += (_, e) => Append(e.Data);
            if (!process.Start()) return new ProcessOutcome { StartError = "process did not start" };
        }
        catch (Exception ex)
        {
            return new ProcessOutcome { StartError = ex.Message };
        }

        using (process)
        {
            try { process.StandardInput.Close(); } catch { /* no stdin: interactive prompts fail fast */ }
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();

            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(timeout);
            var timedOut = false;
            try
            {
                await process.WaitForExitAsync(timeoutCts.Token);
                // Flush the async readers.
                process.WaitForExit();
            }
            catch (OperationCanceledException)
            {
                timedOut = !ct.IsCancellationRequested;
                try { process.Kill(entireProcessTree: true); } catch { /* already gone */ }
                try { process.WaitForExit(5000); } catch { /* ignore */ }
                if (!timedOut) throw;
            }

            string text;
            lock (gate)
            {
                text = output.ToString();
                if (truncated) text += "\n… (output truncated)";
            }
            int? exit = null;
            try { exit = process.HasExited ? process.ExitCode : null; } catch { /* ignore */ }
            return new ProcessOutcome { ExitCode = exit, Output = text, TimedOut = timedOut };
        }
    }
}
