import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

vi.mock("./SupervisionAlertSparkline", () => ({ default: () => null }));
vi.mock("../../../hooks/useAppGeneralSettings", () => ({
  useAppLocale: () => "fr",
  useAppGeneralSettings: () => ({ defaultPageSize: 25, loaded: true }),
}));

const { default: SupervisionOpsQueue } = await import("./SupervisionOpsQueue");
const { getSupervisionN2Copy } = await import("./supervisionN2I18n");

const n2 = getSupervisionN2Copy("fr");

/** Alerte de la file telle que la construit supervisionQueueUtils. */
const queueItem = (id, device, extra = {}) => ({
  id,
  alertId: id,
  equipmentId: `eq-${device}`,
  equipment: { id: `eq-${device}`, name: device },
  clientId: 7,
  clientName: "EHPAD des Tilleuls",
  severity: "critical",
  title: "Check_MK",
  workflowStatus: "open",
  ...extra,
});

const hostDown = (id, device, state, extra = {}) =>
  queueItem(id, device, {
    title: "Host DOWN",
    serviceName: "Host DOWN",
    pluginOutput: state,
    alertState: { meta: { serviceKey: "__host_down__" } },
    ...extra,
  });

// Coupure chez l'EHPAD : le firewall tombe, le NAS derrière lui devient injoignable.
const items = [
  hostDown("nas", "NASDATA", "UNREACHABLE"),
  queueItem("srv", "SRV01"),
  hostDown("fw", "SN220", "DOWN", { family: "firewall" }),
  queueItem("lyc", "LYC-FOG", { clientId: 9, clientName: "Lycée Saint-Paul" }),
];

const renderQueue = (props = {}) =>
  render(<SupervisionOpsQueue tvMode items={items} n2={n2} copy={{}} {...props} />);

describe("file du centre de supervision — panne d'une entreprise", () => {
  it("replie l'entreprise sur une ligne qui désigne la cause probable", () => {
    renderQueue();
    expect(screen.getByText("EHPAD des Tilleuls")).toBeTruthy();
    expect(screen.getByText("3 équipements · 3 alertes")).toBeTruthy();
    expect(screen.getByText("Cause probable :")).toBeTruthy();
    expect(screen.getByText("SN220")).toBeTruthy();
    expect(screen.getByText("hors ligne · 1 injoignable")).toBeTruthy();
    expect(screen.queryByText("NASDATA")).toBeNull();
    // Les autres entreprises gardent leurs lignes.
    expect(screen.getByText("LYC-FOG")).toBeTruthy();
  });

  it("se déplie sur ses équipements, la cause en tête", () => {
    renderQueue();
    fireEvent.click(
      screen.getByRole("button", { name: "Voir les équipements · EHPAD des Tilleuls" }),
    );
    const devices = screen.getAllByText(/^(SN220|NASDATA|SRV01)$/).map((node) => node.textContent);
    // SN220 apparaît deux fois : cause sur la ligne de l'entreprise, puis en tête de ses lignes.
    expect(devices).toEqual(["SN220", "SN220", "NASDATA", "SRV01"]);
  });

  it("ne replie rien pendant une recherche ni quand le regroupement est coupé", () => {
    const { unmount } = renderQueue({ searchQuery: "ehpad" });
    expect(screen.queryByText("Cause probable :")).toBeNull();
    expect(screen.getByText("NASDATA")).toBeTruthy();
    unmount();
    renderQueue({ groupByClient: false });
    expect(screen.queryByText("Cause probable :")).toBeNull();
    expect(screen.getByText("SRV01")).toBeTruthy();
  });
});
