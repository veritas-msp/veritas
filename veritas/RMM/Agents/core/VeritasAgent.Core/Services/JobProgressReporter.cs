using VeritasAgent.Models;

namespace VeritasAgent.Services;

/// <summary>
/// Sends a running job's progress to the server: only the latest step, at most every
/// 2 seconds, until disposed. Never blocks nor fails the job; stops for good when the
/// server says it does not take progress (older server) or no longer runs the job.
/// </summary>
public sealed class JobProgressReporter : IProgress<JobProgress>, IAsyncDisposable
{
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(2);
    private readonly Func<JobProgress, CancellationToken, Task<bool>> _send;
    private readonly CancellationTokenSource _stop = new();
    private readonly object _gate = new();
    private readonly Task _loop;
    private JobProgress? _pending;
    private JobProgress? _sent;

    public JobProgressReporter(Func<JobProgress, CancellationToken, Task<bool>> send)
    {
        _send = send;
        _loop = Task.Run(LoopAsync);
    }

    public void Report(JobProgress value)
    {
        lock (_gate) _pending = value;
    }

    private async Task LoopAsync()
    {
        try
        {
            using var timer = new PeriodicTimer(Interval);
            while (await timer.WaitForNextTickAsync(_stop.Token))
            {
                JobProgress? next;
                lock (_gate)
                {
                    next = _pending;
                    _pending = null;
                }
                if (next is null || next == _sent) continue;
                if (!await _send(next, _stop.Token)) return;
                _sent = next;
            }
        }
        catch (OperationCanceledException)
        {
            // disposed: the job result follows
        }
        catch
        {
            // progress is a nicety: never let it surface
        }
    }

    /// <summary>Stops sending (idempotent): call it before posting the job result.</summary>
    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 1) return;
        _stop.Cancel();
        try { await _loop; } catch { /* ignore */ }
        _stop.Dispose();
    }

    private int _disposed;
}
