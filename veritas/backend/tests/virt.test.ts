/* eslint-disable @typescript-eslint/no-explicit-any -- fakes of the cloud clients */
import { describe, expect, it } from "vitest";
import {
  parseXml,
  readAwsInventory,
  signAwsRequest,
  xtext,
  xfind,
} from "../routes/integrations/virt/providers/aws.js";
import { azureOsLabel, readAzureInventory } from "../routes/integrations/virt/providers/azure.js";
import {
  hypervInventoryFrom,
  parseHypervOutput,
} from "../routes/integrations/virt/providers/hyperv.js";
import {
  backupStatusOf,
  buildVirtAlerts,
  inventoryEntries,
  planInventoryImport,
} from "../routes/integrations/virt/shared.js";
import { parseConnectionInput } from "../routes/integrations/virt/store.js";

const NOW = Date.parse("2026-12-12T10:00:00Z");

describe("AWS", () => {
  it("signe une requête comme le vecteur officiel get-vanilla", () => {
    const headers = signAwsRequest({
      method: "GET",
      host: "example.amazonaws.com",
      path: "/",
      region: "us-east-1",
      service: "service",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      now: new Date("2015-08-30T12:36:00Z"),
    });
    expect(headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
  });

  it("lit le XML EC2", () => {
    const doc = parseXml('<?xml version="1.0"?><R xmlns="x"><a><b>1 &amp; 2</b></a><c/></R>');
    expect(xtext(xfind(doc, "a"), "b")).toBe("1 & 2");
  });

  it("lit les instances, volumes, contrôles et AWS Backup", async () => {
    const xml = {
      DescribeInstances: `<DescribeInstancesResponse><reservationSet><item><instancesSet>
        <item><instanceId>i-1</instanceId><instanceType>t3.medium</instanceType>
          <instanceState><name>running</name></instanceState><privateIpAddress>10.0.0.5</privateIpAddress>
          <platformDetails>Windows</platformDetails><placement><availabilityZone>eu-west-3a</availabilityZone></placement>
          <tagSet><item><key>Name</key><value>ad01</value></item></tagSet></item>
        <item><instanceId>i-2</instanceId><instanceType>t3.medium</instanceType>
          <instanceState><name>stopped</name></instanceState><platformDetails>Linux/UNIX</platformDetails></item>
        <item><instanceId>i-3</instanceId><instanceState><name>terminated</name></instanceState></item>
      </instancesSet></item></reservationSet></DescribeInstancesResponse>`,
      DescribeVolumes: `<R><volumeSet><item><size>30</size><attachmentSet><item><instanceId>i-1</instanceId></item></attachmentSet></item>
        <item><size>70</size><attachmentSet><item><instanceId>i-1</instanceId></item></attachmentSet></item></volumeSet></R>`,
      DescribeInstanceTypes: `<R><instanceTypeSet><item><instanceType>t3.medium</instanceType>
        <vCpuInfo><defaultVCpus>2</defaultVCpus></vCpuInfo><memoryInfo><sizeInMiB>4096</sizeInMiB></memoryInfo></item></instanceTypeSet></R>`,
      DescribeInstanceStatus: `<R><instanceStatusSet><item><instanceId>i-1</instanceId>
        <systemStatus><status>ok</status></systemStatus><instanceStatus><status>impaired</status></instanceStatus></item></instanceStatusSet></R>`,
    };
    const fake = () => ({
      sts: async () =>
        parseXml(
          "<R><GetCallerIdentityResult><Account>123456789012</Account></GetCallerIdentityResult></R>",
        ),
      ec2: async (_region: string, action: string) => parseXml(xml[action as keyof typeof xml]),
      backup: async (_region: string, path: string) =>
        path === "/resources/"
          ? {
              Results: [
                {
                  ResourceArn: "arn:aws:ec2:eu-west-3:1:instance/i-1",
                  LastBackupTime: NOW / 1000 - 3600,
                },
              ],
            }
          : {
              BackupJobs: [
                {
                  ResourceArn: "arn:aws:ec2:eu-west-3:1:instance/i-2",
                  State: "FAILED",
                  CreationDate: NOW / 1000 - 7200,
                  StatusMessage: "Access denied",
                },
              ],
            },
    });
    const inv: any = await readAwsInventory({
      connection: { id: 4, config: { regions: ["eu-west-3"] }, backupMaxAgeHours: 48 },
      credentials: {},
      now: NOW,
      clientFactory: fake as any,
    });
    expect(inv.account.id).toBe("123456789012");
    expect(inv.guests).toHaveLength(2);
    const ad = inv.guests.find((g: any) => g.id === "i-1");
    expect(ad).toMatchObject({
      name: "ad01",
      ip: "10.0.0.5",
      os: "Windows",
      vcpu: 2,
      health: "critical",
      backupStatus: "ok",
    });
    expect(ad.memBytes).toBe(4096 * 1024 * 1024);
    expect(ad.diskBytes).toBe(100 * 1024 ** 3);
    const other = inv.guests.find((g: any) => g.id === "i-2");
    expect(other).toMatchObject({
      status: "stopped",
      os: "Linux",
      backupStatus: "failed",
      lastBackupError: "Access denied",
    });
  });
});

describe("Azure", () => {
  it("nomme l'OS depuis l'image", () => {
    expect(
      azureOsLabel("Windows", { offer: "WindowsServer", sku: "2022-datacenter-azure-edition" }),
    ).toBe("Windows Server 2022");
    expect(
      azureOsLabel("Linux", { offer: "0001-com-ubuntu-server-jammy", sku: "22_04-lts-gen2" }),
    ).toBe("Ubuntu 22.04");
    expect(azureOsLabel("Linux", { offer: "debian-12", sku: "12-gen2" })).toBe("Debian 12");
    expect(azureOsLabel("Linux", null)).toBe("Linux");
  });

  it("lit VM, tailles, disques, IP et Azure Backup", async () => {
    const vmId =
      "/subscriptions/s/resourceGroups/RG1/providers/Microsoft.Compute/virtualMachines/web01";
    const responses: Record<string, any[]> = {
      "virtualMachines?": [
        {
          id: vmId,
          name: "web01",
          location: "westeurope",
          properties: {
            vmId: "guid-1",
            hardwareProfile: { vmSize: "Standard_B2s" },
            storageProfile: {
              osDisk: { osType: "Linux" },
              imageReference: { offer: "debian-12", sku: "12" },
            },
          },
        },
      ],
      statusOnly: [
        { id: vmId, properties: { instanceView: { statuses: [{ code: "PowerState/running" }] } } },
      ],
      vmSizes: [{ name: "Standard_B2s", numberOfCores: 2, memoryInMB: 4096 }],
      disks: [
        { managedBy: vmId, properties: { diskSizeGB: 30 } },
        { managedBy: vmId, properties: { diskSizeGB: 64 } },
      ],
      networkInterfaces: [
        {
          properties: {
            virtualMachine: { id: vmId },
            ipConfigurations: [{ properties: { primary: true, privateIPAddress: "10.1.0.4" } }],
          },
        },
      ],
      "vaults?": [
        {
          id: "/subscriptions/s/resourceGroups/RG1/providers/Microsoft.RecoveryServices/vaults/v1",
          name: "v1",
        },
      ],
      backupProtectedItems: [
        {
          properties: {
            virtualMachineId: vmId,
            protectionState: "Protected",
            lastBackupStatus: "Failed",
            lastBackupTime: "2026-12-12T02:00:00Z",
            lastRecoveryPoint: "2026-12-11T02:00:00Z",
          },
        },
      ],
    };
    const fake = () => ({
      get: async () => ({ displayName: "Prod" }),
      list: async (path: string) => {
        if (path.includes("statusOnly")) return responses.statusOnly;
        const key = Object.keys(responses).find((k) => path.includes(k));
        return key ? responses[key] : [];
      },
    });
    const inv: any = await readAzureInventory({
      connection: { id: 7, config: { subscriptionId: "s" }, backupMaxAgeHours: 48 },
      credentials: {},
      now: NOW,
      clientFactory: fake as any,
    });
    expect(inv.account.label).toBe("Prod");
    expect(inv.guests[0]).toMatchObject({
      name: "web01",
      status: "running",
      ip: "10.1.0.4",
      os: "Debian 12",
      vcpu: 2,
      location: "RG1 · westeurope",
      backupStatus: "failed",
    });
    expect(inv.guests[0].diskBytes).toBe(94 * 1024 ** 3);
  });
});

describe("Hyper-V", () => {
  const output = `noise\nVERITAS_HYPERV_BEGIN\n${JSON.stringify({
    host: {
      name: "HV01",
      os: "Microsoft Windows Server 2022 Standard",
      ip: "10.0.0.2",
      logicalProcessors: 16,
      memBytes: 64 * 1024 ** 3,
      memFreeBytes: 16 * 1024 ** 3,
    },
    vms: [
      {
        id: "AAA-1",
        name: "dc01",
        state: "Running",
        vcpu: 2,
        memStartup: 4 * 1024 ** 3,
        ips: "10.0.0.10",
        diskBytes: 80 * 1024 ** 3,
        checkpoints: 2,
        oldestCheckpoint: "2026-11-01T00:00:00Z",
        guestOs: "Windows Server 2019 Standard",
        lastBackup: "2026-12-12T01:00:00Z",
        replicationHealth: "Normal",
        heartbeat: "Ok",
      },
      {
        id: "BBB-2",
        name: "old",
        state: "OffCritical",
        vcpu: 1,
        memStartup: 1024 ** 3,
        ips: [],
        checkpoints: 0,
        lastBackup: null,
      },
    ],
    volumes: { name: "D:", size: 1000, free: 50 },
  })}\nVERITAS_HYPERV_END`;

  it("lit le document du script et signale ses erreurs", () => {
    expect(parseHypervOutput(output).host.name).toBe("HV01");
    expect(() =>
      parseHypervOutput("VERITAS_HYPERV_ERROR The Hyper-V PowerShell module is not installed"),
    ).toThrow(/not installed/);
    expect(() => parseHypervOutput("rien")).toThrow(/no inventory/);
  });

  it("normalise hôte, VM, volumes, points de contrôle et sauvegardes", () => {
    const connection = {
      id: 3,
      backupMaxAgeHours: 48,
      storageWarnPercent: 85,
      storageCritPercent: 95,
      checkpointMaxAgeDays: 7,
      clientId: 1,
      provider: "hyperv",
    };
    const inv: any = hypervInventoryFrom(parseHypervOutput(output), { connection, now: NOW });
    expect(inv.hosts[0]).toMatchObject({
      name: "HV01",
      os: "Windows Server 2022 Standard",
      vcpu: 16,
      memPercent: 75,
    });
    expect(inv.guests[0]).toMatchObject({
      name: "dc01",
      ip: "10.0.0.10",
      status: "running",
      backupStatus: "ok",
      health: "ok",
    });
    expect(inv.guests[1]).toMatchObject({ health: "critical", backupStatus: "uncovered" });
    expect(inv.storages[0].usedPercent).toBe(95);

    const refToId = new Map([
      [inv.hosts[0].ref, "10"],
      [inv.guests[0].ref, "11"],
      [inv.guests[1].ref, "12"],
    ]);
    const alerts = buildVirtAlerts({ connection, inventory: inv, refToId, now: NOW });
    const keys = alerts
      .map((a: any) => `${a.equipmentId}:${a.meta.serviceKey}:${a.severity}`)
      .sort();
    expect(keys).toEqual(
      [
        "10:storage-D:-critical:critical",
        "11:checkpoint-old:warning",
        "12:health-critical:critical",
      ].sort(),
    );
    expect(alerts[0].queueItemId.startsWith("virt:3:")).toBe(true);
  });
});

describe("Import commun", () => {
  it("rattache par nom puis IP, ignore les serveurs liés à une autre source", () => {
    const inventory = {
      hosts: [],
      guests: [
        {
          ref: "aws:1:vm:i-1",
          id: "i-1",
          name: "ad01",
          kind: "ec2",
          status: "running",
          ip: "10.0.0.5",
          os: "Windows",
          vcpu: 2,
          memBytes: 4 * 1024 ** 3,
        },
        {
          ref: "aws:1:vm:i-2",
          id: "i-2",
          name: "web",
          kind: "ec2",
          status: "running",
          ip: "10.0.0.6",
        },
      ],
    };
    const existing = [
      // Same name, but already a Proxmox VM: must not be taken.
      { id: "p", name: "web", data: { name: "web", proxmox: { ref: "pve:1:vm:100" } } },
      { id: "s1", name: "SRV-AD01", data: { name: "SRV-AD01", ip: "10.0.0.5", memoire: "6" } },
      { id: "gone", name: "x", data: { aws: { ref: "aws:1:vm:i-9" } } },
    ];
    const plan = planInventoryImport({
      provider: "aws",
      connectionId: 1,
      connectionName: "AWS",
      entries: inventoryEntries(inventory),
      existing,
      now: "t",
    });
    expect(plan.inserts.map((i: any) => i.name)).toEqual(["web"]);
    const ad = plan.updates.find((u: any) => u.id === "s1");
    expect(ad?.data.aws.matchedBy).toBe("ip");
    expect(ad?.data.memoire).toBe("6");
    expect(ad?.data.systeme).toBe("Windows");
    expect(plan.updates.find((u: any) => u.id === "gone")?.data.aws.missing).toBe(true);

    const keep = planInventoryImport({
      provider: "aws",
      connectionId: 1,
      connectionName: "AWS",
      entries: [],
      existing,
      now: "t",
      markMissing: false,
    });
    expect(keep.updates).toHaveLength(0);
  });

  it("calcule l'état de sauvegarde", () => {
    expect(backupStatusOf({ covered: true, lastBackupAt: null, maxAgeHours: 24, now: NOW })).toBe(
      "missing",
    );
    expect(
      backupStatusOf({
        covered: true,
        lastBackupAt: "2026-12-01T00:00:00Z",
        maxAgeHours: 24,
        now: NOW,
      }),
    ).toBe("stale");
    expect(backupStatusOf({ covered: false, lastBackupAt: null, maxAgeHours: 24, now: NOW })).toBe(
      "uncovered",
    );
  });

  it("valide les paramètres de chaque fournisseur", () => {
    expect(
      parseConnectionInput({
        provider: "aws",
        name: "a",
        secret: "s",
        config: { accessKeyId: "AKIAABCDEFGHIJKLMNOP", regions: "eu-west-3, us-east-1" },
      }).errors,
    ).toEqual([]);
    expect(
      parseConnectionInput({
        provider: "aws",
        name: "a",
        secret: "s",
        config: { accessKeyId: "x", regions: "mars-1" },
      }).errors.length,
    ).toBe(2);
    expect(
      parseConnectionInput({
        provider: "hyperv",
        name: "h",
        config: { agentId: "1b4e28ba-2fa1-11d2-883f-0016d3cca427" },
      }).errors,
    ).toEqual([]);
    expect(
      parseConnectionInput({ provider: "azure", name: "z", secret: "s", config: { tenantId: "x" } })
        .errors.length,
    ).toBe(3);
  });
});
