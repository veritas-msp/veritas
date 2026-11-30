using Microsoft.Extensions.Hosting.Systemd;
using VeritasAgent;
using VeritasAgent.Platform;
using VeritasAgent.Services;

// veritas-agent [run]                         run the agent (systemd / launchd call this through veritas-agent-run)
// veritas-agent install --url U --token T     install or reconfigure as a service (root)
// veritas-agent uninstall [--purge]           remove the service (and config with --purge)
// veritas-agent status                        show configuration and service state
// veritas-agent --inventory [light|full]      print the inventory that would be sent
// veritas-agent --run-job KIND [JSON]           run a remote action locally (support)
// veritas-agent --version
var command = args.FirstOrDefault()?.ToLowerInvariant() ?? "run";
switch (command)
{
    case "--version" or "version" or "-v":
        Console.WriteLine(AgentInfo.Version);
        return 0;
    case "install":
        return ServiceInstaller.Install(args[1..]);
    case "uninstall":
        return ServiceInstaller.Uninstall(args[1..]);
    case "status":
        return ServiceInstaller.Status();
    case "--inventory" or "inventory":
    {
        var identity = new UnixMachineIdentity();
        IInventoryCollector collector = OperatingSystem.IsMacOS()
            ? new MacInventoryCollector(identity)
            : new LinuxInventoryCollector(identity);
        var data = collector.Collect(new Dictionary<string, bool> { ["software"] = true }, args.ElementAtOrDefault(1) ?? "light");
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(data, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
        return 0;
    }
    case "--run-job" or "run-job":
    {
        using var loggerFactory = LoggerFactory.Create(b => b.AddSimpleConsole(o => o.SingleLine = true));
        var tmp = Path.Combine(Path.GetTempPath(), "veritas-agent-run-job");
        var runner = new JobRunner(
            new AgentApiClient(loggerFactory.CreateLogger<AgentApiClient>()),
            new UnixConfigStore(UnixPaths.Current),
            new FixedAgentPaths(tmp, tmp),
            new UnixPlatformActions(),
            loggerFactory.CreateLogger<JobRunner>());
        return await LocalJobCommand.RunAsync(runner, args);
    }
    case "run":
        break;
    case "--help" or "-h" or "help":
        Console.WriteLine("Usage: veritas-agent [run|install --url URL --token TOKEN [--family ordinateurs|serveurs]|uninstall [--purge]|status|--inventory [light|full]|--version]");
        return 0;
    default:
        Console.Error.WriteLine($"Unknown command '{args[0]}'. See veritas-agent --help.");
        return 2;
}

if (!OperatingSystem.IsLinux() && !OperatingSystem.IsMacOS())
{
    Console.Error.WriteLine("This build targets Linux and macOS. Use the Windows MSI on Windows.");
    return 1;
}

var paths = UnixPaths.Current;
Directory.CreateDirectory(paths.DataDirectory);
Directory.CreateDirectory(paths.LogDirectory);

// No host defaults: under systemd/launchd the working directory is "/", and the default
// appsettings.json file watcher would crawl the whole filesystem from there.
var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings
{
    Args = args.Length > 0 && args[0] == "run" ? args[1..] : args,
    ContentRootPath = AppContext.BaseDirectory,
    DisableDefaults = true
});
builder.Services.AddSystemd(); // READY=1 / STOPPING=1 + journald-friendly console logs; no-op elsewhere
builder.Logging.ClearProviders();
if (SystemdHelpers.IsSystemdService())
    builder.Logging.AddSystemdConsole();
else
    builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });
builder.Logging.AddProvider(new FileLoggerProvider(paths.LogDirectory));
builder.Logging.SetMinimumLevel(LogLevel.Information);
builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
builder.Logging.AddFilter("System.Net.Http", LogLevel.Warning);

builder.Services.AddSingleton(paths);
builder.Services.AddSingleton<IAgentPaths>(paths);
builder.Services.AddSingleton<IAgentConfigStore, UnixConfigStore>();
builder.Services.AddSingleton<IMachineIdentity, UnixMachineIdentity>();
if (OperatingSystem.IsMacOS())
    builder.Services.AddSingleton<IInventoryCollector, MacInventoryCollector>();
else
    builder.Services.AddSingleton<IInventoryCollector, LinuxInventoryCollector>();
builder.Services.AddSingleton<IPackageInstaller, TarballInstaller>();
builder.Services.AddSingleton<AgentApiClient>();
builder.Services.AddSingleton<AgentUpdater>();
builder.Services.AddSingleton<IPlatformActions, UnixPlatformActions>();
builder.Services.AddSingleton<JobRunner>();
builder.Services.AddHostedService<AgentWorker>();

// One agent per machine.
var lockPath = Path.Combine(paths.DataDirectory, "agent.lock");
FileStream? lockFile;
try
{
    lockFile = new FileStream(lockPath, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
}
catch (IOException)
{
    Console.Error.WriteLine("Veritas Agent is already running.");
    return 1;
}

using (lockFile)
{
    var host = builder.Build();
    await host.RunAsync();
}
return 0;
