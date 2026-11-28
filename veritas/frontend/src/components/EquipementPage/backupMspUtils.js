import {
  getBackupJobStatus,
  compareBackupJobsByStatus,
  isBackupJobMapped,
} from "../CybersecuritePage/backupJobStatusUtils";
import {
  formatServeurLieLabel,
  isBackupJobActive,
  normalizeServeurLieList,
  pickBackupJobType,
  pickBackupJobDestination,
} from "../EnterprisesPage/backupJobUtils";
const BACKUP_PROVIDER_META = {
  "HYCU Backup": {
    id: "hycu",
    label: "HYCU Backup",
    icon: "mdi:cloud-outline",
    image: "/assets/icons/hycu.png",
  },
  Veeam: {
    id: "veeam",
    label: "Veeam Backup & Replication",
    icon: "simple-icons:veeam",
    image: "/assets/icons/veeam.png",
  },
  "Veeam Agent": {
    id: "veeam-agent",
    label: "Veeam Agent",
    icon: "simple-icons:veeam",
    image: "/assets/icons/veeam.png",
  },
  "Veeam Backup for Microsoft 365": {
    id: "veeam-m365",
    label: "Veeam Backup for Microsoft 365",
    icon: "simple-icons:veeam",
    image: "/assets/icons/veeam.png",
  },
  "Active Backup for Microsoft 365": {
    id: "active-backup",
    label: "Active Backup for Microsoft 365",
    icon: "mdi:microsoft-office",
    image: "/assets/icons/active-backup.png",
  },
  "Active Backup for Business": {
    id: "active-backup-business",
    label: "Active Backup for Business",
    icon: "mdi:briefcase-check-outline",
    image: "/assets/icons/active-backup.png",
  },
  HyperBackup: {
    id: "hyper-backup",
    label: "HyperBackup",
    icon: "mdi:nas",
    image: "/assets/icons/hyperbackup.png",
  },
  "Acronis Cyber Protect": {
    id: "acronis",
    label: "Acronis Cyber Protect",
    icon: "simple-icons:acronis",
    image: null,
  },
  "Commvault Complete": {
    id: "commvault",
    label: "Commvault Complete",
    icon: "mdi:database-outline",
    image: null,
  },
  "Nakivo Backup & Replication": {
    id: "nakivo",
    label: "Nakivo",
    icon: "mdi:backup-restore",
    image: null,
  },
  "Datto SIRIS": {
    id: "datto",
    label: "Datto SIRIS",
    icon: "mdi:shield-check-outline",
    image: null,
  },
  "Datto SaaS Protection": {
    id: "datto-saas",
    label: "Datto SaaS Protection",
    icon: "mdi:cloud-check-outline",
    image: null,
  },
  "AWS Backup": {
    id: "aws-backup",
    label: "AWS Backup",
    icon: "simple-icons:amazonaws",
    image: null,
  },
  "Amazon S3 / Glacier": {
    id: "aws-s3",
    label: "Amazon S3 / Glacier",
    icon: "mdi:aws",
    image: null,
  },
  "Azure Backup": {
    id: "azure-backup",
    label: "Azure Backup",
    icon: "simple-icons:microsoftazure",
    image: "/assets/icons/azure.png",
  },
  "Azure Blob Storage": {
    id: "azure-blob",
    label: "Azure Blob Storage",
    icon: "mdi:microsoft-azure",
    image: "/assets/icons/azure.png",
  },
  "Microsoft 365 Backup": {
    id: "m365-backup",
    label: "Microsoft 365 Backup",
    icon: "mdi:microsoft-office",
    image: "/assets/icons/office365.png",
  },
  "Google Cloud Backup": {
    id: "gcp-backup",
    label: "Google Cloud Backup",
    icon: "simple-icons:googlecloud",
    image: null,
  },
  "Google Cloud Storage": {
    id: "gcs",
    label: "Google Cloud Storage",
    icon: "mdi:google-cloud",
    image: null,
  },
  "Backblaze B2": {
    id: "backblaze-b2",
    label: "Backblaze B2",
    icon: "mdi:fire",
    image: null,
  },
  "Wasabi Hot Cloud Storage": {
    id: "wasabi",
    label: "Wasabi",
    icon: "mdi:leaf",
    image: null,
  },
  "OVHcloud Backup": {
    id: "ovh-backup",
    label: "OVHcloud Backup",
    icon: "simple-icons:ovh",
    image: "/assets/icons/ovh.png",
  },
  "OVHcloud Object Storage": {
    id: "ovh-object",
    label: "OVHcloud Object Storage",
    icon: "mdi:cloud-outline",
    image: "/assets/icons/ovh.png",
  },
};
function normalizeProviderId(instanceLogiciel) {
  const raw = String(instanceLogiciel || "").trim();
  if (!raw) return "other";
  return BACKUP_PROVIDER_META[raw]?.id || raw.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "other";
}
function resolveProviderMeta(instanceLogiciel) {
  const known = BACKUP_PROVIDER_META[instanceLogiciel];
  if (known) return known;
  const label = String(instanceLogiciel || "").trim() || "Autre";
  return {
    id: normalizeProviderId(instanceLogiciel),
    label,
    icon: "mdi:backup-restore",
    image: null,
  };
}
export function buildBackupFleetRow(job) {
  const provider = resolveProviderMeta(job?.instanceLogiciel);
  const status = getBackupJobStatus(job);
  return {
    id: job?.id,
    clientId: job?.clientId,
    clientName: job?.clientName || "-",
    jobName: job?.nom || "-",
    jobType: pickBackupJobType(job),
    server: formatServeurLieLabel(job?.serveurLie, ""),
    destination: pickBackupJobDestination(job),
    instanceId: job?.instanceId ?? null,
    instanceName: job?.instanceName || job?.instanceLogiciel || "",
    instanceLogiciel: job?.instanceLogiciel || "",
    providerId: provider.id,
    providerName: provider.label,
    providerIcon: provider.icon,
    providerImage: provider.image,
    status,
    lastBackup:
      job?.last_backup_start ??
      job?.rawData?.last_backup_start ??
      job?.last_backup_date ??
      job?.rawData?.last_backup_date ??
      null,
    isMapped: Boolean(job?.isMapped),
    checkmkMapping: job?.checkmkMapping || null,
    hycuMapping: job?.hycuMapping || null,
    hycu_job_uuid: job?.hycu_job_uuid || job?.hycuMapping?.hycu_job_uuid || null,
    raw: job,
  };
}
export function buildBackupFleetFromJobs(jobs = []) {
  return (Array.isArray(jobs) ? jobs : [])
    .filter((job) => job?.type === "job")
    .map((job) => buildBackupFleetRow(job));
}
export function buildBackupFleetStats(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const clientIds = new Set();
  const providers = new Set();
  const statusCounts = {
    ok: 0,
    warning: 0,
    critical: 0,
    unmapped: 0,
    hycu: 0,
  };
  list.forEach((row) => {
    if (row.clientId != null) clientIds.add(row.clientId);
    if (row.providerId) providers.add(row.providerId);
    if (statusCounts[row.status] != null) statusCounts[row.status] += 1;
  });
  const issues = statusCounts.critical + statusCounts.warning;
  const healthScore =
    list.length === 0
      ? null
      : Math.max(0, Math.min(100, Math.round(((list.length - issues) / list.length) * 100)));
  return {
    total: list.length,
    clients: clientIds.size,
    providers: providers.size,
    issues,
    healthScore,
    statusCounts,
  };
}
export function groupBackupFleetByProvider(rows = []) {
  const groups = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const key = row.providerId || "other";
    if (!groups.has(key)) {
      groups.set(key, {
        providerId: key,
        providerName: row.providerName,
        providerIcon: row.providerIcon,
        providerImage: row.providerImage,
        list: [],
      });
    }
    groups.get(key).list.push(row);
  });
  return Array.from(groups.values()).sort((a, b) =>
    a.providerName.localeCompare(b.providerName, "fr"),
  );
}
const BACKUP_STATUS_SORT_ORDER = {
  critical: 0,
  warning: 1,
  ok: 2,
  unmapped: 3,
  hycu: 4,
};
export function sortBackupFleetRows(rows, sortBy, sortDirection = "asc") {
  const list = [...(Array.isArray(rows) ? rows : [])];
  const mult = sortDirection === "asc" ? 1 : -1;
  const compareStrings = (left, right) =>
    mult *
    String(left || "").localeCompare(String(right || ""), "fr", {
      sensitivity: "base",
    });
  const compareDates = (left, right) => {
    const leftTime = left ? new Date(left).getTime() : null;
    const rightTime = right ? new Date(right).getTime() : null;
    if (leftTime == null && rightTime == null) return 0;
    if (leftTime == null) return 1;
    if (rightTime == null) return -1;
    return mult * (leftTime - rightTime);
  };
  list.sort((a, b) => {
    const statusCmp = compareBackupJobsByStatus(a.raw, b.raw);
    if (statusCmp !== 0 && sortBy !== "status") return statusCmp;
    switch (sortBy) {
      case "clientName":
        return compareStrings(a.clientName, b.clientName);
      case "jobName":
        return compareStrings(a.jobName, b.jobName);
      case "instanceName":
        return compareStrings(a.instanceName, b.instanceName);
      case "jobsCount": {
        const left = Number(a.jobsCount) || 0;
        const right = Number(b.jobsCount) || 0;
        return mult * (left - right);
      }
      case "jobsMonitored": {
        const left = Number(a.jobsMonitored) || 0;
        const right = Number(b.jobsMonitored) || 0;
        return mult * (left - right);
      }
      case "jobsIssues": {
        const left = Number(a.jobsIssues) || 0;
        const right = Number(b.jobsIssues) || 0;
        return mult * (left - right);
      }
      case "version":
        return compareStrings(a.version, b.version);
      case "status": {
        const leftRank = BACKUP_STATUS_SORT_ORDER[a.status] ?? 99;
        const rightRank = BACKUP_STATUS_SORT_ORDER[b.status] ?? 99;
        return mult * (leftRank - rightRank);
      }
      case "providerName":
        return compareStrings(a.providerName, b.providerName);
      case "server":
        return compareStrings(a.server, b.server);
      case "lastBackup":
        return compareDates(a.lastBackup, b.lastBackup);
      default:
        return 0;
    }
  });
  return list;
}
export function filterBackupFleetRows(
  rows,
  {
    search = "",
    statusFilter = "all",
    providerFilter = "all",
    instanceId = null,
    clientId = null,
  } = {},
) {
  let filtered = Array.isArray(rows) ? [...rows] : [];
  const query = search.trim().toLowerCase();
  if (query) {
    filtered = filtered.filter(
      (row) =>
        row.clientName?.toLowerCase().includes(query) ||
        row.jobName?.toLowerCase().includes(query) ||
        row.jobType?.toLowerCase().includes(query) ||
        row.instanceName?.toLowerCase().includes(query) ||
        row.server?.toLowerCase().includes(query) ||
        row.destination?.toLowerCase().includes(query) ||
        row.providerName?.toLowerCase().includes(query) ||
        row.version?.toLowerCase().includes(query),
    );
  }
  if (instanceId != null && instanceId !== "") {
    filtered = filtered.filter(
      (row) =>
        String(row.instanceId) === String(instanceId) &&
        (clientId == null || String(row.clientId) === String(clientId)),
    );
  }
  if (statusFilter === "issues") {
    filtered = filtered.filter((row) => row.status === "critical" || row.status === "warning");
  } else if (statusFilter !== "all") {
    filtered = filtered.filter((row) => row.status === statusFilter);
  }
  if (providerFilter !== "all") {
    filtered = filtered.filter((row) => row.providerId === providerFilter);
  }
  return filtered;
}
function listClientBackupInstances(client) {
  const raw = client?.equipements?.Sauvegarde || client?.equipements?.Backup;
  return Array.isArray(raw?.instances) ? raw.instances : [];
}
function resolveInstanceName(instance) {
  return String(instance?.nom || instance?.name || instance?.logiciel || "").trim();
}
export function buildBackupJobFromInstance(client, instance, job) {
  const clientId = client?.id;
  const instanceId = instance?.id ?? instance?.instanceId;
  const jobId = job?.id || `job-${clientId}-${instanceId}-${job?.nom || ""}`;
  const checkmkMapping =
    job?.checkmkMapping && typeof job.checkmkMapping === "object"
      ? job.checkmkMapping
      : job?.checkmk_host_name || job?.checkmk_service_name
        ? {
            checkmk_host_name: job.checkmk_host_name || null,
            checkmk_site: job.checkmk_site || null,
            checkmk_service_name: job.checkmk_service_name || null,
            is_active: true,
          }
        : null;
  const hycuMapping =
    job?.hycuMapping && typeof job.hycuMapping === "object"
      ? job.hycuMapping
      : job?.hycu_job_uuid
        ? {
            hycu_job_uuid: job.hycu_job_uuid || null,
            hycu_job_name: job.hycu_job_name || null,
            is_active: true,
          }
        : null;
  const shaped = {
    id: jobId,
    clientId,
    clientName: client?.name || client?.nom || "-",
    type: "job",
    instanceId,
    instanceName: resolveInstanceName(instance) || instance?.logiciel || "",
    instanceLogiciel: instance?.logiciel || "",
    nom: job?.nom || "",
    typeBackup: pickBackupJobType(job),
    regularite: job?.regularite || "",
    horaire: job?.horaire || "",
    retention: job?.retention || "",
    destination: pickBackupJobDestination(job, instance),
    serveurLie: normalizeServeurLieList(job?.serveurLie),
    stockageLie: job?.stockageLie || "",
    replicationVers: job?.replicationVers || "",
    isDefault: job?.isDefault || false,
    actif: isBackupJobActive(job),
    checkmkMapping:
      checkmkMapping?.checkmk_host_name || checkmkMapping?.checkmk_service_name
        ? checkmkMapping
        : null,
    hycuMapping: hycuMapping?.hycu_job_uuid ? hycuMapping : null,
    hycu_job_uuid: job?.hycu_job_uuid || hycuMapping?.hycu_job_uuid || null,
    hycu_job_name: job?.hycu_job_name || hycuMapping?.hycu_job_name || null,
    last_backup_date: job?.last_backup_date ?? null,
    last_backup_start: job?.last_backup_start ?? null,
    last_backup_duration: job?.last_backup_duration ?? null,
    rawData: job,
  };
  shaped.isMapped = isBackupJobMapped(shaped) || Boolean(job?.isMapped);
  return shaped;
}
export function buildBackupFleetFromClients(clients = []) {
  const jobs = [];
  (Array.isArray(clients) ? clients : []).forEach((client) => {
    listClientBackupInstances(client).forEach((instance) => {
      (Array.isArray(instance?.jobs) ? instance.jobs : []).forEach((job) => {
        jobs.push(buildBackupJobFromInstance(client, instance, job));
      });
    });
  });
  return buildBackupFleetFromJobs(jobs);
}
export function buildBackupInstanceFleetFromClients(clients = []) {
  const rows = [];
  (Array.isArray(clients) ? clients : []).forEach((client) => {
    listClientBackupInstances(client).forEach((instance, index) => {
      const provider = resolveProviderMeta(instance?.logiciel);
      const jobs = Array.isArray(instance?.jobs) ? instance.jobs : [];
      const instanceId =
        instance?.id ??
        instance?.instanceId ??
        `instance-${client?.id}-${instance?.logiciel || index}`;
      const shapedJobs = jobs.map((job) =>
        buildBackupJobFromInstance(client, { ...instance, id: instanceId }, job),
      );
      let jobsMonitored = 0;
      let jobsIssues = 0;
      shapedJobs.forEach((job) => {
        const status = getBackupJobStatus(job);
        if (status === "unmapped" || status === "inactive") return;
        jobsMonitored += 1;
        if (status === "critical" || status === "warning") jobsIssues += 1;
      });
      rows.push({
        id: instanceId,
        clientId: client?.id,
        clientName: client?.name || client?.nom || "-",
        instanceName: resolveInstanceName(instance) || provider.label,
        logiciel: instance?.logiciel || "",
        server: instance?.server || "",
        version: instance?.version || "",
        expiration: instance?.expiration || "",
        jobsCount: instance?.jobsCount ?? jobs.length,
        jobsMonitored,
        jobsIssues,
        providerId: provider.id,
        providerName: provider.label,
        providerIcon: provider.icon,
        providerImage: provider.image,
        raw: instance,
      });
    });
  });
  return rows;
}
/** Payload de navigation vers InstanceDetail (depuis row fleet ou job). */
export function buildBackupInstanceDetailPayload(rowOrJob = {}) {
  // Une instance peut avoir un champ `nom` : ne pas la traiter comme un job.
  const isJob =
    rowOrJob?.type === "job" ||
    Boolean(rowOrJob?.jobName) ||
    (Boolean(rowOrJob?.nom) &&
      rowOrJob?.instanceId != null &&
      !rowOrJob?.instanceName &&
      !Array.isArray(rowOrJob?.jobs));
  const instanceId = isJob ? rowOrJob.instanceId : (rowOrJob.id ?? rowOrJob.instanceId);
  const instanceName = isJob
    ? rowOrJob.instanceName || rowOrJob.instanceLogiciel || ""
    : rowOrJob.instanceName || "";
  const logiciel = isJob
    ? rowOrJob.instanceLogiciel || rowOrJob.providerName || ""
    : rowOrJob.logiciel || rowOrJob.providerName || "";
  return {
    id: instanceId,
    instanceId,
    clientId: rowOrJob.clientId,
    clientName: rowOrJob.clientName || "",
    instanceName,
    logiciel,
    server: rowOrJob.server || "",
    version: rowOrJob.version || "",
    expiration: rowOrJob.expiration || "",
    jobsCount: rowOrJob.jobsCount,
    providerId: rowOrJob.providerId || null,
    providerName: rowOrJob.providerName || logiciel || "",
    providerIcon: rowOrJob.providerIcon || null,
    providerImage: rowOrJob.providerImage || null,
    focusJobId: isJob ? rowOrJob.id : null,
    raw: isJob ? null : rowOrJob.raw || null,
  };
}

