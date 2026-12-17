using System.Text.Json;
using System.Text.Json.Serialization;

namespace VeritasAgent.Models;

/// <summary>Remote action handed to the agent by the command poll.</summary>
public sealed class AgentJob
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("payload")]
    public JsonElement Payload { get; set; }

    [JsonPropertyName("timeoutSeconds")]
    public int TimeoutSeconds { get; set; } = 300;

    public string? GetString(string name) =>
        Payload.ValueKind == JsonValueKind.Object && Payload.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString()
            : null;

    /// <summary>String array of the payload (missing or other types: empty).</summary>
    public IReadOnlyList<string> GetStringList(string name)
    {
        if (Payload.ValueKind != JsonValueKind.Object || !Payload.TryGetProperty(name, out var v) || v.ValueKind != JsonValueKind.Array)
            return [];
        return v.EnumerateArray()
            .Where(e => e.ValueKind == JsonValueKind.String)
            .Select(e => e.GetString()!.Trim())
            .Where(x => x.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public int? GetInt(string name) =>
        Payload.ValueKind == JsonValueKind.Object && Payload.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i)
            ? i
            : null;
}

/// <summary>Outcome posted back to POST /rmm/agent/jobs/:id/result.</summary>
public sealed class JobResult
{
    [JsonPropertyName("status")]
    public string Status { get; set; } = "succeeded";

    [JsonPropertyName("exitCode")]
    public int? ExitCode { get; set; }

    [JsonPropertyName("output")]
    public string? Output { get; set; }

    [JsonPropertyName("error")]
    public string? Error { get; set; }

    /// <summary>Structured data (service list, process list, search results…).</summary>
    [JsonPropertyName("result")]
    public object? Result { get; set; }

    public static JobResult Ok(string? output = null, object? result = null, int? exitCode = 0) =>
        new() { Status = "succeeded", Output = output, Result = result, ExitCode = exitCode };

    public static JobResult Fail(string error, string? output = null, int? exitCode = null) =>
        new() { Status = "failed", Error = error, Output = output, ExitCode = exitCode };

    /// <summary>Succeeded when the process exit code is 0 (or listed as OK).</summary>
    public static JobResult FromProcess(ProcessOutcome outcome, string what, params int[] okCodes)
    {
        if (outcome.TimedOut)
            return Fail($"{what}: timed out", outcome.Output, outcome.ExitCode);
        if (outcome.StartError is not null)
            return Fail($"{what}: {outcome.StartError}", outcome.Output);
        var ok = outcome.ExitCode == 0 || okCodes.Contains(outcome.ExitCode ?? -1);
        return ok
            ? Ok(outcome.Output, exitCode: outcome.ExitCode)
            : Fail($"{what}: exit code {outcome.ExitCode}", outcome.Output, outcome.ExitCode);
    }
}

public sealed class ProcessOutcome
{
    public int? ExitCode { get; init; }
    public string Output { get; init; } = "";
    public bool TimedOut { get; init; }
    public string? StartError { get; init; }
}

/// <summary>
/// Where a long job stands, posted to POST /rmm/agent/jobs/:id/progress while it runs.
/// <see cref="Phase"/>: prepare | download | install | uninstall.
/// </summary>
public sealed record JobProgress(
    [property: JsonPropertyName("phase")] string Phase,
    [property: JsonPropertyName("percent")] double? Percent = null,
    [property: JsonPropertyName("detail")] string? Detail = null);
