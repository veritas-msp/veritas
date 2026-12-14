import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const fetchHistory = vi.fn(() =>
  Promise.resolve([{ id: "old-1", title: "Disque plein", severity: "warning", closedAt: null }]),
);
vi.mock("../../../api/supervision/supervisionAlerts", () => ({
  fetchSupervisionAlertsHistory: (...args) => fetchHistory(...args),
}));
vi.mock("./SupervisionAlertMetrics", () => ({ default: () => null }));
vi.mock("./SupervisionAlertSparkline", () => ({ default: () => null }));
vi.mock("./SupervisionAlertHistorySection", () => ({ default: () => null }));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));

const { default: SupervisionAlertDetailPanel } = await import("./SupervisionAlertDetailPanel");

const n2 = {
  primary: { take: "Créer un suivi", follow: "Suivi" },
  menu: { pause: "Mettre en pause", device: "Ouvrir", history: "Historique" },
  detail: { previous: "Alertes précédentes", noPrevious: "Aucune" },
  severity: {},
};
const item = {
  id: "mk:1",
  queueItemId: "mk:1",
  title: "CPU",
  severity: "critical",
  workflowStatus: "open",
  equipmentId: "eq-42",
  equipment: { name: "SRV-01" },
};

describe("SupervisionAlertDetailPanel", () => {
  it("asks the server for this equipment's own closed alerts", async () => {
    render(<SupervisionAlertDetailPanel item={item} n2={n2} handlers={{ onAck: vi.fn() }} />);
    await waitFor(() => expect(screen.getByText("Disque plein")).toBeTruthy());
    expect(fetchHistory).toHaveBeenCalledWith(
      expect.objectContaining({ equipmentId: "eq-42", status: "closed", limit: 5 }),
    );
    expect(screen.getByRole("button", { name: /Créer un suivi/ })).toBeTruthy();
  });

  it("shows no action in read-only mode", async () => {
    render(<SupervisionAlertDetailPanel item={item} n2={n2} handlers={{}} />);
    await waitFor(() => expect(screen.getByText("Disque plein")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Créer un suivi/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mettre en pause/ })).toBeNull();
  });
});
