using Microsoft.Extensions.Logging;

namespace VeritasAgent.Services;

/// <summary>Daily rolling log files, kept <see cref="RetentionDays"/> days.</summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    public const int RetentionDays = 14;

    private readonly string _directory;

    public FileLoggerProvider(string directory)
    {
        _directory = directory;
        try
        {
            Directory.CreateDirectory(directory);
            PurgeOldFiles(directory);
        }
        catch
        {
            // Logging must never prevent the agent from starting.
        }
    }

    public ILogger CreateLogger(string categoryName) => new FileLogger(_directory, categoryName);

    public void Dispose() { }

    private static void PurgeOldFiles(string directory)
    {
        var cutoff = DateTime.UtcNow.AddDays(-RetentionDays);
        foreach (var file in Directory.EnumerateFiles(directory, "agent-*.log"))
        {
            try
            {
                if (File.GetLastWriteTimeUtc(file) < cutoff) File.Delete(file);
            }
            catch
            {
                // ignore
            }
        }
    }
}

internal sealed class FileLogger : ILogger
{
    private static readonly object Gate = new();
    private readonly string _directory;
    private readonly string _category;

    public FileLogger(string directory, string category)
    {
        _directory = directory;
        var dot = category.LastIndexOf('.');
        _category = dot >= 0 ? category[(dot + 1)..] : category;
    }

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Information;

    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
    {
        if (!IsEnabled(logLevel)) return;
        var line = $"{DateTime.UtcNow:o} [{logLevel}] {_category}: {formatter(state, exception)}";
        if (exception is not null) line += Environment.NewLine + exception;
        var path = Path.Combine(_directory, $"agent-{DateTime.UtcNow:yyyyMMdd}.log");
        try
        {
            lock (Gate)
            {
                File.AppendAllText(path, line + Environment.NewLine);
            }
        }
        catch
        {
            // disk full / permissions: drop the line
        }
    }
}
