import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

vi.mock("../../api/supervisionAlerts", () => ({
  fetchSupervisionAlertsHistoryPage: () =>
    Promise.resolve({
      total: 1,
      alerts: [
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
vi.mock("../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../../hooks/useDefaultPageSize", async () => {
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
    },
    noIntervention: "Sans suivi",
  },
};

describe("SupervisionHistoryTab", () => {
  it("shows device and company in their own linked columns, with the description", async () => {
    const onOpenDevice = vi.fn();
    const onOpenClient = vi.fn();
    render(
      <SupervisionHistoryTab
        copy={copy}
        onOpenDevice={onOpenDevice}
        onOpenClient={onOpenClient}
      />,
    );
    await waitFor(() => expect(screen.getByText("Critical - Proxmox backup")).toBeTruthy());
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers.slice(0, 3)).toEqual(["Alerte", "Périphérique", "Entreprise"]);
    expect(screen.getByText("The last backup failed")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "nextcloud" }));
    expect(onOpenDevice).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
    fireEvent.click(screen.getByRole("button", { name: "Veritas MSP" }));
    expect(onOpenClient).toHaveBeenCalledWith(expect.objectContaining({ clientId: 7 }));
  });
});