export function findBackupInstanceInClients(
  clients,
  { instanceId, clientId, instanceName, logiciel } = {},
) {
  const list = Array.isArray(clients) ? clients : [];
  for (const client of list) {
    if (clientId != null && String(client.id) !== String(clientId)) continue;
    const instances = listClientBackupInstances(client);
    for (let index = 0; index < instances.length; index += 1) {
      const instance = instances[index];
      const resolvedId =
        instance?.id ??
        instance?.instanceId ??
        `instance-${client?.id}-${instance?.logiciel || index}`;
      const name = resolveInstanceName(instance);
      const idMatch = instanceId != null && String(resolvedId) === String(instanceId);
      const nameMatch =
        !instanceId && instanceName && name.toLowerCase() === String(instanceName).toLowerCase();
      const logicielMatch =
        !instanceId &&
        !instanceName &&
        logiciel &&
        String(instance?.logiciel || "").toLowerCase() === String(logiciel).toLowerCase();
      if (!idMatch && !nameMatch && !logicielMatch) continue;
      const provider = resolveProviderMeta(instance?.logiciel);
      const jobs = (Array.isArray(instance?.jobs) ? instance.jobs : []).map((job) =>
        buildBackupJobFromInstance(client, { ...instance, id: resolvedId }, job),
      );
      return {
        id: resolvedId,
        instanceId: resolvedId,
        clientId: client.id,
        clientName: client.name || client.nom || "",
        instanceName: name || provider.label,
        logiciel: instance?.logiciel || "",
        server: instance?.server || "",
        version: instance?.version || "",
        expiration: instance?.expiration || "",
        jobsCount: jobs.length,
        providerId: provider.id,
        providerName: provider.label,
        providerIcon: provider.icon,
        providerImage: provider.image,
        jobs,
        raw: instance,
      };
    }
  }
  return null;
}

export function buildBackupInstanceFleetStats(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const clientIds = new Set();
  const providers = new Set();
  let jobs = 0;
  list.forEach((row) => {
    if (row.clientId != null) clientIds.add(row.clientId);
    if (row.providerId) providers.add(row.providerId);
    jobs += Number(row.jobsCount) || 0;
  });
  return {
    total: list.length,
    clients: clientIds.size,
    providers: providers.size,
    jobs,
  };
}
