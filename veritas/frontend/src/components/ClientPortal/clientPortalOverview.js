export const PORTAL_INFRA_CATALOG = [
  {
    type: "internet",
    labelKey: "internet",
    icon: "mdi:web",
    moduleKeys: ["Internet"],
  },
  {
    type: "firewall",
    labelKey: "firewall",
    icon: "mdi:shield-lock",
    moduleKeys: ["Firewall", "Firewalls"],
  },
  {
    type: "servers",
    labelKey: "servers",
    icon: "mdi:server",
    moduleKeys: ["Servers"],
  },
  {
    type: "stockage",
    labelKey: "stockage",
    icon: "mdi:harddisk",
    moduleKeys: ["Storage", "NAS"],
  },
  {
    type: "switch",
    labelKey: "switch",
    icon: "mdi:lan",
    moduleKeys: ["Switch"],
  },
  {
    type: "wifi",
    labelKey: "wifi",
    icon: "mdi:wifi",
    moduleKeys: ["BorneWifi", "WiFi"],
  },
  {
    type: "alimentation",
    labelKey: "alimentation",
    icon: "mdi:power-plug",
    moduleKeys: ["Alimentation"],
  },
  {
    type: "routeur",
    labelKey: "routeur",
    icon: "mdi:router-wireless",
    moduleKeys: ["Routeur"],
  },
  {
    type: "toip",
    labelKey: "toip",
    icon: "mdi:phone-voip",
    moduleKeys: ["TOIP"],
  },
];
export const PORTAL_CLOUD_CATALOG = [
  {
    type: "o365",
    labelKey: "o365",
    icon: "mdi:microsoft-office",
    moduleKeys: ["Office365", "O365"],
  },
  {
    type: "save",
    labelKey: "save",
    icon: "mdi:backup-restore",
    moduleKeys: ["Backup"],
  },
  {
    type: "antivirus",
    labelKey: "antivirus",
    icon: "mdi:shield-check",
    moduleKeys: ["Antivirus"],
  },
  {
    type: "antispam",
    labelKey: "antispam",
    icon: "mdi:email-lock",
    moduleKeys: ["Antispam"],
  },
  {
    type: "ndd",
    labelKey: "ndd",
    icon: "mdi:domain",
    moduleKeys: ["NDD"],
  },
];
function isComputerMonitored(computer) {
  return Boolean(
    computer?.monitored ||
    computer?.agentManaged ||
    computer?.checkmk_host_name ||
    computer?.agent_id ||
    computer?.agentId,
  );
}
function isComputerRmm(computer) {
  return Boolean(computer?.agent_id || computer?.agentId || computer?.agentManaged);
}
export function computeWorkstationOverview(computers = [], mappedComputers = []) {
  const source = mappedComputers.length ? mappedComputers : computers;
  const total = source.length;
  let rmmManaged = 0;
  let monitored = 0;
  source.forEach((item) => {
    if (isComputerRmm(item)) rmmManaged += 1;
    if (isComputerMonitored(item)) monitored += 1;
  });
  return {
    total,
    rmmManaged,
    monitored,
  };
}
