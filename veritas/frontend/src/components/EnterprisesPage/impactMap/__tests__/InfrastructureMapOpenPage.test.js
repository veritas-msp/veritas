import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../hooks/useAppGeneralSettings", () => ({ useAppLocale: () => "fr" }));
vi.mock("../../../../hooks/useCommonCopy", () => ({ useCommonCopy: () => ({}) }));
// Les tableaux de bord chargent leurs données : hors sujet ici.
vi.mock("../../solutions/AntivirusOverviewModal", () => ({ AntivirusOverviewPanel: () => null }));
vi.mock("../../solutions/AntispamOverviewModal", () => ({ AntispamOverviewPanel: () => null }));
vi.mock("../../solutions/MicrosoftTenantOverviewPanel", () => ({
  MicrosoftTenantOverviewPanel: () => null,
}));

const { default: InfrastructureMap } = await import("../InfrastructureMap");

afterEach(cleanup);

const client = { id: 42, name: "Mairie de Parempuyre" };
const antivirus = { id: "av-1", solution: "Bitdefender", companyId: "bd-company-1" };
const antispam = { id: "as-1", solution: "Mailinblack", customerId: "mib-7" };
const tenant = { id: "t-1", tenantId: "eb78a5f3", tenantName: "Parempuyre", configured: true };

function renderMap(selectedType, props = {}) {
  const onBrickOpen = vi.fn();
  render(
    <InfrastructureMap
      clientId={client.id}
      client={client}
      selectedType={selectedType}
      antivirusItems={[antivirus]}
      antispamItems={[antispam]}
      tenantInfo={{ configured: true, items: [tenant], clientId: client.id }}
      onBrickOpen={onBrickOpen}
      onBrickConfigure={vi.fn()}
      onBrickDelete={vi.fn()}
      {...props}
    />,
  );
  return onBrickOpen;
}

describe("Cyber & Cloud : ouvrir la page complète du service", () => {
  it.each([
    ["Antivirus", antivirus],
    ["Antispam", antispam],
    ["TenantMicrosoft", tenant],
  ])("%s : le bouton ouvre la page de la solution affichée", (type, item) => {
    const onBrickOpen = renderMap(type);
    const button = screen.getByTestId("cyber-open-page");
    expect(button.getAttribute("aria-label")).toMatch(/nouvel onglet/);
    fireEvent.click(button);
    expect(onBrickOpen).toHaveBeenCalledTimes(1);
    const [brick, opened, options] = onBrickOpen.mock.calls[0];
    expect(brick.type).toBe(type);
    expect(opened).toMatchObject(item);
    expect(options).toBeUndefined();
  });

  it("clic molette : l'onglet s'ouvre en arrière-plan", () => {
    const onBrickOpen = renderMap("Antivirus");
    fireEvent(
      screen.getByTestId("cyber-open-page"),
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );
    expect(onBrickOpen).toHaveBeenCalledWith(
      expect.objectContaining({ type: "Antivirus" }),
      expect.objectContaining({ companyId: "bd-company-1" }),
      { background: true },
    );
  });

  it("pas de bouton tant que la solution n'est pas reliée à son outil", () => {
    renderMap("Antivirus", { antivirusItems: [{ id: "av-2", solution: "Sophos" }] });
    expect(screen.queryByTestId("cyber-open-page")).toBeNull();
  });
});
