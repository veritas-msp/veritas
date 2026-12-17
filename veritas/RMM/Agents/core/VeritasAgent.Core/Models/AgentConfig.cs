using System.Text.Json.Serialization;

namespace VeritasAgent.Models;

public sealed class AgentConfig
{
    public string ApiUrl { get; set; } = "";
    public string? EnrollmentToken { get; set; }
    public string? AgentSecret { get; set; }
    public string? AgentId { get; set; }
    public string? ClientId { get; set; }
    public string EquipmentFamily { get; set; } = "ordinateurs";
    public int HeartbeatIntervalMinutes { get; set; } = 5;
    public int CommandPollSeconds { get; set; } = 20;
    public bool AutoUpdateEnabled { get; set; } = true;
    public Dictionary<string, bool> Collectors { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string? LatestServerVersion { get; set; }
    public string? LatestPackageSha256 { get; set; }

    /// <summary>Hours between two OS update scans (Administration › RMM, default 12).</summary>
    public int UpdatesScanIntervalHours { get; set; } = 12;

    /// <summary>Update scan whose lists and history the server already has (heartbeats then send the summary only).</summary>
    public string? UpdatesScanIdSent { get; set; }

    /// <summary>Last self-update attempt, used to back off after failures.</summary>
    public UpdateAttempt? LastUpdateAttempt { get; set; }

    /// <summary>Outcome of the last update, sent with every heartbeat until the server acknowledges it.</summary>
    public UpdateStatusReport? PendingUpdateReport { get; set; }
}

public sealed class UpdateAttempt
{
    public string TargetVersion { get; set; } = "";
    public DateTime AttemptedAtUtc { get; set; }
    public int Failures { get; set; }

    /// <summary>Server request stamp (updateRequestedAt) this attempt answered, if forced from the console.</summary>
    public string? RequestStamp { get; set; }
}

public sealed class UpdateStatusReport
{
    /// <summary>started | succeeded | failed</summary>
    [JsonPropertyName("state")]
    public string State { get; set; } = "";

    [JsonPropertyName("fromVersion")]
    public string? FromVersion { get; set; }

    [JsonPropertyName("targetVersion")]
    public string? TargetVersion { get; set; }

    [JsonPropertyName("error")]
    public string? Error { get; set; }

    [JsonPropertyName("at")]
    public string At { get; set; } = DateTime.UtcNow.ToString("o");
}

/// <summary>Written just before handing over to the installer; read back by the next process start.</summary>
public sealed class PendingUpdateState
{
    public string FromVersion { get; set; } = "";
    public string TargetVersion { get; set; } = "";
    public DateTime StartedAtUtc { get; set; }
    public string? RequestStamp { get; set; }
}

public sealed class BootstrapConfig
{
    public string? ApiUrl { get; set; }
    public string? EnrollmentToken { get; set; }
    public string? EquipmentFamily { get; set; }
}

public sealed class EnrollRequest
{
    [JsonPropertyName("enrollmentToken")]
    public string EnrollmentToken { get; set; } = "";

    [JsonPropertyName("machineId")]
    public string MachineId { get; set; } = "";

    [JsonPropertyName("hostname")]
    public string? Hostname { get; set; }

    [JsonPropertyName("agentVersion")]
    public string AgentVersion { get; set; } = AgentInfo.Version;

    [JsonPropertyName("equipmentFamily")]
    public string EquipmentFamily { get; set; } = "ordinateurs";

    [JsonPropertyName("platform")]
    public string Platform { get; set; } = AgentInfo.Platform;

    [JsonPropertyName("arch")]
    public string Arch { get; set; } = AgentInfo.Arch;
}

public sealed class EnrollResponse
{
    [JsonPropertyName("agentId")]
    [JsonConverter(typeof(FlexibleStringConverter))]
    public string? AgentId { get; set; }

    [JsonPropertyName("clientId")]
    [JsonConverter(typeof(FlexibleStringConverter))]
    public string? ClientId { get; set; }

    [JsonPropertyName("agentSecret")]
    public string? AgentSecret { get; set; }

    [JsonPropertyName("equipmentFamily")]
    public string? EquipmentFamily { get; set; }

