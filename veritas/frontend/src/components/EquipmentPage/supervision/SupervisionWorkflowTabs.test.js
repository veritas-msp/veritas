import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

let extraAlerts = [];
vi.mock("../../../api/supervision/supervisionAlerts", () => ({
  fetchSupervisionAlertsHistoryPage: () =>
    Promise.resolve({
      total: 1 + extraAlerts.length,
      alerts: [
        ...extraAlerts,
        {
          id: "a1",
          title: "Critical - Proxmox backup",
          subtitle: "nextcloud",
          equipmentId: "eq-1",
          clientId: 7,
          clientName: "Veritas MSP",
          createdAt: "2026-12-12T08:00:00Z",
          closedAt: "2026-12-12T10:00:00Z",
          meta: {
            equipmentName: "nextcloud",
            pluginOutput: "The last backup failed (!!)",
          },
        },
      ],
    }),
}));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../../../hooks/useDefaultPageSize", async () => {
  const { useState } = await import("react");
  return { useDefaultPageSize: () => useState(25) };
});
vi.mock("./SupervisionInterventionSection", () => ({
  default: () => null,
  formatMinutes: (m) => `${m} min`,
}));

const { SupervisionHistoryTab } = await import("./SupervisionWorkflowTabs");

const copy = {
  history: {
    columns: {
      alert: "Alerte",
      device: "Périphérique",
      company: "Entreprise",
      opened: "Apparue",
      resolved: "Résolue",
      duration: "Durée",
      intervention: "Suivi",
      details: "Détail",
    },
    noIntervention: "Sans suivi",
    equipmentDeleted: "Équipement supprimé",
  },
};

describe("SupervisionHistoryTab", () => {
  it("shows device and company in their own linked columns, with the description", async () => {
    const onOpenDevice = vi.fn();
    const onOpenClient = vi.fn();
    render(
      <SupervisionHistoryTab copy={copy} onOpenDevice={onOpenDevice} onOpenClient={onOpenClient} />,
    );
    await waitFor(() => expect(screen.getByText("Critical - Proxmox backup")).toBeTruthy());
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    // Le chevron d'ouverture de la ligne, l'alerte, sa provenance, le périphérique, l'entreprise.
    expect(headers.slice(0, 5)).toEqual([
      "Détail",
      "Alerte",
      "Provenance",
      "Périphérique",
      "Entreprise",
    ]);
    expect(screen.getByText("The last backup failed")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "nextcloud" }));
    expect(onOpenDevice).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }), undefined);
    fireEvent.click(screen.getByRole("link", { name: "Veritas MSP" }));
    expect(onOpenClient).toHaveBeenCalledWith(expect.objectContaining({ clientId: 7 }), undefined);
  });

  it("links to the device and company pages, leaving modified clicks to the browser", async () => {
    const onOpenDevice = vi.fn();
    const onOpenClient = vi.fn();
    render(
      <SupervisionHistoryTab copy={copy} onOpenDevice={onOpenDevice} onOpenClient={onOpenClient} />,
    );
    const device = await screen.findByRole("link", { name: "nextcloud" });
    const company = screen.getByRole("link", { name: "Veritas MSP" });
    expect(device.getAttribute("href")).toBe(
      "/supervision/items?id=eq-1&clientId=7&name=nextcloud",
    );
    expect(company.getAttribute("href")).toBe("/enterprises/7");
    const toggle = screen.getByRole("button", { name: /Critical - Proxmox backup/ });
    // jsdom ne sait pas ouvrir une autre page : les clics laissés au navigateur restent ici.
    device.setAttribute("href", "#device");
    company.setAttribute("href", "#company");

    // Ctrl + clic : le navigateur ouvre le lien dans un de ses onglets, la ligne ne bouge pas.
    const ctrlClick = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    device.dispatchEvent(ctrlClick);
    expect(ctrlClick.defaultPrevented).toBe(false);
    expect(onOpenDevice).not.toHaveBeenCalled();

    // Clic du milieu : nouvel onglet Veritas en arrière-plan, comme ailleurs dans l'application.
    const middleDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1 });
    company.dispatchEvent(middleDown);
    expect(middleDown.defaultPrevented).toBe(true);
    const middleClick = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    company.dispatchEvent(middleClick);
    expect(middleClick.defaultPrevented).toBe(true);
    expect(onOpenClient).toHaveBeenCalledTimes(1);
    expect(onOpenClient.mock.calls[0][1]).toEqual({ background: true });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    // Clic simple : navigation dans l'application, sans suivre le lien.
    const plainClick = new MouseEvent("click", { bubbles: true, cancelable: true });
    device.dispatchEvent(plainClick);
    expect(plainClick.defaultPrevented).toBe(true);
    expect(onOpenDevice).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("dit qu'un équipement supprimé n'a plus de fiche à ouvrir", async () => {
    extraAlerts = [
      {
        id: "a2",
        title: "Check_MK — données périmées",
        equipmentId: "11111111-1111-4111-8111-111111111111",
        clientId: 7,
        clientName: "Veritas MSP",
        closedReason: "equipment_deleted",
        createdAt: "2026-12-10T08:00:00Z",
        closedAt: "2026-12-16T10:00:00Z",
        meta: { equipmentName: "26508-SVP-SRV-IMP" },
      },
    ];
    try {
      render(<SupervisionHistoryTab copy={copy} onOpenDevice={vi.fn()} />);
      expect(await screen.findByText("Équipement supprimé")).toBeTruthy();
      expect(screen.getByText("26508-SVP-SRV-IMP")).toBeTruthy();
      expect(screen.queryByRole("link", { name: "26508-SVP-SRV-IMP" })).toBeNull();
      // L'autre alerte garde son lien.
      expect(screen.getByRole("link", { name: "nextcloud" })).toBeTruthy();
    } finally {
      extraAlerts = [];
    }
  });

  it("expands a row from its chevron and says so", async () => {
    render(<SupervisionHistoryTab copy={copy} />);
    const toggle = await screen.findByRole("button", { name: /Critical - Proxmox backup/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const region = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(region?.textContent).toContain("The last backup failed");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});
