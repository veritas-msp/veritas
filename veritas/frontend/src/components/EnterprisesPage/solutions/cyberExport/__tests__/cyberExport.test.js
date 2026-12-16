import { describe, expect, it, vi } from "vitest";
import { csvCell, daysUntil, exportFileSlug, sectionToCsv } from "../cyberExportFormat";
import {
  buildAntispamSection,
  buildAntivirusSection,
  buildCyberTableSection,
  buildMicrosoftTenantSection,
} from "../cyberExportSections";
import { buildCyberExportPdf, sanitizePdfText } from "../cyberExportPdf";

vi.mock("../cyberExportLoaders", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    loadAntivirusExportData: vi.fn(async (client, item) => ({
      dashboard: {
        sections: {
          company: { data: { name: item.companyName } },
          endpoints: { items: [{ id: "e1", name: "PC-01", ip: "10.0.0.1" }], total: 1 },
        },
      },
      eventLog: [],
      lastSync: "2026-12-15T08:00:00.000Z",
    })),
    loadAntispamExportData: vi.fn(async () => ({ dashboard: null, error: "Clé refusée" })),
    loadMicrosoftTenantExportData: vi.fn(async () => ({ snapshot: null, mfaDetails: [] })),
  };
});

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY).toISOString();

describe("CSV des exports Cyber & Cloud", () => {
  it("échappe les cellules et neutralise les formules", () => {
    expect(csvCell("Mairie ; Yvrac")).toBe('"Mairie ; Yvrac"');
    expect(csvCell('Dit "bonjour"')).toBe('"Dit ""bonjour"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-12")).toBe("-12");
    expect(csvCell("-rm")).toBe("'-rm");
    expect(csvCell("—")).toBe("");
    expect(csvCell("-")).toBe("");
    expect(csvCell(0)).toBe("0");
  });

  it("donne un CSV simple pour une vue tableau", () => {
    const section = buildCyberTableSection("NDD", [
      { nom: "exemple.fr", registrar: "OVH", expiration: "2027-03-01", autoRenew: true },
    ]);
    const csv = sectionToCsv(section);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trim().split("\r\n");
    expect(lines[0]).toBe("Domaine;Registrar;Expiration;Renouvellement;Zone DNS");
    expect(lines[1]).toMatch(/^exemple\.fr;OVH;01\/03\/2027;Auto;$/);
    expect(lines).toHaveLength(2);
  });

  it("empile synthèse et listes pour un tableau de bord", () => {
    const csv = sectionToCsv(
      {
        title: "Antivirus",
        subtitle: "Bitdefender GravityZone · Mairie",
        kpis: [{ label: "Postes", value: 3, hint: "Inventaire réseau" }],
        tables: [
          { title: "Postes", columns: ["Poste"], rows: [["PC-01"]] },
          { title: "Quarantaine", columns: ["Fichier"], rows: [] },
        ],
      },
      { clientName: "Mairie" },
    );
    expect(csv).toContain("Antivirus\r\nEntreprise;Mairie\r\n");
    expect(csv).toContain("Synthèse\r\nIndicateur;Valeur;Détail\r\nPostes;3;Inventaire réseau");
    expect(csv).toContain("Postes\r\nPoste\r\nPC-01");
    expect(csv).toContain("Quarantaine\r\nFichier\r\nAucune donnée");
  });

  it("forme des noms de fichiers sans accents", () => {
    expect(exportFileSlug("Certificats SSL — Mairie d'Yvrac")).toBe(
      "certificats-ssl-mairie-d-yvrac",
    );
    expect(exportFileSlug("", "export")).toBe("export");
    expect(daysUntil(inDays(10))).toBe(10);
    expect(daysUntil("pas une date")).toBeNull();
  });
});

describe("sections d'export", () => {
  it("compte les certificats expirés, bientôt expirés et en erreur", () => {
    const section = buildCyberTableSection("CertificatsSSL", [
      { hostname: "a.fr", port: 443, expiration: inDays(-2) },
      { hostname: "b.fr", port: 443, expiration: inDays(12) },
      { hostname: "c.fr", port: 443, expiration: inDays(200), error: "timeout" },
    ]);
    const kpi = (label) => section.kpis.find((entry) => entry.label === label)?.value;
    expect(kpi("Certificats")).toBe(3);
    expect(kpi("Expirés")).toBe(1);
    expect(kpi("Expirent sous 30 j")).toBe(1);
    expect(kpi("En erreur")).toBe(1);
    expect(section.tables[0].columns[0]).toBe("Nom d'hôte");
    expect(section.tables[0].rows.map((row) => row[0])).toEqual(["a.fr", "b.fr", "c.fr"]);
  });

  it("reprend les postes enrichis, les politiques et l'historique de l'antivirus", () => {
    const section = buildAntivirusSection({
      item: { companyId: "c1", mappingMode: "dedicated" },
      data: {
        dashboard: {
          sections: {
            company: { data: { name: "Mairie" } },
            endpoints: {
              items: [
                { id: "e1", name: "SRV-AD", os: "Windows Server 2022", ip: "10.0.0.2" },
                { id: "e2", name: "PC-02", ip: "10.0.0.3" },
              ],
            },
            policies: { items: [{ id: "p1", name: "Standard" }] },
            incidents: { total: 2 },
          },
        },
        enrichedEndpoints: [
          { id: "e2", isManaged: true, malwareDetected: true, policy: { id: "p1", applied: true } },
        ],
        enrichedSummary: { total: 2, infected: 1 },
        eventLog: [
          { id: "x", at: "2026-12-14T10:00:00Z", type: "infected", endpointName: "PC-02" },
        ],
      },
    });
    expect(section.subtitle).toBe("Bitdefender GravityZone · Mairie");
    const endpoints = section.tables.find((table) => table.id === "endpoints");
    expect(endpoints.rows).toEqual([
      ["Serveur", "SRV-AD", "Windows Server 2022", "10.0.0.2", "Non", "Non"],
      ["Poste", "PC-02", "", "10.0.0.3", "Oui", "Oui"],
    ]);
    const policies = section.tables.find((table) => table.id === "policies");
    expect(policies.rows).toEqual([["Standard", "1", "1 / 1"]]);
    const history = section.tables.find((table) => table.id === "history");
    expect(history.rows[0][1]).toBe("Infection");
    expect(section.kpis.find((kpi) => kpi.label === "Santé")).toMatchObject({
      value: "1/2",
      hint: "50 % sains",
    });
  });

  it("signale l'absence de données plutôt que des tableaux vides", () => {
    const section = buildAntivirusSection({ item: { companyId: "c1" }, data: null });
    expect(section.tables).toEqual([]);
    expect(section.notes.join(" ")).toMatch(/Aucune donnée GravityZone/);
  });

  it("garde domaines et utilisateurs de l'antispam, plus les listes non vides", () => {
    const section = buildAntispamSection({
      item: { customerId: "42" },
      data: {
        dashboard: {
          sections: {
            customer: { data: { id: "42", name: "Mairie", domain: "mairie.fr" } },
            users: { items: [{ email: "a@mairie.fr", name: "A" }], total: 1 },
            licenses: { summary: { total: 10, used: 4 } },
          },
        },
        eventLog: [],
      },
    });
    expect(section.tables.map((table) => table.id)).toEqual([
      "domains",
      "users",
      "licenses",
      "emails",
      "history",
    ]);
    expect(section.kpis.find((kpi) => kpi.label === "Licences disponibles").value).toBe(6);
  });

  it("liste licences et utilisateurs du tenant Microsoft", () => {
    const section = buildMicrosoftTenantSection({
      item: { tenantId: "11111111-2222-3333-4444-555555555555", tenantName: "Mairie" },
      client: { name: "Mairie" },
      data: {
        snapshot: {
          users: [{ name: "Bob", email: "bob@mairie.fr" }],
          licences: [{ skuPartNumber: "O365_BUSINESS_PREMIUM", total: 5, utilisees: 3 }],
        },
        mfaDetails: [],
      },
    });
    const licenses = section.tables.find((table) => table.id === "licenses");
    expect(licenses.rows[0].slice(2)).toEqual(["5", "3", "2", "60 %"]);
    const users = section.tables.find((table) => table.id === "users");
    expect(users.rows[0].slice(0, 3)).toEqual(["Bob", "bob@mairie.fr", "Actif"]);
  });
});

describe("PDF des exports Cyber & Cloud", () => {
  it("remplace les caractères absents des polices du PDF", () => {
    expect(sanitizePdfText("12 345 → OK ≥ 2")).toBe("12 345 -> OK >= 2");
    expect(sanitizePdfText("Écran l’été…")).toBe("Écran l’été…");
    expect(sanitizePdfText("日本")).toBe("??");
  });

  it("répète les pages pour une longue liste", () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`PC-${i}`, `10.0.0.${i}`, "Oui"]);
    const doc = buildCyberExportPdf({
      title: "Cyber & Cloud",
      clientName: "Mairie",
      sections: [
        { title: "Antivirus", kpis: [{ label: "Postes", value: 120 }], tables: [] },
        {
          title: "Postes",
          tables: [{ title: "Postes", columns: ["Poste", "IP", "Géré"], rows }],
        },
      ],
    });
    expect(doc.getNumberOfPages()).toBeGreaterThan(3);
    const output = doc.output();
    expect(output).toContain("(PC-119)");
    expect(output).toContain("Sommaire");
  });
  it("pose une section vide à la suite de la précédente", () => {
    const doc = buildCyberExportPdf({
      title: "Cyber & Cloud",
      sections: [
        { title: "Antispam", notes: ["Aucune solution configurée pour cette entreprise."] },
        { title: "Licences", tables: [{ title: "Licences", columns: ["Nom"], rows: [] }] },
        {
          title: "Certificats",
          tables: [{ title: "Certificats", columns: ["Hôte"], rows: [["a.fr"]] }],
        },
      ],
    });
    // Page de garde, puis Antispam et Licences ensemble, puis Certificats.
    expect(doc.getNumberOfPages()).toBe(3);
  });
});

