/**
 * Azure: virtual machines of one subscription (size, disks, private IP, power state) and
 * their Azure Backup state in Recovery Services vaults, read with an app registration
 * (client credentials) that has the Reader role on the subscription.
 */
import { backupStatusOf } from "../shared.js";

const TIMEOUT_MS = 20_000;
const ARM = "https://management.azure.com";
const API = {
  compute: "2024-07-01",
  disks: "2024-03-02",
  network: "2024-05-01",
  vaults: "2023-04-01",
  subscription: "2022-12-01",
};

export function createAzureClient({ tenantId, appId, secret, fetchImpl = fetch }) {
  let token = null;
  let tokenExpires = 0;

  async function getToken() {
    if (token && Date.now() < tokenExpires - 60_000) return token;
    let res;
    try {
      res = await fetchImpl(
        `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
        {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: appId,
            client_secret: secret,
            scope: `${ARM}/.default`,
            grant_type: "client_credentials",
          }).toString(),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch (error) {
      const err = new Error(`login.microsoftonline.com unreachable: ${error?.message || error}`);
      err.code = "UNREACHABLE";
      throw err;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
      const err = new Error(
        `Azure sign-in refused: ${body.error || res.status}${body.error_description ? ` - ${String(body.error_description).split("\r\n")[0]}` : ""}`,
      );
      err.status = 401;
      throw err;
    }
    token = body.access_token;
    tokenExpires = Date.now() + (Number(body.expires_in) || 3600) * 1000;
    return token;
  }

  async function get(pathOrUrl) {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${ARM}${pathOrUrl}`;
    let res;
    try {
      res = await fetchImpl(url, {
        headers: { authorization: `Bearer ${await getToken()}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (error?.status) throw error;
      const err = new Error(`management.azure.com unreachable: ${error?.message || error}`);
      err.code = "UNREACHABLE";
      throw err;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        `Azure ${res.status}: ${body?.error?.code || ""} ${body?.error?.message || ""}`.trim(),
      );
      err.status = res.status;
      err.azureCode = body?.error?.code || null;
      throw err;
    }
    return body;
  }

  /** Every page of a list call. */
  async function list(path) {
    const out = [];
    let next = path;
    for (let page = 0; next && page < 50; page += 1) {
      const body = await get(next);
      out.push(...(body.value || []));
      next = body.nextLink || null;
    }
    return out;
  }

  return { get, list, getToken };
}

const lower = (v) => String(v || "").toLowerCase();

/** "WindowsServer" / "2022-datacenter-azure-edition" → "Windows Server 2022", etc. */
export function azureOsLabel(osType, image) {
  const offer = lower(image?.offer);
  const sku = lower(image?.sku);
  if (lower(osType) === "windows") {
    const year = `${offer} ${sku}`.match(/(20\d\d)/);
    if (offer.includes("windows-1") || /win1[01]/.test(sku)) {
      const v = `${offer} ${sku}`.match(/win(?:dows-)?(1[01])/);
      return v ? `Windows ${v[1]}` : "Windows";
    }
    return year ? `Windows Server ${year[1]}` : "Windows";
  }
  if (offer.includes("ubuntu")) {
    const v = `${sku} ${offer}`.match(/(\d\d)[._](\d\d)/);
    return v ? `Ubuntu ${v[1]}.${v[2]}` : "Ubuntu";
  }
  if (offer.includes("debian")) {
    const v = sku.match(/^(\d+)/) || offer.match(/debian-(\d+)/);
    return v ? `Debian ${v[1]}` : "Debian";
  }
  if (offer.includes("rhel")) return "Red Hat Enterprise Linux";
  if (offer.includes("centos")) return "CentOS";
  if (offer.includes("sles") || offer.includes("suse")) return "SUSE Linux";
  if (offer.includes("alma")) return "AlmaLinux";
  if (offer.includes("rocky")) return "Rocky Linux";
  return lower(osType) === "linux" ? "Linux" : osType || null;
}

function powerState(statuses) {
  const code = (statuses || []).map((s) => s.code || "").find((c) => c.startsWith("PowerState/"));
  const state = code ? code.slice("PowerState/".length) : null;
  const map = {
    running: "running",
    stopped: "stopped",
    deallocated: "stopped",
    deallocating: "stopped",
    starting: "other",
    stopping: "other",
  };
  return { status: map[state] || "other", label: state || "unknown" };
}

export async function testAzure(credentials, subscriptionId) {
  const client = createAzureClient(credentials);
  const sub = await client.get(`/subscriptions/${subscriptionId}?api-version=${API.subscription}`);
  return { subscription: sub.displayName || subscriptionId, state: sub.state || null };
}

/** Normalised inventory (see shared.js) of one Azure subscription. */
export async function readAzureInventory({
  connection,
  credentials,
  now = Date.now(),
  clientFactory = createAzureClient,
}) {
  const client = clientFactory(credentials);
  const sub = `/subscriptions/${connection.config.subscriptionId}`;
  const warnings = [];

  let subscriptionName = null;
  try {
    subscriptionName =
      (await client.get(`${sub}?api-version=${API.subscription}`)).displayName || null;
  } catch (error) {
    if (error.status === 401 || error.code === "UNREACHABLE") throw error;
    if (error.status === 403 || error.status === 404) throw error;
    warnings.push(`subscription: ${error.message}`);
  }

  const vms = await client.list(
    `${sub}/providers/Microsoft.Compute/virtualMachines?api-version=${API.compute}`,
  );
  const statusById = new Map();
  try {
    for (const vm of await client.list(
      `${sub}/providers/Microsoft.Compute/virtualMachines?api-version=${API.compute}&statusOnly=true`,
    )) {
      statusById.set(lower(vm.id), vm.properties?.instanceView?.statuses || []);
    }
  } catch (error) {
    warnings.push(`power states: ${error.message}`);
  }

  const sizes = new Map();
  for (const location of [...new Set(vms.map((v) => v.location).filter(Boolean))]) {
    try {
      for (const s of await client.list(
        `${sub}/providers/Microsoft.Compute/locations/${location}/vmSizes?api-version=${API.compute}`,
      )) {
        sizes.set(`${location}|${lower(s.name)}`, { vcpu: s.numberOfCores, memMB: s.memoryInMB });
      }
    } catch (error) {
      warnings.push(`VM sizes ${location}: ${error.message}`);
    }
  }

  const diskGb = new Map();
  try {
    for (const d of await client.list(
      `${sub}/providers/Microsoft.Compute/disks?api-version=${API.disks}`,
    )) {
      const owner = lower(d.managedBy);
      if (owner)
        diskGb.set(owner, (diskGb.get(owner) || 0) + (Number(d.properties?.diskSizeGB) || 0));
    }
  } catch (error) {
    warnings.push(`disks: ${error.message}`);
  }

  const ipByVm = new Map();
  try {
    for (const nic of await client.list(
      `${sub}/providers/Microsoft.Network/networkInterfaces?api-version=${API.network}`,
    )) {
      const vmId = lower(nic.properties?.virtualMachine?.id);
      if (!vmId) continue;
      const configs = nic.properties?.ipConfigurations || [];
      const primary = configs.find((c) => c.properties?.primary) || configs[0];
      const ip = primary?.properties?.privateIPAddress;
      if (ip && (!ipByVm.has(vmId) || nic.properties?.primary)) ipByVm.set(vmId, ip);
    }
  } catch (error) {
    warnings.push(`network interfaces: ${error.message}`);
  }

  // Azure Backup: protected VM items of every Recovery Services vault.
  let backups = null;
  try {
    backups = new Map();
    const vaults = await client.list(
      `${sub}/providers/Microsoft.RecoveryServices/vaults?api-version=${API.vaults}`,
    );
    for (const vault of vaults) {
      const filter = encodeURIComponent(
        "backupManagementType eq 'AzureIaasVM' and itemType eq 'VM'",
      );
      for (const item of await client.list(
        `${vault.id}/backupProtectedItems?api-version=${API.vaults}&$filter=${filter}`,
      )) {
        const p = item.properties || {};
        const vmId = lower(p.virtualMachineId || p.sourceResourceId);
        if (!vmId) continue;
        backups.set(vmId, {
          vault: vault.name,
          state: p.protectionState || null,
          lastStatus: p.lastBackupStatus || null,
          lastBackupTime: p.lastBackupTime || null,
          lastRecoveryPoint: p.lastRecoveryPoint || null,
        });
      }
    }
  } catch (error) {
    backups = null;
    warnings.push(`Azure Backup: ${error.message}`);
  }

  const guests = vms.map((vm) => {
    const id = lower(vm.id);
    const props = vm.properties || {};
    const statuses = statusById.get(id) || props.instanceView?.statuses || [];
    const power = powerState(statuses);
    const size = sizes.get(`${vm.location}|${lower(props.hardwareProfile?.vmSize)}`) || {};
    const storage = props.storageProfile || {};
    const declaredGb =
      (Number(storage.osDisk?.diskSizeGB) || 0) +
      (storage.dataDisks || []).reduce((sum, d) => sum + (Number(d.diskSizeGB) || 0), 0);
    const gb = diskGb.get(id) || declaredGb;
    const error = statuses.find((s) => s.level === "Error");
    const b = backups ? backups.get(id) : null;
    const covered = Boolean(b && b.state && b.state !== "ProtectionStopped");
    const failed = b && /fail/i.test(b.lastStatus || "");
    const lastBackupAt = b
      ? failed
        ? b.lastRecoveryPoint
        : b.lastBackupTime || b.lastRecoveryPoint
      : null;
    const resourceGroup = (vm.id.match(/resourceGroups\/([^/]+)/i) || [])[1] || null;
    return {
      ref: `azure:${connection.id}:vm:${id}`,
      id: props.vmId || vm.id,
      name: vm.name,
      kind: "azure-vm",
      status: power.status,
      statusLabel: power.label,
      location: [resourceGroup, vm.location].filter(Boolean).join(" · "),
      ip: ipByVm.get(id) || null,
      os: azureOsLabel(storage.osDisk?.osType, storage.imageReference),
      vcpu: size.vcpu || null,
      memBytes: size.memMB ? size.memMB * 1024 * 1024 : null,
      diskBytes: gb ? gb * 1024 ** 3 : null,
      instanceType: props.hardwareProfile?.vmSize || null,
      health: error ? "critical" : "ok",
      healthDetail: error ? error.message || error.displayStatus || error.code : null,
      backupCovered: backups ? covered : null,
      lastBackupAt: lastBackupAt || null,
      lastBackupError: failed ? `Azure Backup: ${b.lastStatus}` : null,
      backupStatus: backups
        ? backupStatusOf({
            covered,
            lastBackupAt,
            lastFailedAt: failed ? b.lastBackupTime || new Date(now).toISOString() : null,
            maxAgeHours: connection.backupMaxAgeHours,
            now,
          })
        : null,
      backupVault: b?.vault || null,
      checkpoints: null,
    };
  });

  return {
    provider: "azure",
    account: {
      id: connection.config.subscriptionId,
      label: subscriptionName || connection.config.subscriptionId,
    },
    hosts: [],
    guests,
    storages: [],
    warnings,
    readAt: new Date(now).toISOString(),
  };
}