    [JsonPropertyName("config")]
    public AgentRemoteConfig? Config { get; set; }
}

public sealed class EnrollPreviewResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("clientId")]
    [JsonConverter(typeof(FlexibleStringConverter))]
    public string? ClientId { get; set; }

    [JsonPropertyName("clientName")]
    public string? ClientName { get; set; }

    [JsonPropertyName("tokenLabel")]
    public string? TokenLabel { get; set; }

    [JsonPropertyName("maxUses")]
    public int? MaxUses { get; set; }

    [JsonPropertyName("usesCount")]
    public int UsesCount { get; set; }

    [JsonPropertyName("usesRemaining")]
    public int? UsesRemaining { get; set; }

    [JsonPropertyName("agentsTotal")]
    public int AgentsTotal { get; set; }

    [JsonPropertyName("agentsActive")]
    public int AgentsActive { get; set; }

    [JsonPropertyName("agentsRevoked")]
    public int AgentsRevoked { get; set; }

    [JsonPropertyName("workstationsTotal")]
    public int WorkstationsTotal { get; set; }

    [JsonPropertyName("serversTotal")]
    public int ServersTotal { get; set; }

    [JsonPropertyName("devicesTotal")]
    public int DevicesTotal { get; set; }
}

public sealed class HeartbeatRequest
{
    [JsonPropertyName("agentVersion")]
    public string AgentVersion { get; set; } = AgentInfo.Version;

    [JsonPropertyName("platform")]
    public string Platform { get; set; } = AgentInfo.Platform;

    [JsonPropertyName("arch")]
    public string Arch { get; set; } = AgentInfo.Arch;

    [JsonPropertyName("hostname")]
    public string? Hostname { get; set; }

    [JsonPropertyName("inventory")]
    public Dictionary<string, object?> Inventory { get; set; } = new();

    /// <summary>Echo of the sync request this full inventory answers (server clears only that one).</summary>
    [JsonPropertyName("syncRequestedAt")]
    public string? SyncRequestedAt { get; set; }

    [JsonPropertyName("updateStatus")]
    public UpdateStatusReport? UpdateStatus { get; set; }
}

public sealed class HeartbeatResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; set; }

    [JsonPropertyName("config")]
    public AgentRemoteConfig? Config { get; set; }

    /// <summary>True once the server stored the updateStatus we sent.</summary>
    [JsonPropertyName("updateStatusAck")]
    public bool UpdateStatusAck { get; set; }
}

public sealed class AgentRemoteConfig
{
    [JsonPropertyName("heartbeatIntervalMinutes")]
    public int? HeartbeatIntervalMinutes { get; set; }

    [JsonPropertyName("commandPollSeconds")]
    public int? CommandPollSeconds { get; set; }

    [JsonPropertyName("collectors")]
    public Dictionary<string, bool>? Collectors { get; set; }

    [JsonPropertyName("fullSyncRequested")]
    public bool? FullSyncRequested { get; set; }

    [JsonPropertyName("syncRequestedAt")]
    public string? SyncRequestedAt { get; set; }

    [JsonPropertyName("immediateHeartbeatRequested")]
    public bool? ImmediateHeartbeatRequested { get; set; }

    [JsonPropertyName("agentVersion")]
    public string? AgentVersion { get; set; }

    [JsonPropertyName("latestAgentVersion")]
    public string? LatestAgentVersion { get; set; }

    [JsonPropertyName("latestPackageSha256")]
    public string? LatestPackageSha256 { get; set; }

    [JsonPropertyName("updateAvailable")]
    public bool? UpdateAvailable { get; set; }

    [JsonPropertyName("forceUpdateRequested")]
    public bool? ForceUpdateRequested { get; set; }

    [JsonPropertyName("updateRequestedAt")]
    public string? UpdateRequestedAt { get; set; }

    [JsonPropertyName("autoUpdateEnabled")]
    public bool? AutoUpdateEnabled { get; set; }

    [JsonPropertyName("updatesScanIntervalHours")]
    public int? UpdatesScanIntervalHours { get; set; }
}

public sealed class AgentCommandsResponse
{
    [JsonPropertyName("jobs")]
    public List<AgentJob>? Jobs { get; set; }

    [JsonPropertyName("fullSyncRequested")]
    public bool FullSyncRequested { get; set; }

    [JsonPropertyName("syncRequestedAt")]
    public string? SyncRequestedAt { get; set; }

    [JsonPropertyName("forceUpdateRequested")]
    public bool ForceUpdateRequested { get; set; }

    [JsonPropertyName("immediateHeartbeatRequested")]
    public bool ImmediateHeartbeatRequested { get; set; }

    [JsonPropertyName("updateRequestedAt")]
    public string? UpdateRequestedAt { get; set; }

    [JsonPropertyName("heartbeatRequestedAt")]
    public string? HeartbeatRequestedAt { get; set; }

    [JsonPropertyName("latestAgentVersion")]
    public string? LatestAgentVersion { get; set; }

    [JsonPropertyName("latestPackageSha256")]
    public string? LatestPackageSha256 { get; set; }

    [JsonPropertyName("heartbeatIntervalMinutes")]
    public int? HeartbeatIntervalMinutes { get; set; }

    [JsonPropertyName("commandPollSeconds")]
    public int? CommandPollSeconds { get; set; }
}