describe("export global Cyber & Cloud", () => {
  it("suit l'ordre des rubriques, le filtre de site et l'édition", async () => {
    const { buildCyberCloudSections } = await import("../useCyberCloudExport");
    const sections = await buildCyberCloudSections({
      client: { id: 7, name: "Mairie" },
      siteFilter: "Bordeaux",
      bricksByType: {
        Antivirus: {
          label: "Antivirus",
          items: [
            { companyId: "c1", nom: "Bitdefender", location: "Bordeaux" },
            { nom: "ESET (manuel)", location: "Bordeaux" },
            { companyId: "c2", location: "Paris" },
          ],
        },
        Antispam: { label: "Antispam", items: [{ customerId: "9", site: "Bordeaux" }] },
        TenantMicrosoft: { label: "Tenant Microsoft", proOnly: true, items: [{ tenantId: "t" }] },
        NDD: { label: "Nom de domaine", items: [{ nom: "a.fr", location: "Paris" }] },
        CertificatsSSL: { label: "Certificats SSL", items: [] },
        GoogleWorkspace: { label: "Google Workspace", comingSoon: true, items: [] },
      },
    });
    expect(sections.map((section) => section.title)).toEqual([
      "Antivirus · Bitdefender",
      "Antivirus · ESET (manuel)",
      "Antispam",
      "Tenant Microsoft",
      "Nom de domaine",
      "Certificats SSL",
    ]);
    expect(sections[1].notes[0]).toMatch(/sans intégration/);
    expect(sections[2].notes).toContain("Clé refusée");
    expect(sections[3].notes[0]).toMatch(/Aucune solution configurée/);
    expect(sections[4].tables[0].rows).toEqual([]);

    const community = await buildCyberCloudSections({
      client: { id: 7 },
      isCommunity: true,
      bricksByType: {
        TenantMicrosoft: { label: "Tenant", proOnly: true, items: [{ tenantId: "t" }] },
      },
    });
    expect(community).toEqual([]);
  });
});
