import { describe, expect, it } from "vitest";

import {
  ADMIN_ROLE_DOMAINS,
  adminRoleDomain,
  adminRoleLabel,
  adminRolesRank,
  groupAdminRoles,
} from "../adminRoles";
import { getTenantDetailCopy } from "../tenantDetailI18n";

const domainOf = (role) => adminRoleDomain(role).key;

describe("domaine des rôles d'administration Entra", () => {
  it("reconnaît les rôles courants sous leur nom Microsoft Graph", () => {
    expect(domainOf("Global Administrator")).toBe("global");
    expect(domainOf("Company Administrator")).toBe("global");
    expect(domainOf("Privileged Role Administrator")).toBe("privileged");
    expect(domainOf("Security Administrator")).toBe("security");
    expect(domainOf("Conditional Access Administrator")).toBe("conditionalAccess");
    expect(domainOf("Privileged Authentication Administrator")).toBe("authentication");
    expect(domainOf("Hybrid Identity Administrator")).toBe("hybrid");
    expect(domainOf("User Administrator")).toBe("users");
    expect(domainOf("Exchange Recipient Administrator")).toBe("exchange");
    expect(domainOf("SharePoint Administrator")).toBe("sharepoint");
    expect(domainOf("Teams Communications Administrator")).toBe("teamsVoice");
    expect(domainOf("Teams Administrator")).toBe("teams");
    expect(domainOf("Intune Administrator")).toBe("intune");
    expect(domainOf("Cloud Device Administrator")).toBe("devices");
    expect(domainOf("Cloud Application Administrator")).toBe("apps");
    expect(domainOf("Groups Administrator")).toBe("groups");
    expect(domainOf("Helpdesk Administrator")).toBe("helpdesk");
    expect(domainOf("Password Administrator")).toBe("helpdesk");
    expect(domainOf("Billing Administrator")).toBe("billing");
    expect(domainOf("License Administrator")).toBe("licenses");
    expect(domainOf("Compliance Administrator")).toBe("compliance");
    expect(domainOf("Power Platform Administrator")).toBe("powerPlatform");
    expect(domainOf("Fabric Administrator")).toBe("powerBi");
    expect(domainOf("Office Apps Administrator")).toBe("officeApps");
    expect(domainOf("Printer Administrator")).toBe("printers");
    expect(domainOf("Attack Simulation Administrator")).toBe("attackSimulation");
    expect(domainOf("Reports Reader")).toBe("reports");
    expect(domainOf("Global Reader")).toBe("reader");
    expect(domainOf("Security Reader")).toBe("reader");
  });

  it("laisse un rôle inconnu ou générique hors des domaines", () => {
    expect(domainOf("Knowledge Administrator")).toBe("other");
    expect(domainOf("Administrator")).toBe("other");
    expect(domainOf("")).toBe("other");
  });

  it("a un libellé court pour chaque domaine, en français et en anglais", () => {
    for (const locale of ["fr", "en"]) {
      const labels = getTenantDetailCopy(locale).users.adminRoles;
      for (const domain of ADMIN_ROLE_DOMAINS) expect(labels[domain.key]).toBeTruthy();
      expect(labels.other).toBeTruthy();
    }
  });
});

describe("rôles d'un compte", () => {
  const labels = getTenantDetailCopy("fr").users.adminRoles;

  it("regroupe par domaine, du plus large au plus étroit", () => {
    const groups = groupAdminRoles([
      "Billing Administrator",
      "Exchange Recipient Administrator",
      "Global Administrator",
      "Exchange Administrator",
      "Knowledge Administrator",
    ]);
    expect(groups.map((group) => group.domain)).toEqual(["global", "exchange", "billing", "other"]);
    expect(groups[1].roles).toEqual(["Exchange Recipient Administrator", "Exchange Administrator"]);
    expect(groups.map((group) => adminRoleLabel(group, labels))).toEqual([
      "Admin général",
      "Exchange",
      "Facturation",
      "Knowledge Administrator",
    ]);
  });

  it("nomme « Administrateur » le rôle générique du rapport MFA", () => {
    const [group] = groupAdminRoles(["Administrator"]);
    expect(adminRoleLabel(group, labels)).toBe("Administrateur");
  });

  it("classe un compte d'après son rôle le plus large", () => {
    expect(adminRolesRank(["Teams Administrator", "Global Administrator"])).toBe(0);
    expect(adminRolesRank(["Teams Administrator"])).toBeLessThan(
      adminRolesRank(["Billing Administrator"]),
    );
    expect(adminRolesRank([])).toBe(ADMIN_ROLE_DOMAINS.length);
  });
});
